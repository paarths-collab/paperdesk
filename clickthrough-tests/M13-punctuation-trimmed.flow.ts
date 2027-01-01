import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
await flow('M13 punctuation around a word is left out', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m13${Date.now()}`);
  const card = await meaning(page, 'harbour.');
  await f.see('the card names the word without the full stop', 'harbour', () => card.locator('.kit-asked').innerText());
  await f.see('the meaning appears', true, () => card.getByText(MEANING).isVisible());
  await f.see('one saved word whose text is harbour', ['harbour'], async () => (await savedWords(page)).map((w: any) => w.text));
  await page.goto(`${BASE}/#/notes?view=words`);
  await f.see('My Words lists harbour', ['harbour'], () => page.locator('.word-text').allInnerTexts());
});
