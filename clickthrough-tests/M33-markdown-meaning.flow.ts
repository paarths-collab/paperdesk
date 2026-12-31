import { readFileSync } from 'node:fs';
import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M33 the Markdown of highlights and notes has a Meaning line', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m33${Date.now()}`);
  const card = await meaning(page, 'laconic');
  await f.see('the meaning arrives', true, () => card.getByText(MEANING).isVisible());
  await page.goto(`${process.env.CT_BASE_URL}/#/settings`);
  await page.getByRole('link', { name: 'Backup and storage' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export notes (Markdown)' }).click()]);
  const text = readFileSync(await download.path(), 'utf8');
  f.note('file name', download.suggestedFilename());
  await f.see('the file has the word and a Meaning line with the meaning', [true, true], async () => [text.includes('laconic'), /Meaning:\*{0,2} STAND-IN MEANING/.test(text)]);
});
