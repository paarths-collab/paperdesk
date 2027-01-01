import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { flow, rows } from './helpers/harness.ts';
import { copyBuild, startServer } from './helpers/servers.ts';
import { go } from './helpers/batch-F.ts';
/** Runs the copy's server, then stands in for the one made-up website. Nothing else outside this machine is reached. */
const WRAPPER = `
import { readFileSync, appendFileSync } from 'node:fs';
await import('./local-server.mjs');
const real = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return real(input, init);
  appendFileSync(process.env.CT_SITE_LOG, JSON.stringify({ url: url.href, method: init.method || 'GET', headers: Object.fromEntries(new Headers(init.headers)), body: init.body ? String(init.body) : '' }) + '\\n');
  if (url.hostname !== 'news.example.com') throw new TypeError('the test reaches no other website');
  if (url.pathname !== '/feed.xml') return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  return new Response(readFileSync(process.env.CT_FEED_FILE, 'utf8'), { status: 200, headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
};
`;
const post = (name: string, at: number) => `<item><title>${name}</title><link>https://news.example.com/${name.replace(/ /g, '-')}</link><guid>https://news.example.com/${name.replace(/ /g, '-')}</guid><pubDate>${new Date(at).toUTCString()}</pubDate><content:encoded><![CDATA[<p>${`This is the whole text of ${name}. `.repeat(8)}</p>]]></content:encoded></item>`;
const feed = (items: string[]) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>The Example Gazette</title><link>https://news.example.com/</link><description>Made-up news</description>${items.join('')}</channel></rss>`;

await flow('C1 follow a feed and save a post', async (f) => {
  const dir = copyBuild('c1');
  const feedFile = join(dir, 'ct-feed.xml'), log = join(dir, 'ct-site.log');
  const first = 'Post about the red kite', second = 'Post about the grey seal', third = 'Post about the green newt';
  const day = 86_400_000, items = [post(first, Date.now() - 2 * day), post(second, Date.now() - day)];
  writeFileSync(feedFile, feed(items));
  writeFileSync(join(dir, 'scripts', 'ct-c1.mjs'), WRAPPER);
  const server = await startServer('c1', { CT_FEED_FILE: feedFile, CT_SITE_LOG: log }, { dir, script: 'scripts/ct-c1.mjs' });
  try {
    const { context, page } = await f.reader();
    await context.addCookies([{ name: 'reader_marker', value: 'c1cookie', url: server.url }]);
    await page.clock.install();
    await go(page, '#/following', server.url);
    await page.getByRole('textbox', { name: 'Address to follow' }).fill('https://news.example.com/feed.xml');
    await page.getByRole('button', { name: 'Follow', exact: true }).click();
    await f.see("'Following <feed title>.'", true, () => page.getByText('Following The Example Gazette.').isVisible());
    const item = (name: string) => page.locator('li.fw-item').filter({ has: page.getByRole('heading', { name }) });
    for (const name of [first, second]) await f.see(`${name}: listed with Read, Save for later, Not for me`, [1, 1, 1, 1], async () => [await item(name).count(),
      await item(name).getByRole('button', { name: 'Read', exact: true }).count(), await item(name).getByRole('button', { name: 'Save for later' }).count(), await item(name).getByRole('button', { name: 'Not for me' }).count()]);
    await go(page, '#/library', server.url);
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    await page.waitForTimeout(800);
    await f.see('nothing is added to the Library', [0, 0], async () => [await page.getByRole('heading', { name: first }).count(), await page.getByRole('heading', { name: second }).count()]);
    await go(page, '#/following', server.url);
    await item(first).getByRole('button', { name: 'Save for later' }).click();
    await f.see("toast 'Saved to your library'", true, () => page.getByText('Saved to your library').isVisible());
    await f.see("the post says 'In your library'", true, async () => (await item(first).innerText()).includes('In your library'));
    await go(page, '#/library', server.url);
    await f.see('it is once in the Library', 1, () => page.getByRole('heading', { name: first }).count());

    items.push(post(third, Date.now() - 60_000));
    writeFileSync(feedFile, feed(items));
    await go(page, '#/following', server.url);
    await page.getByRole('button', { name: 'Check now' }).waitFor();
    await page.clock.fastForward('01:05:00');
    const check = page.getByRole('button', { name: /Check now|Checking/ });
    await check.click();
    await f.see('the third post appears once', 1, () => item(third).count());
    await f.see('the others are not doubled', [1, 1], async () => [await item(first).count(), await item(second).count()]);

    await page.reload();
    await f.see("after a reload the source is under 'What you follow (1)'", true, () => page.getByText('What you follow (1)').isVisible());
    await page.getByText('What you follow (1)').click();
    await f.see('and it is the Gazette', true, () => page.locator('li.fw-source').getByText('The Example Gazette').first().isVisible());
    await f.see('the posts stay', [1, 1, 1], async () => [await item(first).count(), await item(second).count(), await item(third).count()]);
    await go(page, '#/library', server.url);
    await f.see('the Library holds only the saved one', [1, 0, 0], async () => [await page.getByRole('heading', { name: first }).count(), await page.getByRole('heading', { name: second }).count(), await page.getByRole('heading', { name: third }).count()]);
    f.note('stored docs', (await rows(page, 'docs')).map((d: any) => ({ title: d.title, deleted: d.deleted, loose: d.loose })));
    const asked = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    f.note('what the pretend website was asked', asked);
    await f.see('the website was asked for the feed by the server', true, async () => asked.some((r: any) => r.url === 'https://news.example.com/feed.xml'));
    await f.see('without cookies or authorization', [], async () => asked.filter((r: any) => r.headers.cookie || r.headers.authorization).map((r: any) => r.url));
    await f.see('and without library contents or a body', [], async () => asked.filter((r: any) => r.body || /red kite|grey seal|whole text|c1cookie/i.test(JSON.stringify(r))).map((r: any) => r.url));
  } finally {
    f.note('server output', server.output().slice(-600));
    await server.stop();
  }
});
