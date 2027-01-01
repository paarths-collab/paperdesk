import { flow, rows } from './helpers/harness.ts';
import { go, addItem, highlight, removeFromLibrary, confirms } from './helpers/batch-F.ts';
/** Every store's rows as text, with the contents of any stored file read too. */
const everyText = (page: any) => page.evaluate(async () => {
  const db: IDBDatabase = await new Promise((done, failed) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
  const out: Record<string, string> = {};
  for (const name of Array.from(db.objectStoreNames)) {
    const all = await new Promise<any[]>((done, failed) => { const r = db.transaction(name, 'readonly').objectStore(name).getAll(); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
    let text = JSON.stringify(all);
    for (const row of all) for (const v of Object.values(row ?? {})) {
      if (v instanceof Blob) text += await v.text();
      else if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) text += new TextDecoder().decode(v as any);
    }
    out[name] = text;
  }
  db.close();
  return out;
});
await flow('B5 Delete for good removes the item and its copies, and no snapshot brings it back', async (f) => {
  const marker = `zzmarker${Date.now()}`;
  const title = 'Item to be erased';
  const { page } = await f.reader();
  const asked = confirms(page);
  const itemId = await addItem(page, title, `The secret word ${marker} sits in this sentence.`);
  await highlight(page, `secret word ${marker}`);
  await f.see('setup: one highlight holds the marker', 1, async () => (await rows(page, 'highlights')).filter((h: any) => !h.deleted && JSON.stringify(h).includes(marker)).length);
  await go(page, '#/recovery');
  const section = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name }) });
  const snaps = section('Library snapshots').getByRole('listitem');
  await page.getByRole('button', { name: 'Create snapshot now' }).click();
  await f.see('setup: a snapshot from before removal exists', true, async () => (await snaps.count()) > 0);
  await f.see('setup: the snapshot holds the marker', true, async () => (await everyText(page)).snapshots.includes(marker));
  await removeFromLibrary(page, title);
  await f.see('setup: the item left the Library', 0, () => page.getByRole('heading', { name: title }).count());
  // The "Removed" message with its Undo button holds back later messages: let it go, as a person would.
  await page.getByRole('button', { name: 'Undo' }).waitFor({ state: 'hidden' });

  await go(page, '#/recovery');
  const entry = section('Trash').getByRole('listitem').filter({ hasText: title });
  await f.see('the item is in Trash', 1, () => entry.count());
  await entry.getByRole('button', { name: `Delete for good: ${title}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete for good?' });
  await f.see('the dialog names the item and 1 highlight', [true, true], async () => { const t = await dialog.innerText(); return [t.includes(title), t.includes('1 highlight')]; });
  f.note('dialog', await dialog.innerText());
  await f.see('it offers Cancel, Save a backup first and Delete for good', [1, 1, 1], async () => [
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).count(),
    await dialog.getByRole('button', { name: 'Save a backup first', exact: true }).count(),
    await dialog.getByRole('button', { name: 'Delete for good', exact: true }).count()]);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await f.see('after Cancel the dialog is gone and the item is still in Trash', [0, 1], async () => [await dialog.count(), await entry.count()]);
  await entry.getByRole('button', { name: `Delete for good: ${title}` }).click();
  await dialog.getByText(title).waitFor();
  await dialog.getByRole('button', { name: 'Delete for good', exact: true }).click();
  await f.see("'Deleted for good' is shown", true, () => page.getByText('Deleted for good', { exact: true }).isVisible());
  await f.see('it leaves Trash', 0, () => entry.count());

  await f.see('an older snapshot is still listed', true, async () => (await snaps.count()) > 0);
  const before = asked.length;
  await snaps.last().getByRole('button', { name: 'Restore this snapshot' }).click();
  await f.see('the restore question was asked', true, async () => asked.length > before);
  await f.see('the restore reports an outcome', true, () => page.getByText(/^(Library restored:|Your library already matches that snapshot)/).isVisible());
  await go(page, '#/library');
  await f.see('the item does not come back', 0, () => page.getByRole('heading', { name: title }).count());
  await page.reload();
  await go(page, '#/recovery');
  await f.see('after a reload Trash does not hold it', 0, () => entry.count());
  await f.see('after a reload no stored row, version, snapshot or file holds the marker', [], async () => Object.entries(await everyText(page)).filter(([, t]) => (t as string).includes(marker)).map(([n]) => n));
  await f.see('no live item row remains', 0, async () => (await rows(page, 'docs')).filter((d: any) => d.id === itemId && !d.deleted).length);
  f.note('confirm questions', asked);
});
