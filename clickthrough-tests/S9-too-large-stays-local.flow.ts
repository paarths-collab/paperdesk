import { randomBytes } from 'node:crypto';
import { flow, rows } from './helpers/harness.ts';
import { hosted, wait, LAUNCH } from './helpers/batch-A-hosted.ts';
import { openSync } from './helpers/batch-A-more.ts';

/** About 5 MB of random words. */
function randomText() {
  const out: string[] = ['# Huge synthetic file', 'STARTMARK opening line of the huge synthetic file.'];
  let size = 0;
  while (size < 5_200_000) {
    const bytes = randomBytes(600);
    let p = '';
    for (let i = 0; i < bytes.length; i++) p += i % 7 === 6 ? ' ' : String.fromCharCode(97 + (bytes[i] % 26));
    out.push(p); size += p.length + 2;
  }
  return out.join('\n\n');
}

await flow('S9 an item too large to sync stays on the device and says so', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { page: b } = await h.profile('B');
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    await h.synced(a);
    const text = randomText();
    f.note('size of the generated file in bytes', text.length);
    await a.goto(`${h.origin}/#/add?tab=file`);
    await a.locator('main input[type=file]').first().setInputFiles({ name: 'huge-synthetic.md', mimeType: 'text/markdown', buffer: Buffer.from(text) });
    await a.locator('.result').waitFor({ timeout: 60_000 });
    await a.getByRole('button', { name: 'Save & read' }).first().click();
    await a.waitForURL(/#\/read\//, { timeout: 60_000 });
    await a.getByText('STARTMARK opening line').first().waitFor({ timeout: 60_000 });
    const id = decodeURIComponent(a.url().split('#/read/')[1].split(/[?/]/)[0]);
    const title: string = (await h.docRow(a, id)).title;
    f.note('title of the large item', title);
    const note = 'Small synthetic note written after the large file 7702';
    await h.newNote(a, note);
    await openSync(h, a);
    const line = a.getByRole('status').filter({ hasText: 'Too long to sync, so it stays on this device:' });
    await f.see('A Settings > Sync says it is too long to sync, with the title', [1, true], async () => [await line.count(), ((await line.textContent()) ?? '').includes(title)], 60_000);
    f.note('the line', await line.textContent());
    await a.goto(`${h.origin}/#/item/${encodeURIComponent(id)}`);
    await f.see('the item’s page says so too', true, () => a.getByText('Too long to sync, so it stays on this device.', { exact: true }).isVisible(), 30_000);
    await b.goto(`${h.origin}/#/notes`);
    await f.see('B gets the small note', true, () => b.getByText(note).first().isVisible(), 45_000);
    await h.synced(b);
    await f.see('B does not get the large item', 0, async () => (await rows(b, 'docs')).filter((d: any) => d.id === id || d.title === title).length, 500);
    await b.goto(`${h.origin}/#/library`);
    await wait(1000);
    await f.see('B’s library does not list it', 0, () => b.getByRole('button', { name: `More actions for “${title}”` }).count());
    await a.goto(`${h.origin}/#/read/${encodeURIComponent(id)}`);
    await a.reload();
    await f.see('the large item is still readable on A after a reload', true, () => a.getByText('STARTMARK opening line').first().isVisible(), 60_000);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
