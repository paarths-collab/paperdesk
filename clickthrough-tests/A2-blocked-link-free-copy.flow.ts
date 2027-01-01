import { flow, rows } from './helpers/harness.ts';
import { article, libraryTitle, live, startSite } from './helpers/batch-B.ts';

await flow('A2', async (f) => {
  const m = `a2${Date.now()}`, title = `Closed door story ${m}`;
  const address = `http://news.ct-synthetic-site.com/read/${m}`;
  const snapshot = `http://web.archive.org/web/20260101000000/${address}`;
  const site = await startSite('a2', {
    [address]: { status: 403, body: '<html><body>Forbidden</body></html>' },
    [`https://archive.org/wayback/available?url=${encodeURIComponent(address)}`]: { type: 'application/json', body: JSON.stringify({ url: address, archived_snapshots: { closest: { available: true, status: '200', timestamp: '20260101000000', url: snapshot } } }) },
    [`https://web.archive.org/web/20260101000000id_/${address}`]: { body: article(title, m) },
  });
  try {
    const { page } = await f.reader();
    await page.goto(`${site.url}/#/add?tab=link`);
    await page.getByRole('textbox', { name: 'Article link' }).fill(address);
    await page.getByRole('button', { name: 'Preview' }).click();
    f.allow((p) => /\/api\/fetch 502$/.test(p) || /status of 502/.test(p), 'the made-up site refuses the link, and Paperdesk passes the refusal on');
    await f.see('an error says the site blocked automatic downloads', true, () => page.getByText('blocked automatic downloads', { exact: false }).isVisible());
    const free = page.getByRole('button', { name: 'Find a free copy / AI summary' });
    await f.see('the button for a free copy appears', true, () => free.isVisible());
    await f.see('nothing is added', 0, async () => live(await rows(page, 'docs')).length);
    await free.click();
    await f.see('the screen says it found the Wayback Machine’s saved copy', true, () => page.getByText('Found the Wayback Machine’s saved copy.').isVisible(), 30_000);
    const preview = page.locator('.result');
    await f.see('a preview of the archived text shows', true, async () => (await preview.innerText()).includes(`OPENING ${m}`));
    await page.getByRole('button', { name: 'Save to library' }).click();
    await f.see('the toast says it was saved', true, () => page.getByText('Saved to your library').first().isVisible());
    await f.see('the item is in the Library', 1, () => libraryTitle(page, title).count());
    await page.reload();
    await f.see('after a reload one item with the original address is stored', [1, 1, true], async () => {
      const docs = live(await rows(page, 'docs'));
      return [docs.length, docs.filter((d: any) => d.url === address).length, JSON.stringify(docs).includes(`CLOSING ${m}`)];
    });
    await f.see('no AI request was made', 0, async () => (await f.aiRequests()).length);
    f.note('site log', site.log());
  } finally {
    await site.stop();
  }
});
