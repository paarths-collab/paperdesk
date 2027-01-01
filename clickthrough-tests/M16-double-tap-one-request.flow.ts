import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
const AI = process.env.CT_AI_URL!;
await flow('M16 asking twice while waiting makes one request', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m16${Date.now()}`);
  await fetch(`${AI}/__delay?ms=5000`, { method: 'POST' });
  let card = await meaning(page, 'laconic');
  await f.see('the card says Finding the meaning', true, () => card.getByText('Finding the meaning…').isVisible());
  card = await meaning(page, 'laconic');
  await f.see('asked again before the answer: Finding the meaning', true, () => card.getByText('Finding the meaning…').isVisible(), 2000);
  await f.see('then the meaning with Saved to My Words', [true, true], async () => [await card.getByText(MEANING).isVisible(), await card.getByRole('link', { name: 'Saved to My Words' }).isVisible()]);
  await f.see('exactly one saved word', 1, async () => (await savedWords(page)).length);
  await f.see('the AI service got exactly one request', 1, async () => (await f.aiRequests()).length);
});
