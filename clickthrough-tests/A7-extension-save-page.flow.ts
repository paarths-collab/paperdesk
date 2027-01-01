import { createServer } from 'node:http';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, flow, rows, BASE } from './helpers/harness.ts';
import { article, libraryTitle, live, openLibrary } from './helpers/batch-B.ts';

await flow('A7', async (f) => {
  const m = `a7${Date.now()}`, title = `Extension story ${m}`;
  const server = createServer((req, res) => {
    if (req.url !== `/story/${m}`) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(article(title, m));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const address = `http://127.0.0.1:${(server.address() as any).port}/story/${m}`;
  // A scratch copy of the extension whose manifest already grants this machine, since no test can press the browser's question.
  const copy = join(process.env.ATTEMPT!, 'extension');
  cpSync(resolve(import.meta.dirname, '..', 'extension'), copy, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(copy, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['http://localhost/*', 'http://127.0.0.1/*'];
  writeFileSync(join(copy, 'manifest.json'), JSON.stringify(manifest, null, 2));
  try {
    const context = await f.track(await chromium.launchPersistentContext(join(process.env.ATTEMPT!, 'profile'), {
      channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 },
      args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`],
    }));
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15_000 });
    const extension = new URL(worker.url()).host;
    f.note('extension loaded', extension);
    const source = await f.tab(context);
    await source.goto(address);
    const tabId = await worker.evaluate(async (url: string) => (await (globalThis as any).chrome.tabs.query({})).find((t: any) => t.url === url)?.id, address);
    const openWindow = async () => { const p = await f.tab(context); await p.goto(`chrome-extension://${extension}/popup.html?tab=${tabId}`); return p; };

    let popup = await openWindow();
    await popup.getByLabel('Address').fill(BASE);
    await popup.getByRole('button', { name: 'Connect' }).click();
    const save = popup.getByRole('button', { name: 'Save to Paperdesk', exact: true });
    await save.waitFor();
    const opened: any[] = [];
    context.on('page', (p: any) => opened.push(p));
    await save.click();
    const head = popup.locator('#outcome-says'), words = popup.locator('#outcome-text');
    await f.see('the window says Saved with the article title', ['Saved', `“${title}”`], async () => [await head.innerText(), await words.innerText()], 45_000);
    await f.see('a Paperdesk tab took the page and went away by itself', [true, true], async () => [opened.length > 0, opened.every((p) => p.isClosed())], 30_000);

    const library = await f.tab(context);
    await openLibrary(library);
    await f.see('the article is listed once', 1, () => libraryTitle(library, title).count());
    await popup.close();

    popup = await openWindow();
    await popup.getByRole('button', { name: 'Save to Paperdesk', exact: true }).click();
    await f.see('pressing again says Already in your library', 'Already in your library', () => popup.locator('#outcome-says').innerText(), 45_000);
    await library.reload();
    await f.see('one item with the page\'s text and address after a reload', [1, address, true, true], async () => {
      const docs = live(await rows(library, 'docs'));
      return [docs.length, docs[0]?.url, !!docs[0]?.text.includes(`OPENING ${m}`), !!docs[0]?.text.includes(`CLOSING ${m}`)];
    });
  } finally {
    server.close();
  }
});
