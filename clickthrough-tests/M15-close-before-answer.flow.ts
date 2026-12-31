import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M15 closing the card before the answer still saves the word', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m15${Date.now()}`);
  await fetch(`${process.env.CT_AI_URL}/__delay?ms=4000`, { method: 'POST' });
  const card = await meaning(page, 'laconic');
  await f.see('the card is waiting for the meaning', true, () => card.getByText('Finding the meaning…').isVisible());
  await page.keyboard.press('Escape');
  await f.see('the card closes', 0, () => page.getByRole('dialog', { name: 'Meaning' }).count());
  await f.see('the answer was asked for once', 1, async () => (await f.aiRequests()).length);
  await f.see('the word is saved with its meaning once the answer arrives', [['laconic', MEANING]], async () => (await savedWords(page)).map((h: any) => [h.text, h.lookup.meaning]), 20_000);
  await page.goto(`${process.env.CT_BASE_URL}/#/notes?view=words`);
  const row = page.getByRole('listitem').filter({ hasText: 'laconic' });
  await f.see('My Words lists the word with the meaning', 1, () => row.filter({ hasText: MEANING }).count());
});
