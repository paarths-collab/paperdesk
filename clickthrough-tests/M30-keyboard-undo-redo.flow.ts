import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
import { saveWord, download, unzipped } from './helpers/batch-G.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
await flow('M30 keyboard undo and redo of a removed word', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m30${Date.now()}`);
  await saveWord(f, page, 'laconic');
  await tapSaved(page, 'laconic');
  const card = page.getByRole('dialog', { name: 'Meaning' });
  await card.waitFor();
  await page.waitForTimeout(600); // the card ignores the tap that opened it for half a second
  await card.getByRole('button', { name: 'Remove' }).click();
  await f.see('Word removed, underline gone', [true, []], async () => [await page.getByText('Word removed').isVisible(), await underlined(page)]);
  await page.keyboard.press('Control+z');
  await f.see('Word restored, underline back', [true, ['laconic']], async () => [await page.getByText('Word restored').isVisible(), await underlined(page)]);
  await page.keyboard.press('Control+Shift+Z');
  await f.see('Word removed, underline gone again', [true, []], async () => [await page.getByText('Word removed').isVisible(), await underlined(page)]);
  await f.see('stored as deleted', [true], async () => (await rows(page, 'highlights')).filter((h: any) => h.lookup).map((h: any) => !!h.deleted));
  await page.reload();
  await page.locator('article p', { hasText: 'laconic' }).waitFor();
  await f.see('after a reload no underline', [], () => underlined(page));
  await f.see('after a reload still marked deleted', [true], async () => (await rows(page, 'highlights')).filter((h: any) => h.lookup).map((h: any) => !!h.deleted));
  await page.goto(`${BASE}/#/recovery`);
  await f.see('Recovery lists the Saved word', 1, () => page.getByRole('listitem').filter({ hasText: 'Saved word' }).count());
  await page.goto(`${BASE}/#/notes?view=words`);
  await f.see('absent from My Words', [true, 0], async () => [await page.getByText('No words yet.').isVisible(), await page.locator('.word-row').count()]);
  await f.see('no second AI request', 1, async () => (await f.aiRequests()).length);
});
