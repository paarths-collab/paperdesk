import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
import { saveWord, download, unzipped } from './helpers/batch-G.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
const FEED = 'https://feeds.example.com/feed.xml';
const filler = 'The harbour was quiet in the morning and the boats waited for the tide to turn. '.repeat(25);
await flow('M20 Meaning on a followed post keeps it in the library', async (f) => {
  const m = `m20${Date.now()}`, title = `Post ${m}`;
  const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Made-up Letters ${m}</title><link>https://feeds.example.com/</link><description>Invented</description>
<item><title>${title}</title><link>https://feeds.example.com/${m}</link><guid>${m}</guid><pubDate>${new Date().toUTCString()}</pubDate><content:encoded><![CDATA[<p>${filler}</p><p>${SENTENCE}</p><p>${filler}</p>]]></content:encoded></item></channel></rss>`;
  const { context, page } = await f.reader();
  const asked: string[] = [], outside: string[] = [];
  // Nothing may leave this machine: any other site is refused and counted.
  await context.route((u: URL) => u.hostname !== '127.0.0.1', (route: any) => { outside.push(route.request().url()); return route.abort(); });
  await context.route('**/api/feed?**', (route: any) => {
    asked.push(new URL(route.request().url()).searchParams.get('url')!);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 200, url: FEED, moved: false, etag: '', modified: '', maxAge: 0, retryAfter: 0, type: 'application/rss+xml', text: rss }) });
  });
  await page.goto(`${BASE}/#/following`);
  await page.getByRole('textbox', { name: 'Address to follow' }).fill(FEED);
  await page.getByRole('button', { name: 'Follow', exact: true }).click();
  const item = page.getByRole('listitem').filter({ hasText: title });
  await item.getByRole('button', { name: /^Read( the summary)?$/ }).click();
  await page.waitForURL(/#\/read\//);
  await page.locator('article p', { hasText: 'laconic' }).waitFor();
  await f.see('the post is not yet in the library', 0, async () => (await rows(page, 'docs')).length);
  await saveWord(f, page, 'laconic');
  await page.goto(`${BASE}/#/library`);
  await f.see('the Library lists the post', true, () => page.getByRole('main').getByText(title).first().isVisible());
  await page.goto(`${BASE}/#/notes?view=words`);
  const row = page.getByRole('listitem').filter({ hasText: 'laconic' });
  await f.see('My Words shows the word with the post title', true, async () => (await row.innerText()).includes(title));
  await page.reload();
  await f.see('still listed after a reload', true, async () => (await row.innerText()).includes(title));
  await f.see('one stored item and one saved word pointing to it', [1, title, true], async () => {
    const docs = await rows(page, 'docs'), words = await savedWords(page);
    return [docs.length, docs[0]?.title, words.length === 1 && words[0].docId === docs[0]?.id];
  });
  f.note('feed addresses answered by the test', asked);
  await f.see('no request to another site', [], async () => outside);
});
