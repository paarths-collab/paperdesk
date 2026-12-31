import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M25 a word in My Words opens the item at the word', async (f) => {
  const { page } = await f.reader();
  const { id } = await addSample(page, `m25${Date.now()}`);
  const card = await meaning(page, 'quixotic');
  await f.see('the meaning arrives', true, () => card.getByText(MEANING).isVisible());
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('article p')!.scrollIntoView({ block: 'start' }));
  await page.goto(`${process.env.CT_BASE_URL}/#/notes?view=words`);
  await page.getByRole('link', { name: /quixotic/ }).click();
  await f.see('the reader opens the item', true, async () => page.url().includes('#/read/' + encodeURIComponent(id)) || page.url().includes('#/read/' + id));
  await page.locator('article p', { hasText: 'quixotic' }).waitFor();
  await f.see('the saved word is on screen', true, () => page.evaluate(() => {
    const r = [...((CSS as any).highlights.get('kit-meaning') ?? [])].find((r: Range) => r.toString() === 'quixotic') as Range | undefined;
    if (!r) return false;
    const b = r.getBoundingClientRect();
    return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight;
  }));
  await f.see('the stored word is unchanged', [['quixotic', MEANING]], async () => (await savedWords(page)).map((h: any) => [h.text, h.lookup.meaning]));
});
