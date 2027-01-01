import { flow, rows, select, everything } from './helpers/harness.ts';
import { addItem, openItem, paras, para, toolbar, onWords, painted, tapWords, said, says, highlights, live, itemContent, topOf, onScreen, wheelTo } from './helpers/batch-C.ts';
const BASE = process.env.CT_BASE_URL!;
await flow('H6 a passage to the notepad and to a new note', async (f) => {
  const { page } = await f.reader();
  const m = `h6${Date.now()}`, A = 'walks past the orchard', B = 'walks past the station';
  const id = await addItem(page, m, `# Passing on ${m}\n\n${paras('P', 30)}`, 'Paragraph P 30');
  await onWords(page, A, 'To notepad', true);
  await f.see("'Added to your notepad'", true, says(page, 'Added to your notepad'));
  const pad = page.getByRole('tabpanel', { name: /Notepad/ });
  if (!(await pad.isVisible())) {
    await page.getByRole('button', { name: 'Side panel' }).click();
    await page.getByRole('tab', { name: /Notepad/ }).click();
  }
  await f.see("the 'Notepad' tab holds the quote", true, async () => (await pad.innerText()).includes(A));
  await onWords(page, B, 'Send to note…', true);
  const picker = page.getByRole('dialog', { name: 'Send to note' });
  await picker.getByRole('button', { name: /New note/ }).click();
  await f.see("'Sent to “…”'", true, says(page, 'Sent to “'));
  await page.waitForTimeout(1500);
  await page.goto(`${BASE}/#/notes`);
  await page.reload();
  const notes = () => live(page, 'notes');
  await f.see('two notes stored', 2, async () => (await notes()).length);
  const all = await notes();
  f.note('notes', all.map((n: any) => ({ title: n.title, docId: n.docId, text: n.text, quotes: n.quotes })));
  await f.see('both notes are listed', true, async () => { const t = await page.locator('main').innerText(); return all.every((n: any) => t.includes(n.title)); });
  await f.check('both notes are listed with their quotes', [true, true], async () => { const t = await page.locator('main').innerText(); return [t.includes(A), t.includes(B)]; });
  const count = (text: string, w: string) => text.split(w).length - 1;
  await f.see('article notepad holds the first quote once; the standalone note the second once', [[1, 0], [0, 1]], async () => {
    const own = all.find((n: any) => n.docId === id), other = all.find((n: any) => !n.docId);
    return [own, other].map((n: any) => [count(n.text, A), count(n.text, B)]);
  });
  const other = all.find((n: any) => !n.docId);
  await page.goto(`${BASE}/#/notes/${encodeURIComponent(other.id)}`);
  await f.see('the new note shows its quote', true, async () => (await page.locator('main').innerText()).includes(B));
  const link = page.locator(`main a[href*="#/read/"]`).first();
  f.note('quote link', await link.getAttribute('href'));
  await link.click();
  await page.waitForURL(/#\/read\//);
  await f.see('the link opens the item at that passage', true, onScreen(page, 'Paragraph P 5 '));
  await f.see('two highlights', [A, B], async () => (await highlights(page)).map((h: any) => h.text));
});
