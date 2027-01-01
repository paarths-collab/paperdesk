import { flow, rows, select, everything } from './helpers/harness.ts';
import { addItem, openItem, paras, para, toolbar, onWords, painted, tapWords, said, says, highlights, live, itemContent, topOf, onScreen, wheelTo } from './helpers/batch-C.ts';
await flow('H4 colours that make a flashcard, an action, a word and an offer', async (f) => {
  const { page } = await f.reader();
  const m = `h4${Date.now()}`;
  const blue = 'The tide rises twice each day because of the moon.', mint = 'Write down three questions before the next meeting.', word = 'ephemeral', coral = 'The argument about entropy seemed to fold back on itself.';
  await addItem(page, m, `# Effects ${m}\n\n${blue}\n\n${para('Q', 1)}\n\n${mint}\n\nThe morning mist was ephemeral and soon gone.\n\n${coral}\n\n${paras('Q2', 5)}`, 'Paragraph Q2 5');
  await onWords(page, blue, 'Highlight New knowledge (blue)', true);
  await f.see("'Flashcard made'", true, says(page, 'Flashcard made'));
  await onWords(page, mint, 'Highlight Actionable (mint)', true);
  await f.see("'Added to your actions'", true, says(page, 'Added to your actions'));
  await onWords(page, word, 'Highlight New vocabulary (orange)', true);
  await f.see("'Added to your words'", true, says(page, 'Added to your words'));
  await onWords(page, coral, 'Highlight Confusing (coral)', true);
  await f.see("'Shall I explain this?' with 'Explain'", [true, true], async () => [await page.getByText('Shall I explain this?').isVisible(), await page.getByRole('button', { name: 'Explain', exact: true }).isVisible()]);
  await tapWords(page, blue);
  const card = page.getByRole('dialog', { name: 'Highlight', exact: true });
  await card.getByRole('button', { name: 'Remove' }).click();
  const toasts: string[] = [];
  await f.see("'Highlight removed' and 'Flashcard removed'", [true, true], async () => {
    const t = await said(page);
    if (t && toasts.at(-1) !== t) toasts.push(t);
    return [toasts.some((x) => x.includes('Highlight removed')), toasts.some((x) => x.includes('Flashcard removed'))];
  });
  f.note('messages', toasts);
  const undo = page.locator('.kit-toast button', { hasText: 'Undo' });
  if (await undo.isVisible()) { f.note('undone by', 'the Undo button'); await undo.click(); }
  else { f.note('undone by', 'the undo key'); await page.keyboard.press('Control+z'); }
  await f.see('the highlight is back', [blue], async () => (await painted(page)).blue ?? []);
  await page.waitForTimeout(1000);
  await page.reload();
  await page.locator('article', { hasText: 'Paragraph Q2 5' }).waitFor();
  const hs = await highlights(page);
  await f.see('four highlights', [blue, mint, word, coral], async () => hs.map((h: any) => h.text));
  const of = (h: string) => hs.find((x: any) => x.text === h)?.id;
  const cards = await live(page, 'cards'), tasks = await live(page, 'tasks');
  f.note('cards', cards); f.note('tasks', tasks);
  await f.see('one flashcard linked to the blue one', [of(blue)], async () => cards.filter((c: any) => c.kind !== 'word').map((c: any) => c.highlightId));
  await f.see('one word card linked to the orange one', [of(word)], async () => cards.filter((c: any) => c.kind === 'word').map((c: any) => c.highlightId));
  await f.see('one action linked to the mint one', [of(mint)], async () => tasks.map((t: any) => t.highlightId));
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
