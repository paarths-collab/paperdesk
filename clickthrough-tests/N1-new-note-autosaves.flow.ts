import { flow, rows } from './helpers/harness.ts';
import { go, liveNotes, editor, saved, noteIdOf, noteRows, rowTitles } from './helpers/batch-D.ts';
await flow('N1 new note saves itself and survives a reload', async (f) => {
  const { page } = await f.reader();
  await go(page, '#/notes');
  await page.getByRole('button', { name: 'Write your first note' }).click();
  await page.waitForURL(/#\/notes\/./);
  await editor(page).click();
  await page.keyboard.type('Harbour plan N1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line about the tide');
  await saved(f, page);
  await f.see('a word count is shown', true, async () => /\d+ words/.test(await page.locator('.note-status').innerText()));
  await f.see('the list shows the title with the second line as preview', [['Harbour plan N1'], ['Second line about the tide']],
    async () => [await rowTitles(page), await page.locator('.note-row-text').allInnerTexts()]);
  const id = noteIdOf(page);
  await page.reload();
  await f.see('the same note is listed after reload', ['Harbour plan N1'], () => rowTitles(page));
  await f.see('it opens with both lines', [true, true], async () => { const t = await editor(page).innerText(); return [t.includes('Harbour plan N1'), t.includes('Second line about the tide')]; });
  await editor(page).locator('p', { hasText: 'Second line' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Third line added later');
  await saved(f, page, 'Saved after the third line');
  await f.see('the third line is stored', true, async () => (await liveNotes(page))[0].text.includes('Third line added later'));
  await page.getByRole('button', { name: 'More for this note' }).click();
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  await f.see('Recovery opens for this note', true, async () => page.url().includes('#/recovery?note=' + encodeURIComponent(id)));
  await f.see('Note history is shown', true, () => page.getByRole('heading', { name: 'Note history' }).isVisible());
  await f.see('it offers at least one earlier version', true, async () => (await page.getByRole('button', { name: 'Restore version' }).count()) >= 1);
  f.note('versions offered', await page.getByRole('listitem').filter({ hasText: 'Earlier version' }).allInnerTexts());
  await page.reload();
  const all = await liveNotes(page);
  f.note('stored notes', all.map((n: any) => ({ title: n.title, text: n.text, docId: n.docId })));
  await f.see('exactly one note, its title, all lines, empty docId', [1, 'Harbour plan N1', true, ''],
    async () => { const a = await liveNotes(page); return [a.length, a[0]?.title, ['Harbour plan N1', 'Second line about the tide', 'Third line added later'].every((l) => a[0].text.includes(l)), a[0]?.docId]; });
});
