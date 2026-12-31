import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M4 with My selection only the words are sent', async (f) => {
  const { page } = await f.reader();
  const { id } = await addSample(page, `m4${Date.now()}`);
  await setPressed(page, 'My selection', true);
  await f.see('My selection is the saved choice after a reload', 'true', () => savedPressed(page, 'My selection'));
  await openReader(page, id);
  const card = await meaning(page, 'laconic');
  await f.see('the meaning appears', true, () => card.getByText(MEANING).isVisible());
  const sent = await f.aiRequests();
  await f.see('one request', 1, async () => sent.length);
  await f.see('the request holds the word and none of the other words of its sentence', [true, false, false, false],
    async () => [sent[0].text.includes('laconic'), sent[0].text.includes('sailor'), sent[0].text.includes('harbour'), sent[0].text.includes('puzzled')]);
});
