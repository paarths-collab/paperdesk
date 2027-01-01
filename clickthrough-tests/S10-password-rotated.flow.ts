import { flow } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('S10 a changed password ends every session and keeps local data', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { page: b } = await h.profile('B');
    await h.signIn(a, { remember: true, sync: true });
    await h.signIn(b, { remember: true, sync: true });
    const noteA = 'Synthetic note held by device A 3170', noteB = 'Synthetic note held by device B 6258';
    await h.newNote(a, noteA);
    await h.newNote(b, noteB);
    await h.synced(a);
    await h.synced(b);
    const old = h.password;
    await h.rotate();
    const ENDED = 'Your sign-in is no longer accepted. Everything is still on this device.';
    for (const [name, page, note] of [['A', a, noteA], ['B', b, noteB]] as const) {
      await page.goto(`${h.origin}/#/notes`);
      await page.reload();
      await f.see(`${name} shows the sign-in screen saying the sign-in is no longer accepted`, [1, true], async () => [await page.locator('main.login').count(), await page.getByText(ENDED).isVisible()]);
      await f.see(`${name}: the note is still in the browser`, 1, () => h.liveNotes(page, note), 2000);
    }
    await h.submit(a, old, { remember: true, sync: true });
    await f.see('the old password is refused', true, () => a.getByRole('alert').filter({ hasText: 'Incorrect Paperdesk password.' }).isVisible());
    for (const [name, page, note] of [['A', a, noteA], ['B', b, noteB]] as const) {
      await h.submit(page, h.password, { remember: true, sync: true });
      await h.opened(page);
      await page.goto(`${h.origin}/#/notes`);
      await f.see(`${name}: the library opens with the note still there`, true, () => page.getByText(note).first().isVisible());
    }
    const after = 'Synthetic note written on A after the change 9093';
    await h.newNote(a, after);
    await b.goto(`${h.origin}/#/notes`);
    await f.see('sync resumes: B shows a note written on A after signing in again', true, () => b.getByText(after).first().isVisible(), 45_000);
    await f.see('both keep their own earlier notes', [1, 1, 1, 1], async () => [await h.liveNotes(a, noteA), await h.liveNotes(a, noteB), await h.liveNotes(b, noteA), await h.liveNotes(b, noteB)]);
    await h.verdict((p) => /^(GET|POST) \/api\/session 401$/.test(p.what));
  } finally { await h.close(); }
}, { launch: LAUNCH });
