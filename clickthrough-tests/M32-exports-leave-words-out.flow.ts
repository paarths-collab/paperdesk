import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
import { saveWord, download, unzipped } from './helpers/batch-G.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
const HIGHLIGHTED = 'Her ebullient laughter filled the small kitchen after supper.';
await flow('M32 exports to other apps and pictures leave words out', async (f) => {
  const { page } = await f.reader();
  const m = `m32${Date.now()}`;
  const { id } = await addSample(page, m);
  await select(page, HIGHLIGHTED);
  await page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Highlight', exact: true }).click();
  await f.see('one highlight', [HIGHLIGHTED], async () => (await rows(page, 'highlights')).filter((h: any) => !h.lookup).map((h: any) => h.text));
  await saveWord(f, page, 'laconic');
  const before = JSON.stringify(await rows(page, 'highlights'));
  await page.goto(`${BASE}/#/item/${encodeURIComponent(id)}`);
  await page.getByRole('button', { name: 'Take it with you' }).click();
  const sheet = page.getByRole('dialog', { name: 'Take it with you' });
  const save = sheet.getByRole('button', { name: 'Save file' });
  for (const target of ['A file to read', 'Readwise', 'A table', 'Zotero', 'E-reader', 'Obsidian', 'Notion', 'Logseq']) {
    const chip = sheet.getByRole('button', { name: target, exact: true });
    if (!(await chip.isVisible())) await sheet.locator('summary', { hasText: 'More' }).click();
    await chip.click();
    await f.see(`${target} is chosen`, 'true', () => chip.getAttribute('aria-pressed'));
    await f.see(`${target} is ready`, true, () => save.isEnabled());
    const preview = sheet.getByLabel('Preview');
    if (await preview.count()) {
      const shown = await preview.innerText();
      await f.check(`${target} preview has no word meaning`, false, async () => shown.includes('STAND-IN MEANING'), 1000);
    }
    const file = await download(page, save);
    const parts = unzipped(file.bytes, file.name);
    f.note(`${target} files`, parts.map((p) => p.name));
    await f.check(`${target} file holds the highlight and not the meaning`, [true, false], async () => [parts.some((p) => p.text.includes('ebullient laughter')), parts.some((p) => p.text.includes('STAND-IN MEANING'))], 1000);
  }
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.goto(`${BASE}/#/settings?section=backup`);
  await page.getByRole('button', { name: 'Make a readable copy' }).click();
  const zip = await download(page, page.getByRole('button', { name: 'Save the zip' }));
  const parts = unzipped(zip.bytes, zip.name);
  f.note('readable copy files', parts.map((p) => p.name));
  await f.check('the readable copy holds the highlight and no meaning', [true, false], async () => [parts.some((p) => /highlight/i.test(p.text) && p.text.includes('ebullient laughter')), parts.some((p) => p.text.includes('STAND-IN MEANING'))], 1000);
  await page.goto(`${BASE}/#/notes?view=highlights`);
  const main = page.getByRole('main');
  await f.see('Highlights lists only the highlight', [1, 0], async () => [await main.locator('.hl-row').count(), await main.getByRole('button', { name: 'More for “laconic”' }).count()]);
  await main.getByRole('button', { name: /^More for “Her ebullient/ }).click();
  await page.getByRole('menuitem', { name: 'Share as a picture' }).click();
  const picture = page.getByRole('dialog', { name: 'Share as a picture' });
  await f.see('the picture is of the highlight, and no meaning is shown', [true, 0], async () => [(await picture.getByRole('img').getAttribute('aria-label'))!.includes('ebullient laughter'), await picture.getByText(/STAND-IN MEANING|laconic/).count()]);
  await f.see('the stored rows are unchanged', true, async () => JSON.stringify(await rows(page, 'highlights')) === before);
});
