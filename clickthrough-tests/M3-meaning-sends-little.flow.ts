import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M3 Meaning sends the words and their sentence, not the whole item', async (f) => {
  const { page } = await f.reader();
  const m = `m3${Date.now()}`;
  const { id, title } = await addSample(page, m);
  await page.goto(`${process.env.CT_BASE_URL}/#/settings?section=ai`);
  f.note('The article pressed before setting it', await page.getByRole('button', { name: 'The article', exact: true }).getAttribute('aria-pressed'));
  await setPressed(page, 'The article', true);
  await openReader(page, id);
  const card = await meaning(page, 'laconic');
  await f.see('the meaning appears', true, () => card.getByText(MEANING).isVisible());
  const sent = await f.aiRequests();
  await f.see('one request', 1, async () => sent.length);
  const text = sent[0].text;
  await f.see('the request holds the word, its sentence and the title, and neither far marker', [true, true, true, false, false],
    async () => [text.includes('laconic'), text.includes(SENTENCE), text.includes(title), text.includes('FARSTART' + m), text.includes('FAREND' + m)]);
  f.note('request length', text.length);
});
