import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M21 My Words lists every word, newest first', async (f) => {
  const { page } = await f.reader();
  const { title } = await addSample(page, `m21${Date.now()}`);
  const one = await meaning(page, 'laconic');
  await f.see('first meaning', true, () => one.getByText(MEANING).isVisible());
  await page.keyboard.press('Escape');
  const two = await meaning(page, 'ebullient');
  await f.see('second meaning', true, () => two.getByText(MEANING).isVisible());
  await f.see('two saved words', 2, async () => (await savedWords(page)).length);
  await page.goto(`${process.env.CT_BASE_URL}/#/notes?view=words`);
  const items = page.getByRole('listitem').filter({ has: page.locator('.word-text') });
  await f.see('both words, the newer first', ['ebullient', 'laconic'], () => items.locator('.word-text').allInnerTexts());
  for (const [word, sentence] of [['ebullient', 'Her ebullient laughter filled the small kitchen after supper.'], ['laconic', SENTENCE]]) {
    const row = items.filter({ has: page.locator('.word-text', { hasText: word }) });
    await f.see(`${word}: meaning, sentence and title`, [true, true, true], async () => { const t = await row.innerText(); return [t.includes(MEANING), t.includes(sentence), t.includes(title)]; });
  }
  await f.see('a line says the meanings are written by AI', true, () => page.getByText('Explanations from Meaning are written by AI. They can be wrong.').isVisible());
  await f.see('the stored words are unchanged', 2, async () => (await savedWords(page)).filter((h: any) => h.lookup.meaning === MEANING).length);
});
