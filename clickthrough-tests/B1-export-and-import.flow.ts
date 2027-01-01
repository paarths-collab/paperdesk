import { flow, rows } from './helpers/harness.ts';
import { go, addItem, highlight, newNote, deleteNote, confirms, downloads, exportEverything, importBackup } from './helpers/batch-F.ts';
await flow('B1 export everything, then import merges it into another library with a snapshot first', async (f) => {
  const m = `b1x${Date.now()}`;
  const title = `Item ${m}`, marked = 'copper lantern by the door';
  const noteA = `NOTEA ${m}`, trashed = `TRASHA ${m}`, noteB = `NOTEB ${m}`;
  const { page: a } = await f.reader();
  confirms(a);
  const itemId = await addItem(a, title, `The ${marked} was left burning all night.`);
  await highlight(a, marked);
  await f.see('setup: A has one highlight', 1, async () => (await rows(a, 'highlights')).filter((h: any) => !h.deleted).length);
  await newNote(a, noteA);
  const trashId = await newNote(a, trashed);
  await deleteNote(a, trashId);
  await f.see('setup: the second note is in Trash', true, async () => !!(await rows(a, 'notes')).find((n: any) => n.id === trashId)?.deleted);
  const { page: b } = await f.reader();
  confirms(b);
  await newNote(b, noteB);

  let files: any[] = [];
  await go(a, '#/settings?section=backup');
  files = await downloads(a, () => a.getByRole('button', { name: 'Export everything (JSON)' }).click());
  f.note('downloaded', files.map((x) => x.name));
  await f.see('one paperdesk-backup-<date>.json downloads', [true], async () => files.map((x) => /^paperdesk-backup-\d{4}-\d{2}-\d{2}\.json$/.test(x.name)));
  await f.see("'Backup downloaded' is shown", true, () => a.getByText('Backup downloaded').isVisible());
  await f.see("'Last full backup: just now'", true, () => a.getByText('Last full backup: just now').isVisible());

  await importBackup(b, files[0].path);
  const toast = b.getByText(/^Imported /).first();
  await f.see("a message starting 'Imported'", true, () => toast.isVisible());
  const words = await toast.innerText(); f.note('import message', words);
  await f.see('it counts 1 item and 1 highlight', [true, true], async () => [/\b1 item\b/.test(words), /\b1 highlight\b/.test(words)]);

  await b.reload();
  await go(b, '#/notes');
  await f.see('B has its own note and A’s note', [true, true], async () => { const t = await b.locator('main').innerText(); return [t.includes(noteB), t.includes(noteA)]; });
  await go(b, '#/library');
  await f.see('B lists A’s item once', 1, () => b.getByRole('heading', { name: title }).count());
  await go(b, '#/notes?view=highlights');
  await f.see('B shows the highlight', true, async () => (await b.locator('main').innerText()).includes(marked));
  await f.see('the stored highlight belongs to A’s item', [itemId], async () => (await rows(b, 'highlights')).filter((h: any) => !h.deleted).map((h: any) => h.docId));
  await go(b, '#/recovery');
  const trash = b.locator('section').filter({ has: b.getByRole('heading', { name: 'Trash' }) });
  await f.see('A’s trashed note is in Recovery > Trash', 1, () => trash.getByRole('listitem').filter({ hasText: trashed }).count());
  const snaps = b.locator('section').filter({ has: b.getByRole('heading', { name: 'Library snapshots' }) }).getByRole('listitem');
  await f.see('Library snapshots lists at least one', true, async () => (await snaps.count()) > 0);
  const held: { noteB: boolean; item: boolean }[] = [];
  for (let i = 0; i < await snaps.count(); i++) {
    const got = await downloads(b, () => snaps.nth(i).getByRole('button', { name: 'Download' }).click());
    const data = JSON.parse(got[0].bytes().toString('utf8'));
    held.push({ noteB: (data.notes ?? []).some((n: any) => String(n.text).includes(noteB)), item: (data.docs ?? []).some((d: any) => d.id === itemId) });
  }
  f.note('snapshots held', held);
  await f.see('a snapshot holds B’s note and not A’s item', true, async () => held.some((h) => h.noteB && !h.item));
});
