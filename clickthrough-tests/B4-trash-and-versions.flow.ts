import { flow, rows } from './helpers/harness.ts';
import { go, addItem, highlight, newNote, deleteNote, removeFromLibrary, confirms } from './helpers/batch-F.ts';
await flow('B4 Trash and version history bring deleted work and earlier text back', async (f) => {
  const m = `b4x${Date.now()}`;
  const title = `Item ${m}`, marked = 'silver kettle on the stove';
  const alpha = `ALPHA ${m}`, bravo = `BRAVO ${m}`;
  const { page } = await f.reader();
  const asked = confirms(page);
  const itemId = await addItem(page, title, `The ${marked} began to sing.`);
  await highlight(page, marked);
  await f.see('setup: one highlight', 1, async () => (await rows(page, 'highlights')).filter((h: any) => !h.deleted).length);
  const noteId = await newNote(page, alpha);
  await page.getByRole('textbox', { name: 'Note', exact: true }).click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(bravo);
  const stored = async () => (await rows(page, 'notes')).find((n: any) => n.id === noteId);
  await f.see('setup: BRAVO is saved over ALPHA', bravo, async () => (await stored())?.text.trim());

  await removeFromLibrary(page, title);
  await f.see('the item leaves the Library', 0, () => page.getByRole('heading', { name: title }).count());
  await deleteNote(page, noteId);
  await go(page, '#/notes');
  await f.see('the note leaves Notes', false, async () => (await page.locator('main').innerText()).includes(m));

  await go(page, '#/recovery');
  const section = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name }) });
  const trash = section('Trash').getByRole('listitem');
  await f.see('Trash holds the item and the note', [1, 1], async () => [await trash.filter({ hasText: title }).count(), await trash.filter({ hasText: m }).filter({ hasText: 'Note' }).filter({ hasNotText: title }).count()]);
  await trash.filter({ hasText: title }).getByRole('button', { name: 'Restore' }).click();
  await f.see("'Restored from Trash' for the item", true, () => page.getByText('Restored from Trash').first().isVisible());
  await trash.filter({ hasText: 'Note' }).filter({ hasNotText: title }).getByRole('button', { name: 'Restore' }).click();
  await f.see('Trash is empty after both restores', true, () => page.getByText('Nothing in Trash.').isVisible());
  await go(page, '#/library');
  await f.see('the item is back', 1, () => page.getByRole('heading', { name: title }).count());
  await go(page, `#/notes/${noteId}`);
  await f.see('the note is back', true, async () => (await page.getByRole('textbox', { name: 'Note', exact: true }).innerText()).includes(m));
  await f.see('the highlight is back', [false], async () => (await rows(page, 'highlights')).map((h: any) => !!h.deleted));

  await go(page, '#/recovery');
  const versions = section('Version history').getByRole('listitem');
  await versions.first().waitFor();
  f.note('versions listed', await versions.allInnerTexts());
  await versions.filter({ hasText: alpha }).first().getByRole('button', { name: 'Restore version' }).click();
  await f.see("'Version restored. The previous content is kept in history.'", true, () => page.getByText('Version restored. The previous content is kept in history.').isVisible());
  await go(page, `#/notes/${noteId}`);
  await f.see('the note reads ALPHA', alpha, async () => (await page.getByRole('textbox', { name: 'Note', exact: true }).innerText()).trim());

  await page.reload();
  await f.see('after a reload the note reads ALPHA', alpha, async () => (await page.getByRole('textbox', { name: 'Note', exact: true }).innerText()).trim());
  await go(page, '#/recovery');
  await f.see('BRAVO is listed as an earlier version', true, async () => (await versions.filter({ hasText: bravo }).count()) > 0);
  await f.see('the item and highlight exist once', [1, 1], async () => [
    (await rows(page, 'docs')).filter((d: any) => d.id === itemId && !d.deleted).length,
    (await rows(page, 'highlights')).filter((h: any) => !h.deleted && h.docId === itemId).length]);
  await go(page, '#/library');
  await f.see('the Library lists the item once', 1, () => page.getByRole('heading', { name: title }).count());
  f.note('confirm questions', asked);
});
