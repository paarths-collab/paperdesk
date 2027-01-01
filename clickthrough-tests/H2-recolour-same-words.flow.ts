import { flow, rows, select, everything } from './helpers/harness.ts';
import { addItem, openItem, paras, para, toolbar, onWords, painted, tapWords, said, says, highlights, live, itemContent, topOf, onScreen, wheelTo } from './helpers/batch-C.ts';
await flow('H2 the same words in another colour', async (f) => {
  const { page } = await f.reader();
  const m = `h2${Date.now()}`, A = 'walks past the orchard';
  await addItem(page, m, `# Colour ${m}\n\n${paras('K', 8)}`, 'Paragraph K 8');
  await onWords(page, A, 'Highlight');
  await f.see('one yellow highlight', { yellow: [A] }, () => painted(page));
  await onWords(page, A, 'Highlight Interesting idea (lavender)', true);
  await f.see('the passage changes colour', { purple: [A] }, () => painted(page));
  await tapWords(page, A);
  const card = page.getByRole('dialog', { name: 'Highlight', exact: true });
  await f.see("the card shows 'Interesting idea (lavender)' pressed", 'true', () => card.getByRole('button', { name: 'Interesting idea (lavender)' }).getAttribute('aria-pressed'));
  await page.reload();
  await page.locator('article', { hasText: 'Paragraph K 8' }).waitFor();
  await f.see('still purple after a reload', { purple: [A] }, () => painted(page));
  await f.see('still exactly one highlight row, purple', [[A, 'purple']], async () => (await highlights(page)).map((h: any) => [h.text, h.color]));
});
