import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M18 selecting a saved word again shows the saved meaning', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m18${Date.now()}`);
  const card = await meaning(page, 'laconic');
  await f.see('the first meaning arrives', true, () => card.getByText(MEANING).isVisible());
  await page.keyboard.press('Escape');
  await f.see('the card closes', 0, () => page.getByRole('dialog', { name: 'Meaning' }).count());
  const again = await meaning(page, 'laconic');
  await f.see('the saved meaning shows', true, () => again.getByText(MEANING).isVisible());
  await f.see('still one saved word', 1, async () => (await savedWords(page)).length);
  await f.see('no second request', 1, async () => (await f.aiRequests()).length);
});
