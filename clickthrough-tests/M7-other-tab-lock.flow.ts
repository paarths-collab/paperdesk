import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M7 keeping an item away in another tab stops Meaning in the open reader', async (f) => {
  const { context, page } = await f.reader();
  const { id } = await addSample(page, `m7${Date.now()}`);
  const other = await f.tab(context);
  await keepAway(other, id);
  await f.see('tab B stored the item as kept away from AI', true, async () => (await rows(other, 'docs')).find((d: any) => d.id === id)?.noAi);
  await page.bringToFront();
  const card = await meaning(page, 'laconic');
  await f.see('tab A says the item is kept away from AI', true, () => card.getByText('You keep this item away from AI.').isVisible());
  await f.see('no meaning in tab A', false, async () => (await card.innerText()).includes(MEANING));
  await f.see('no saved word', 0, async () => (await savedWords(page)).length);
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
