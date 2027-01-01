import { createWriteStream, mkdtempSync, rmSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { flow } from './helpers/harness.ts';
import { addItem, exportEverything, importBackup } from './helpers/batch-F.ts';

const MB = 1024 * 1024, PER_FILE = 108, TEXT = 2 * MB;
/** A backup file of synthetic items shaped like one the app itself exported (no checksum: an import allows that). */
async function write(path: string, sample: any, from: number) {
  const out = createWriteStream(path);
  const put = async (s: string) => { if (!out.write(s)) await once(out, 'drain'); };
  const doc = sample.docs[0];
  const base = { app: sample.app, version: 1, exportedAt: Date.now(), highlights: [], positions: [], notes: [], settings: sample.settings };
  await put(`${JSON.stringify(base).slice(0, -1)},"docs":[`);
  for (let i = from; i < from + PER_FILE; i++) {
    const words = `Synthetic item number ${i} filler words go on and on here. `;
    const text = words.repeat(Math.ceil(TEXT / words.length)).slice(0, TEXT);
    const row = { ...doc, id: `bulk-${i}`, title: `Bulk item ${i}`, text, sourceKey: `bulk:${i}`, addedAt: doc.addedAt + i, updatedAt: doc.updatedAt };
    await put(`${i > from ? ',' : ''}${JSON.stringify(row)}`);
  }
  out.end(']}'); await once(out, 'finish');
}
/** Ids and titles of the stored items, without their texts. */
const items = (page: any) => page.evaluate(async () => {
  const db: IDBDatabase = await new Promise((ok, no) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const out: string[] = [];
  await new Promise<void>((ok) => { const c = db.transaction('docs').objectStore('docs').openCursor(); c.onsuccess = () => { const at = c.result; if (!at) return ok(); out.push(`${at.value.id}|${at.value.title}|${at.value.deleted ? 'deleted' : ''}`); at.continue(); }; });
  db.close();
  return out.sort();
});

await flow('B3 a library over 400 MB is exported in parts that all import again', async (f) => {
  const started = Date.now(), took = (what: string) => f.note(what, `${Math.round((Date.now() - started) / 1000)} s`);
  const work = mkdtempSync(join(tmpdir(), 'ct-b3-'));
  try {
    const { page: a, context: ca } = await f.reader();
    await addItem(a, 'Template piece', 'A short text used as the shape of the synthetic items.');
    const [template] = await exportEverything(a);
    const sample = JSON.parse(template.bytes().toString('utf8'));
    f.note('fields of a stored item', Object.keys(sample.docs[0]));
    const one = join(work, 'one.json'), two = join(work, 'two.json');
    await write(one, sample, 0); await write(two, sample, PER_FILE);
    f.note('generated files (MB)', [statSync(one).size / MB, statSync(two).size / MB].map(Math.round));
    const imported = (p: any) => p.getByText(/^Imported /).first();
    for (const file of [one, two]) {
      await a.reload();
      await importBackup(a, file);
      await imported(a).waitFor({ timeout: 90_000 });
      took(`imported ${file.slice(-8)} into A`);
    }
    const total = 2 * PER_FILE + 1;
    await f.see('setup: A holds every generated item and the template', total, async () => (await items(a)).length);
    const inA = await items(a);
    await a.reload();
    const files = await exportEverything(a, 2, 90_000);
    took('exported');
    f.note('downloaded', files.map((x) => [x.name, Math.round(statSync(x.path).size / MB)]));
    await f.see('two files ending -part-1-of-2.json and -part-2-of-2.json', [true, true], async () => [files[0]?.name.endsWith('-part-1-of-2.json'), files[1]?.name.endsWith('-part-2-of-2.json')]);
    await f.see('a message that the library came in 2 parts', true, () => a.getByText('Your library is too large for one file, so it came in 2 parts. Keep them all: each is imported like any backup.').isVisible());
    const parts = files.map((x, i) => ({ path: join(work, `part-${i + 1}.json`), from: x.path }));
    const { copyFileSync } = await import('node:fs');
    for (const p of parts) copyFileSync(p.from, p.path);
    await ca.close();
    const { page: b } = await f.reader();
    for (const [i, p] of parts.entries()) {
      await importBackup(b, p.path);
      await f.see(`part ${i + 1} imports: a message starting 'Imported'`, true, () => imported(b).isVisible(), 90_000);
      f.note(`part ${i + 1} message`, await imported(b).innerText());
      took(`part ${i + 1} imported into B`);
      await b.reload();
    }
    await f.see('the fresh profile has every item exactly once', [total, total, true], async () => { const got = await items(b); return [got.length, new Set(got.map((x: string) => x.split('|')[1])).size, JSON.stringify(got) === JSON.stringify(inA)]; });
  } finally { rmSync(work, { recursive: true, force: true }); }
});
