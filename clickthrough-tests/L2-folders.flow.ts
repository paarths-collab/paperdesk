import { flow, rows, BASE } from './helpers/harness.ts';
import { addMd, libraryTitle, live, openLibrary } from './helpers/batch-B.ts';

await flow('L2', async (f) => {
  const m = `l2${Date.now()}`;
  const one = `Dragged leaf ${m}`, two = `Moved stone ${m}`;
  const parent = `Shelf ${m}`, renamed = `Renamed shelf ${m}`, child = `Drawer ${m}`;
  const { page } = await f.reader();
  await addMd(page, one, `The first made-up piece ${m} is about a leaf.`);
  await addMd(page, two, `The second made-up piece ${m} is about a stone.`);
  await openLibrary(page);
  const side = page.getByRole('group', { name: 'Folders' }).first();
  const link = (name: string) => side.getByRole('link', { name, exact: true });
  const node = (name: string) => side.locator('.fnode').filter({ has: page.getByRole('link', { name, exact: true }) });
  const dialog = page.getByRole('dialog');
  const menu = async (name: string, what: string) => {
    await node(name).hover();
    await page.getByRole('button', { name: `Folder actions for ${name}` }).first().click();
    await page.getByRole('menuitem', { name: what }).click();
  };

  const shown = page.getByRole('button', { name: 'Show folders' });
  await side.or(shown).first().waitFor();
  if (await shown.isVisible()) await shown.click();
  await side.getByRole('button', { name: 'New folder' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill(parent);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await f.see('the folder is in the sidebar', 1, () => link(parent).count());
  await menu(parent, 'New folder inside');
  await dialog.getByRole('textbox', { name: 'Name' }).fill(child);
  await dialog.getByRole('button', { name: 'Create' }).click();
  const open = side.getByRole('button', { name: `Open ${parent}` });
  await link(child).or(open).first().waitFor();
  if (!(await link(child).isVisible())) await open.click();
  await f.see('a folder is nested in it', 1, () => side.locator('li li').getByRole('link', { name: child, exact: true }).count());

  await menu(parent, 'Rename');
  await dialog.getByRole('textbox', { name: 'Name' }).fill(renamed);
  await dialog.locator('button[type=submit]').click();
  await f.see('the new name shows', [1, 0], async () => [await link(renamed).count(), await link(parent).count()]);

  await openLibrary(page);
  await page.locator('main [draggable="true"]').filter({ has: page.getByRole('heading', { level: 3, name: one }) }).dragTo(node(child));
  await f.see('after the drag it says Moved 1 item to the child', true, async () => (await page.getByText(`Moved 1 item to “`, { exact: false }).first().innerText()).includes(child));
  await openLibrary(page);
  await page.getByRole('button', { name: `More actions for “${two}”` }).click();
  await page.getByRole('button', { name: 'Move to folder…' }).click();
  await dialog.getByRole('group', { name: 'Folders' }).getByRole('button', { name: renamed, exact: true }).click();
  await dialog.getByRole('button', { name: 'Move here' }).click();
  await f.see('it says Moved 1 item to the renamed folder', true, () => page.getByText(`Moved 1 item to “${renamed}”`).first().isVisible());
  await f.see('the counts show: 2 in the parent (with its child), 1 in the child', ['2', '1'], async () => [await node(renamed).locator('.fcount').innerText(), await node(child).locator('.fcount').innerText()]);
  const folders = async () => live(await rows(page, 'folders'));
  const where = async () => {
    const names = new Map((await folders()).map((x: any) => [x.id, x.name]));
    return live(await rows(page, 'docs')).map((d: any) => [d.title, names.get(d.folderId) ?? '']).sort();
  };
  await f.see('stored places before deleting', [[one, child], [two, renamed]], where);

  let asked = '';
  page.once('dialog', (d: any) => { asked = d.message(); d.accept(); });
  await menu(child, 'Delete folder');
  await f.see('it asks before deleting', true, async () => asked.startsWith(`Delete the folder “${child}”?`));
  f.note('question', asked);
  await f.see('the child folder is gone', 0, () => link(child).count());
  await f.see('its item moved up to the parent and nothing left the library', [[one, renamed], [two, renamed]], where);
  await page.reload();
  await openLibrary(page);
  await f.see('after a reload the renamed folder holds both items and the child is gone', [1, 0, '2'], async () => [await link(renamed).count(), await link(child).count(), await node(renamed).locator('.fcount').innerText()]);
  await f.see('both items still exist', [1, 1], async () => [await libraryTitle(page, one).count(), await libraryTitle(page, two).count()]);
  await link(renamed).click();
  await f.see('opening the renamed folder lists both', [1, 1], async () => [await libraryTitle(page, one).count(), await libraryTitle(page, two).count()]);
  await f.see('stored places after the reload', [[one, renamed], [two, renamed]], where);
});
