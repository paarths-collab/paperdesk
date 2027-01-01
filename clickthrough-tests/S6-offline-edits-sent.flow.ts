import { flow } from './helpers/harness.ts';
import { hosted, wait, LAUNCH } from './helpers/batch-A-hosted.ts';
import { openSync, syncLine, workerReady, OFFLINE } from './helpers/batch-A-more.ts';

await flow('S6 notes written offline are sent when the device is back', async (f) => {
  const h = await hosted(f);
  try {
    const { context: ca, page: first } = await h.profile('A');
    const { page: b } = await h.profile('B');
    let a = first;
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    await h.synced(a);
    await h.synced(b);
    f.note('service worker ready on A before going offline', await workerReady(a));
    const one = 'Synthetic offline note number one 5021', two = 'Synthetic offline note number two 8844';
    f.allow((p) => OFFLINE.test(p), 'A is deliberately offline');

    await ca.setOffline(true);
    await h.newNote(a, one);
    await openSync(h, a);
    await f.see('A says Offline · Syncs when you’re connected', 'Offline · Syncs when you’re connected', async () => (await syncLine(a).textContent())?.trim());
    await h.synced(b);
    await f.see('B does not have the note', 0, () => h.liveNotes(b, one), 500);
    await a.evaluate(() => { (window as any).ctSamePage = true; });
    await ca.setOffline(false);
    await b.goto(`${h.origin}/#/notes`);
    await f.see('A back online without reloading: B shows the note', true, () => b.getByText(one).first().isVisible(), 45_000);
    await f.check('A was not reloaded', true, () => a.evaluate(() => !!(window as any).ctSamePage));

    await ca.setOffline(true);
    await h.newNote(a, two);
    await wait(500);
    await f.see('control: B does not have the second note yet', 0, () => h.liveNotes(b, two), 500);
    await a.close();
    await ca.setOffline(false);
    a = h.watch(await f.tab(ca), 'A reopened');
    await a.goto(h.origin + '/');
    await f.see('after closing the tab and opening the app again, B shows the second note', true, () => b.getByText(two).first().isVisible(), 45_000);

    const { page: c } = await h.profile('C');
    await h.signIn(c, { sync: true });
    await f.see('a fresh profile holds each note exactly once', [1, 1], async () => [await h.liveNotes(c, one), await h.liveNotes(c, two)], 45_000);
    await c.goto(`${h.origin}/#/notes`);
    await f.see('fresh profile lists each note exactly once', [1, 1], async () => [await c.locator('.notes-list').getByText(one).count(), await c.locator('.notes-list').getByText(two).count()]);
    await h.verdict((p) => OFFLINE.test(p.what));
  } finally { await h.close(); }
}, { launch: LAUNCH });
