import { flow, rows, BASE } from './helpers/harness.ts';
import { article, libraryTitle, live } from './helpers/batch-B.ts';

await flow('A9', async (f) => {
  const m = `a9${Date.now()}`, title = `Bookmarked story ${m}`;
  const address = `http://articles.ct-synthetic-site.com/story/${m}`;
  const { context, page } = await f.reader();
  await context.route((u: URL) => u.hostname.endsWith('ct-synthetic-site.com'), (route: any) => route.fulfill(route.request().url() === address
    ? { contentType: 'text/html; charset=utf-8', body: article(title, m) } : { status: 404, body: '' }));
  await page.goto(`${BASE}/#/settings?section=capture`);
  await page.locator('summary', { hasText: 'Bookmark button' }).click();
  const href = await page.getByRole('link', { name: 'Save to Paperdesk' }).getAttribute('href');
  await f.see('the button is a bookmarklet', true, async () => href!.startsWith('javascript:'));
  const source = await f.tab(context);
  await source.goto(address);
  const opening = context.waitForEvent('page');
  await source.evaluate(decodeURIComponent(href!.slice('javascript:'.length)));
  const win = await opening;
  // The harness watches only pages the test opens itself; the window the bookmarklet opens is watched here.
  const errors: string[] = [];
  win.on('pageerror', (e: Error) => errors.push(`page error: ${e.message.slice(0, 200)}`));
  win.on('console', (e: any) => { if (e.type() === 'error') errors.push(`console error: ${e.text().slice(0, 200)}`); });
  await f.see('a new Paperdesk window opens on Capture from my browser', true, () => win.getByRole('heading', { name: 'Capture from my browser' }).isVisible(), 30_000);
  const preview = win.locator('.result');
  await f.see('it shows a preview of the article', [true, true], async () => { const t = await preview.innerText(); return [t.includes(title), t.includes(`OPENING ${m}`)]; }, 30_000);
  await win.getByRole('button', { name: 'Save to library' }).click();
  await f.see('the toast says Saved to your library', true, () => win.getByText('Saved to your library').first().isVisible());
  await f.see('the item is listed', 1, () => libraryTitle(win, title).count());
  await win.reload();
  await f.see('one item with the text and source address after a reload', [1, address, true], async () => {
    const docs = live(await rows(win, 'docs'));
    return [docs.length, docs[0]?.url, !!docs[0]?.text.includes(`CLOSING ${m}`)];
  });
  await f.see('the Paperdesk window logged no errors', [], async () => errors);
});
