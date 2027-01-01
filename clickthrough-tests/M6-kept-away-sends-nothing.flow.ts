import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M6 an item kept away from AI sends nothing', async (f) => {
  const { page } = await f.reader();
  const { id } = await addSample(page, `m6${Date.now()}`);
  await keepAway(page, id);
  await f.see('the stored item is kept away from AI', true, async () => (await rows(page, 'docs')).find((d: any) => d.id === id)?.noAi);
  await openReader(page, id);
  const card = await meaning(page, 'laconic');
  await f.see('the card says the item is kept away from AI', true, () => card.getByText('You keep this item away from AI.').isVisible());
  await f.see('no meaning and no Saved to My Words', [false, false], async () => [(await card.innerText()).includes(MEANING), (await card.innerText()).includes('Saved to My Words')]);
  await f.see('no saved word', 0, async () => (await savedWords(page)).length);
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
