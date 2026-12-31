import { flow } from './helpers/harness.ts';
import { addSample, meaning, savedWords, SENTENCE, MEANING } from './helpers/app.ts';
import { underlined } from './helpers/harness.ts';
await flow('M2 reader saves a word with Meaning', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m2${Date.now()}`);
  const card = await meaning(page, 'laconic');
  await f.see('the card shows the stand-in meaning', true, () => card.getByText(MEANING).isVisible());
  await f.see('the card says it is written by AI', true, () => card.getByText('Written by AI. It can be wrong.').isVisible());
  await f.see('the card says the word is saved', true, () => card.getByText('Saved to My Words').isVisible());
  await page.reload();
  await page.locator('article p', { hasText: 'laconic' }).waitFor();
  await f.see('the word is underlined as a saved word after a reload', ['laconic'], () => underlined(page));
  await f.see('one saved word with its meaning and sentence after the reload', [['laconic', MEANING, true]],
    async () => (await savedWords(page)).map((h: any) => [h.text, h.lookup.meaning, h.lookup.sentence.includes('laconic grace')]));
  f.note('sentence stored', (await savedWords(page))[0]?.lookup.sentence === SENTENCE);
  await f.see('the AI service got exactly one request', 1, async () => (await f.aiRequests()).length);
});
