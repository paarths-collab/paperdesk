import { flow, rows } from './helpers/harness.ts';
import { newNote, exportEverything, importBackup } from './helpers/batch-F.ts';
await flow('B6 a damaged backup is refused and nothing changes', async (f) => {
  const m = `b6x${Date.now()}`;
  const { page } = await f.reader();
  await newNote(page, `NOTE ${m}`);
  const state = async () => { const out: any = {}; for (const t of ['docs', 'notes', 'highlights', 'folders', 'positions']) out[t] = await rows(page, t); return JSON.stringify(out); };
  const before = await state();
  const [file] = await exportEverything(page);
  const good = file.bytes().toString('utf8');
  if (!good.includes(m)) throw new Error('setup: the backup does not hold the note');
  const cases = [
    ['one character of a text changed', good.replace(`NOTE ${m}`, `NOTF ${m}`), 'The backup failed its integrity check. It may be damaged; the existing library has not been changed.'],
    ['cut off half way', good.slice(0, Math.floor(good.length / 2)), 'That file isn’t a Paperdesk backup (it isn’t JSON).'],
    ['a JSON file of another kind', JSON.stringify({ shopping: ['bread'] }), 'That file isn’t a Paperdesk backup.'],
  ] as const;
  for (const [what, text, message] of cases) {
    await page.reload();
    await importBackup(page, { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    const shown = page.getByText(/backup|Imported/).filter({ hasText: /failed|isn.t|^Imported/ });
    await page.waitForTimeout(500);
    f.note(`message for ${what}`, await page.getByRole('status').allInnerTexts());
    // The app may use a straight or a typographic apostrophe.
    await f.check(`${what}: the listed message`, true, () => page.getByText(new RegExp('^' + message.replace(/[.()]/g, '\\$&').replace(/’/g, "['’]") + '$')).isVisible());
    await f.check(`${what}: nothing changed`, true, async () => (await state()) === before);
  }
  await page.reload();
  await f.see('after a reload the library holds exactly what it held before', true, async () => (await state()) === before);
});
