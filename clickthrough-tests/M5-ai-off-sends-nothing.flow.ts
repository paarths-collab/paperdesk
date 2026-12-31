import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M5 with AI off Meaning sends nothing', async (f) => {
  const { page } = await f.reader();
  const { id } = await addSample(page, `m5${Date.now()}`);
  await setPressed(page, 'Use AI', false);
  await f.see('AI is off in the saved settings after a reload', 'false', () => savedPressed(page, 'Use AI'));
  await openReader(page, id);
  const card = await meaning(page, 'laconic');
  await f.see('the card offers Open Settings', true, () => card.getByRole('link', { name: 'Open Settings' }).isVisible());
  await f.see('the card says AI is off, with no meaning and no Saved to My Words', [true, false, false],
    async () => [/switched off/i.test(await card.innerText()), (await card.innerText()).includes(MEANING), (await card.innerText()).includes('Saved to My Words')]);
  await f.see('no saved word', 0, async () => (await savedWords(page)).length);
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
