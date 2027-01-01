import { flow, rows, BASE } from './helpers/harness.ts';
import { addMd, libraryTitle, live, openLibrary, paragraphs } from './helpers/batch-B.ts';

await flow('A6', async (f) => {
  const m = `a6${Date.now()}`, title = `Twice told ${m}`;
  const body = paragraphs(m, 4).join('\n\n'), other = body.replace('an ordinary afternoon', 'an ordinary evening');
  const { page } = await f.reader();
  await addMd(page, title, body);
  const count = async () => live(await rows(page, 'docs')).length;
  const pick = (content: string) => page.locator('main input[type=file]').first().setInputFiles({ name: `${title}.md`, mimeType: 'text/markdown', buffer: Buffer.from(`# ${title}\n\n${content}`) });

  await page.goto(`${BASE}/#/add?tab=file`);
  await pick(body);
  await f.see('the screen says it is already in the library', true, () => page.getByText(`Already in your library: “${title}”.`, { exact: false }).isVisible());
  await f.see('with Open it', true, () => page.getByRole('link', { name: /^Open it/ }).isVisible());
  await f.see('no second item', 1, count);

  await page.goto(`${BASE}/#/add?tab=file`);
  await page.reload();
  await pick(other);
  const note = page.locator('.double-note');
  await f.see('the preview says it looks like the item already there', true, async () => { const t = await note.innerText(); return /looks like/i.test(t) && t.includes(title); });
  await f.see('it offers Open that one and Add it anyway', [1, 1], async () => [await note.getByRole('link', { name: 'Open that one' }).count(), await note.getByRole('button', { name: 'Add it anyway' }).count()]);
  await note.getByRole('button', { name: 'Add it anyway' }).click();
  await f.see('both are stored', 2, count);

  await page.goto(`${BASE}/#/settings?section=storage`);
  await page.getByRole('link', { name: 'Look for doubles' }).click();
  await f.see('the Doubles screen opens', true, () => page.getByRole('heading', { level: 1, name: 'Doubles' }).isVisible());
  const keep = page.getByRole('button', { name: new RegExp(`^Keep this one: ${title}, added `) });
  await f.see('Doubles shows the two items as one group', [1, 2], async () => [await page.locator('.double-group').count(), await keep.count()]);
  await keep.first().click();
  await f.see('it says which was kept and that the other is in Trash', true, () => page.getByText(`You kept “${title}”. The other one is in Trash.`, { exact: false }).first().isVisible());
  await f.see('with Undo', true, () => page.getByRole('button', { name: 'Undo' }).first().isVisible());
  await openLibrary(page);
  await page.reload();
  await f.see('after a reload one of the two is in the Library', 1, () => libraryTitle(page, title).count());
  await page.goto(`${BASE}/#/recovery`);
  await f.see('and the other is in Recovery → Trash', 1, () => page.getByRole('listitem').filter({ hasText: title }).filter({ has: page.getByRole('button', { name: 'Restore' }) }).count());
  await f.see('stored: one live item', 1, count);
});
