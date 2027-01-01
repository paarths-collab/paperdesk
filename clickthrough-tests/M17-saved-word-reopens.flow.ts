import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M17 a saved word opens its meaning again without asking AI', async (f) => {
  const { page } = await f.reader();
  const { id } = await addSample(page, `m17${Date.now()}`);
  const card = await meaning(page, 'laconic');
  await f.see('the first meaning arrives', true, () => card.getByText(MEANING).isVisible());
  await f.see('one request so far', 1, async () => (await f.aiRequests()).length);
  await page.reload();
  await setPressed(page, 'Use AI', false);
  await f.see('AI is off in the saved settings after a reload', 'false', () => savedPressed(page, 'Use AI'));
  await openReader(page, id);
  await f.see('the saved word is underlined', ['laconic'], () => underlined(page));
  await tapSaved(page, 'laconic');
  const again = page.getByRole('dialog', { name: 'Meaning' });
  await f.see('the card shows the saved meaning', true, () => again.getByText(MEANING).isVisible());
  await f.see('the card says Saved to My Words', true, () => again.getByText('Saved to My Words').isVisible());
  await f.see('no further request', 1, async () => (await f.aiRequests()).length);
});
