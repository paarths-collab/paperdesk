import { flow, rows } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('S5 two devices see each other\'s additions and notes', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { page: b } = await h.profile('B');
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    const item = await h.addItem(a, 'S5');
    await b.goto(`${h.origin}/#/library`);
    await f.see('start: the item added on A is visible on B', true, () => b.getByText(item.title).first().isVisible(), 45_000);

    const line = 'Synthetic note line written on device A 7413';
    await b.goto(`${h.origin}/#/notes`);
    await b.evaluate(() => { (window as any).ctSamePage = true; });
    await h.newNote(a, line);
    const written = Date.now();
    await f.see('B shows the note in Notes without reloading, within about 30 seconds', true, () => b.getByText(line).first().isVisible(), 35_000);
    f.note('seconds until the note showed on B', (Date.now() - written) / 1000);
    await f.check('B was not reloaded while waiting', true, () => b.evaluate(() => !!(window as any).ctSamePage));

    await a.goto(`${h.origin}/#/notes?view=highlights`);
    await a.evaluate(() => { (window as any).ctSamePage = true; });
    await h.openReader(b, item.id);
    await h.highlight(b, 'spoke with a laconic grace');
    await f.see('B says Highlighted', true, () => b.evaluate(() => (document.querySelector('.kit-toast')?.textContent ?? '').includes('Highlighted')));
    const marked = Date.now();
    await f.see('A shows the passage in Notes > Highlights within about 30 seconds', true, () => a.getByText('spoke with a laconic grace').first().isVisible(), 35_000);
    f.note('seconds until the highlight showed on A', (Date.now() - marked) / 1000);
    await f.check('A was not reloaded while waiting', true, () => a.evaluate(() => !!(window as any).ctSamePage));

    const { page: c } = await h.profile('C');
    await h.signIn(c, { sync: true });
    const counts = async () => [
      (await rows(c, 'docs')).filter((d: any) => !d.deleted && d.title === item.title).length,
      await h.liveNotes(c, line),
      (await rows(c, 'highlights')).filter((x: any) => !x.deleted && JSON.stringify(x).includes('laconic grace')).length,
    ];
    await f.see('a fresh third profile holds the item, the note and the highlight once each', [1, 1, 1], counts, 45_000);
    await c.goto(`${h.origin}/#/library`);
    await f.see('third profile: the item is listed once', 1, () => c.getByRole('link', { name: item.title }).count());
    await c.goto(`${h.origin}/#/notes`);
    await f.see('third profile: the note is listed once', 1, () => c.locator('.notes-list').getByText(line).count());
    await c.goto(`${h.origin}/#/notes?view=highlights`);
    await f.see('third profile: the highlight is listed once', 1, () => c.getByText('spoke with a laconic grace').count());
    await h.synced(c);
    await f.see('still once each after another sync', [1, 1, 1], counts);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
