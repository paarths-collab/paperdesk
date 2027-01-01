import { flow, rows, BASE } from './helpers/harness.ts';
import { addMd, libraryTitle, live, onSelection, openLibrary } from './helpers/batch-B.ts';

await flow('L5', async (f) => {
  const m = `l5${Date.now()}`, title = `Bin and back ${m}`;
  const { page } = await f.reader();
  const id = await addMd(page, title, `This made-up piece ${m} mentions a blue teapot that somebody left behind.`);
  await onSelection(page, 'blue teapot', 'Highlight');
  const marks = async () => live(await rows(page, 'highlights')).filter((h: any) => h.docId === id);
  await f.see('one highlight is stored', 1, async () => (await marks()).length);
  const before = (await marks())[0].id;

  await openLibrary(page);
  let asked = '';
  page.once('dialog', (d: any) => { asked = d.message(); d.accept(); });
  await page.getByRole('button', { name: `More actions for “${title}”` }).click();
  await page.getByRole('button', { name: 'Remove from library' }).click();
  await f.see('it asks first', true, async () => asked.startsWith(`Remove “${title}” from your library?`));
  await f.see('Removed shows', true, () => page.locator('.toast.is-on').filter({ hasText: /^Removed/ }).isVisible());
  await f.see('with Undo', true, () => page.getByRole('button', { name: 'Undo' }).first().isVisible());
  await f.see('the item leaves the Library', 0, () => libraryTitle(page, title).count());

  await page.goto(`${BASE}/#/recovery`);
  const entry = page.getByRole('listitem').filter({ hasText: title }).filter({ has: page.getByRole('button', { name: 'Restore' }) });
  await entry.getByRole('button', { name: 'Restore' }).click();
  await f.see('Restored from Trash shows', true, () => page.getByText('Restored from Trash').first().isVisible());
  await openLibrary(page);
  await f.see('it is in the Library again', 1, () => libraryTitle(page, title).count());
  await page.reload();
  await f.see('after a reload the item and its highlight are back, once', [1, 1, 1, true], async () => {
    const h = await marks();
    return [await libraryTitle(page, title).count(), live(await rows(page, 'docs')).filter((d: any) => d.title === title).length, h.length, h[0]?.id === before];
  });
  await page.goto(`${BASE}/#/recovery`);
  await f.see('Trash is empty', true, () => page.getByText('Nothing in Trash.').isVisible());
});
