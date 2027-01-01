import { flow, rows } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';
import { openSync, syncLine } from './helpers/batch-A-more.ts';
import { meaning, savedWords, MEANING, SENTENCE } from './helpers/app.ts';

await flow('M36 a device that was on an older version gets the meanings back', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { page: b } = await h.profile('B');
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    const item = await h.addItem(a, 'M36');
    const card = await meaning(a, 'laconic');
    await f.see('A shows the meaning', true, async () => (await card.textContent()).includes(MEANING));
    await a.keyboard.press('Escape');
    await f.see('start: the saved word is on B too', 1, async () => (await savedWords(b)).length, 45_000);
    await h.synced(a);
    await h.synced(b);
    const original: any = (await savedWords(b))[0];
    f.note('the row on B before the imitation (without ids)', { fields: Object.keys(original), lookup: original.lookup });
    await f.see('start: the word has the original meaning and sentence', [MEANING, SENTENCE], async () => [original.lookup.meaning, original.lookup.sentence.trim()]);

    // The imitation of the old version: drop the word's lookup field and the cursor's "all" mark, in one transaction.
    const done = await b.evaluate(async (id: string) => {
      const db: IDBDatabase = await new Promise((ok, no) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const out = await new Promise<any>((ok, no) => {
        const tx = db.transaction(['highlights', 'meta'], 'readwrite');
        const seen: any = {};
        const hl = tx.objectStore('highlights'), meta = tx.objectStore('meta');
        const a = hl.get(id);
        a.onsuccess = () => { const row = a.result; delete row.lookup; hl.put(row); seen.lookupRemoved = true; };
        const b = meta.get('sync:v1:cursor');
        b.onsuccess = () => { const row = b.result; seen.allWas = row.value.all; delete row.value.all; meta.put(row); };
        tx.oncomplete = () => ok(seen);
        tx.onerror = () => no(tx.error);
      });
      db.close();
      return out;
    }, original.id);
    f.note('the imitation', done);
    await f.see('control: B now has no saved word', 0, async () => (await savedWords(b)).length, 500);
    const before = await h.lastSync(b);
    await openSync(h, b);
    await b.reload();
    await f.see('after reloading, B shows Last synced with a new time', true, async () => (await h.lastSync(b)) > before && ((await syncLine(b).textContent()) ?? '').startsWith('Last synced'), 45_000);
    await b.goto(`${h.origin}/#/notes?view=words`);
    await f.see('My Words on B lists the word with its meaning again', [1, true, true], async () => {
      const row = b.locator('.word-row');
      const text = (await row.allTextContents()).join(' ');
      return [await row.count(), text.includes('laconic'), text.includes(MEANING)];
    }, 45_000);
    const row: any = (await rows(b, 'highlights')).find((x: any) => x.id === original.id);
    await f.check('B stores the original meaning and sentence', original.lookup, async () => row.lookup);
    const sorted = (x: any) => JSON.stringify(Object.keys(x).sort().map((k) => [k, x[k]]));
    await f.check('the other fields of the row are unchanged', true, async () => sorted(row) === sorted(original), 500);
    f.note('fields of the row afterwards', Object.keys(row));
    await f.check('A still has the word with its meaning', [MEANING], async () => (await savedWords(a)).map((w: any) => w.lookup.meaning));
    await f.see('no further AI request was made', 1, async () => (await f.aiRequests()).length);
    f.note('what this does not show', 'An imitation of an old device: the old build itself is not run.');
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
