import { createServer } from 'node:http';
import { flow, rows } from './helpers/harness.ts';
import { freePort, startServer } from './helpers/servers.ts';
import { epub, libraryTitle, live, openLibrary } from './helpers/batch-B.ts';

await flow('A12', async (f) => {
  const m = `a12${Date.now()}`, title = `Home shelf book ${m}`, shelf = `Home shelf ${m}`;
  const book = epub(title, m);
  const asked: string[] = [];
  const opds = createServer((req, res) => {
    asked.push(req.url!);
    if (req.url === '/book.epub') {
      res.writeHead(200, { 'content-type': 'application/epub+zip', 'content-length': book.length }); res.end(book); return;
    }
    if (req.url === '/opds') {
      res.writeHead(200, { 'content-type': 'application/atom+xml;profile=opds-catalog' });
      res.end(`<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>urn:ct:feed</id><title>Synthetic shelf</title><updated>2026-01-01T00:00:00Z</updated><entry><id>urn:ct:${m}</id><title>${title}</title><updated>2026-01-01T00:00:00Z</updated><author><name>Synthetic Writer</name></author><content type="text">A made-up book for a test.</content><link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/book.epub"/></entry></feed>`);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((ok) => opds.listen(0, '127.0.0.1', ok));
  const host = `127.0.0.1:${(opds.address() as any).port}`;
  const app = await startServer('a12', { CATALOGUE_PRIVATE_HOSTS: host, READER_PORT: String(await freePort()) });
  try {
    const { page } = await f.reader();
    await page.goto(`${app.url}/#/books`);
    await page.locator('summary', { hasText: 'Add your own book server' }).click();
    await page.getByRole('textbox', { name: 'Address' }).fill(`http://${host}/opds`);
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill(shelf);
    await page.getByRole('button', { name: 'Add server' }).click();
    const server = page.locator('li.bk-server').filter({ hasText: shelf });
    const open = server.getByRole('button').first();
    // Adding may open the new server at once; the list is where it is said to be.
    await f.see('the server is listed under Your servers', [true, 1], async () => {
      if (!(await server.count())) await page.goto(`${app.url}/#/books`);
      return [await page.getByRole('heading', { name: 'Your servers' }).isVisible(), await server.count()];
    });
    await open.click();
    await page.getByRole('button', { name: new RegExp(title) }).or(page.getByRole('link', { name: new RegExp(title) })).first().click();
    await page.getByRole('button', { name: /^Add to library/ }).click();
    await f.see('Added to your library shows', true, () => page.getByText('Added to your library.').isVisible(), 30_000);
    const read = page.getByRole('button', { name: 'Read it' });
    await f.see('with Read it', 1, () => read.count());
    await read.click();
    await page.waitForURL(/#\/read\//);
    await f.see('the reader shows the book text', true, async () => (await page.locator('article').first().textContent())!.includes(`EPUBONE ${m}`));
    await page.goto(`${app.url}/#/books`);
    await page.reload();
    await f.see('after a reload the server is still listed', 1, () => server.count());
    await openLibrary(page, app.url);
    await f.see('and the book is in the library once', [1, 1], async () => [await libraryTitle(page, title).count(), live(await rows(page, 'docs')).length]);
    f.note('what the book server was asked', asked);
  } finally {
    await app.stop();
    opds.close();
  }
});
