import { flow, rows } from './helpers/harness.ts';
import { hosted, until, wait, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('C6 publish chosen highlights as a private feed', async (f) => {
  const h = await hosted(f);
  try {
    const { page } = await h.profile('reader');
    await h.signIn(page, { sync: false });
    const open = await h.addItem(page, 'C6open');
    await h.highlight(page, 'spoke with a laconic grace');
    await until('the first highlight', async () => (await rows(page, 'highlights')).length === 1);
    const kept = await h.addItem(page, 'C6away');
    await page.goto(`${h.origin}/#/item/${encodeURIComponent(kept.id)}?tab=edit`);
    await page.locator('#e-away').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await f.see('start: the second item is kept away from AI', true, async () => (await h.docRow(page, kept.id))?.noAi === true);
    await h.openReader(page, kept.id);
    await h.highlight(page, 'Her ebullient laughter');
    await f.see('start: two highlights, one in each item', 2, async () => (await rows(page, 'highlights')).filter((x: any) => !x.deleted).length);
    const marks = async () => JSON.stringify((await rows(page, 'highlights')).sort((a: any, b: any) => a.id.localeCompare(b.id)));
    const before = await marks();

    await page.goto(`${h.origin}/#/settings?section=connect`);
    const part = page.locator('details.con-part').filter({ hasText: 'A feed of your highlights' });
    await part.locator('summary').first().click();
    await part.getByRole('button', { name: 'Make the feed' }).waitFor();
    await part.getByLabel('Which').selectOption({ label: 'All highlights' });
    await part.getByRole('button', { name: 'Make the feed' }).click();
    const code = part.locator('code').first();
    await f.see('a Feed address ending .xml and the warning', [true, true], async () => [(await code.textContent())!.trim().endsWith('.xml'), await part.getByText('Anyone who has this address can read the feed.').isVisible()]);
    const address: string = (await code.textContent()).trim();
    const get = (a: string) => h.api('GET', new URL(a).pathname);
    const everyFeed: string[] = [];
    const read = async (a: string) => { const r = await get(a); everyFeed.push(r.body); return r; };
    await f.see('the feed is RSS titled My highlights with the first highlight and not the kept-away one', [200, true, true, true, false], async () => {
      const r = await read(address);
      return [r.status, r.body.includes('<rss'), r.body.includes('<title>My highlights</title>'), r.body.includes('laconic grace'), r.body.includes('ebullient')];
    }, 30_000);
    f.note('content type', (await get(address)).headers['content-type']);

    page.once('dialog', (d: any) => void d.accept());
    await part.getByRole('button', { name: 'New address' }).click();
    await until('the new address', async () => (await code.textContent())!.trim() !== address);
    const next: string = (await code.textContent()).trim();
    await f.see('the old address answers 404', 404, async () => (await read(address)).status);
    await f.see('the new one serves the feed, without the kept-away highlight', [200, true, false], async () => { const r = await read(next); return [r.status, r.body.includes('laconic grace'), r.body.includes('ebullient')]; }, 30_000);
    await part.getByRole('button', { name: 'Switch off' }).click();
    await f.see('after Switch off the new address answers 404', 404, async () => (await read(next)).status);
    await wait(1000);
    await page.reload();
    await f.see('the highlights in the library are unchanged', true, async () => (await marks()) === before);
    await f.check('nothing from the kept-away item appeared in any feed answer', [], async () => everyFeed.filter((b) => b.includes('ebullient') || b.includes(kept.title)), 500);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
