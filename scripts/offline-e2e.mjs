// Proves in a real browser that everything in the library works without a connection: an article with pictures is saved,
// then both the network and Paperdesk's own server are gone, and it is read, marked and written about all the same.
//   npm run build && npm run test:offline
// Playwright isn't a dependency of this project. Without it (npm install --global playwright) the check is skipped.
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { root } from './local-env.mjs';

const NEWS = 'https://news.example.com', PHOTOS = 'https://photos.example.com';
const ownFile = fileURLToPath(import.meta.url);

/** Paperdesk's server as it was built, in a process of its own. It asks other sites with its own fetch, unless a test has
 *  replaced the global one (worker/publicFetch.ts). Here that one asks this check's pretend sites, and no other. */
async function serve() {
  await import('./local-server.mjs');
  const real = globalThis.fetch;
  globalThis.fetch = (address, { dispatcher: _own, ...init } = {}) => {
    const { hostname, pathname, search } = new URL(address);
    if (!hostname.endsWith('.example.com')) throw new TypeError('This check reaches no other sites.');
    return real(`${process.env.PRETEND_SITES}/${hostname}${pathname}${search}`, init);
  };
}

async function findPlaywright() {
  const places = [() => import('playwright'), () => createRequire(execSync('npm root --global', { encoding: 'utf8' }).trim() + '/')('playwright')];
  for (const place of places) try { const found = await place(); return found.chromium ?? found.default.chromium; } catch { /* look in the next place */ }
  return null;
}

/** A picture in one colour. */
function png([r, g, b], width = 640, height = 360) {
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.alloc(1 + width * 3); for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), part('IEND', Buffer.alloc(0))]);
}

const photo = (name) => `${PHOTOS}/${name}.png`;
const article = (title, words, ...pictures) => `<!doctype html><html lang="en"><head><title>${title}</title><meta name="author" content="Ann Writer"></head><body><article><h1>${title}</h1>
${pictures.map((address) => `<figure><img src="${address}" width="640" height="360" alt="A picture"></figure>`).join('')}${words.map((p) => `<p>${p}</p>`).join('')}</article></body></html>`;
const WALK = [
  'The harbour wakes before the town does. Ropes creak, gulls argue over the first scraps of the morning, and the smell of diesel and salt hangs over the quay.',
  'A path leads past the last houses to the lighthouse. It climbs slowly, and every bend shows a little more of the bay. Nobody hurries here, because the wind decides how fast you walk.',
  'The keeper left forty years ago, but the lamp still turns. A small motor does what three people used to do, and it never tells stories about the winter of the great storm.',
  'On the way back the tide has gone out. The boats lean on their sides in the mud, waiting. In six hours they will float again, as they have done twice a day for as long as there have been boats.',
];
const GARDEN = Array.from({ length: 4 }, (_, i) => `Paragraph ${i + 1} is about a garden behind a high wall, where beans climb up strings and a cat sleeps on the warm stones all afternoon until the shade reaches it.`);

/** The pretend sites. `asked` holds what Paperdesk's server asked them, and with which headers. */
async function pretendSites() {
  const asked = [];
  const files = new Map([
    ['/news.example.com/walk', ['text/html; charset=utf-8', article('A walk by the sea', WALK, ...['harbour', 'lighthouse', 'boats'].map(photo))]],
    ['/news.example.com/garden', ['text/html; charset=utf-8', article('The garden behind the wall', GARDEN, '/garden.png')]],
    ['/photos.example.com/harbour.png', ['image/png', png([96, 128, 160])]], ['/photos.example.com/lighthouse.png', ['image/png', png([200, 170, 120])]],
    ['/photos.example.com/boats.png', ['image/png', png([120, 150, 110])]], ['/news.example.com/garden.png', ['image/png', png([90, 140, 90])]],
  ]);
  const server = createServer((req, res) => {
    asked.push({ path: req.url, headers: req.headers });
    const [type, body] = files.get(req.url) ?? ['text/plain', 'Not found'];
    res.writeHead(files.has(req.url) ? 200 : 404, { 'content-type': type, 'set-cookie': 'visitor=1' }).end(body);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { asked, files, address: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } };
}

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close(); await once(probe, 'close');
  return port;
}

async function startServer(port, sites) {
  const child = spawn(process.execPath, [ownFile, '--server'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, READER_PORT: String(port), OPENAI_API_KEY: '', PRETEND_SITES: sites } });
  const gone = once(child, 'exit');
  for (let i = 0; ; i++) {
    if (child.exitCode !== null) throw new Error('The server stopped. Run npm run build first.');
    if (await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 80) throw new Error('The server did not start.');
    await new Promise((done) => setTimeout(done, 100));
  }
  return async () => { child.kill('SIGTERM'); await gone; };
}

async function check() {
  const chromium = await findPlaywright();
  if (!chromium) return console.log('Skipped: Playwright was not found, so there is no browser to check offline reading in. (npm install --global playwright)');
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const sites = await pretendSites();
  let stop = await startServer(port, sites.address), online = true, browser;
  const passed = [], step = async (name, run) => { try { await run(); } catch (e) { e.message = `${name}: ${e.message}`; throw e; } passed.push(name); };
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    // What the browser asks other sites for itself. Offline nobody answers.
    const direct = [], problems = [];
    await context.route((url) => url.hostname.endsWith('.example.com'), (route) => {
      const { hostname, pathname } = new URL(route.request().url());
      direct.push(hostname + pathname);
      const [contentType, body] = sites.files.get(`/${hostname}${pathname}`) ?? [];
      return online && body ? route.fulfill({ status: 200, contentType, body }) : route.abort('internetdisconnected');
    });
    const watch = (page) => {
      page.on('pageerror', (e) => problems.push(String(e)));
      // Not a problem: the browser notes every request that fails, and that a saved page may not set its own base address.
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_|base-uri/.test(m.text())) problems.push(m.text()); });
      page.setDefaultTimeout(15_000);
      return page;
    };
    let page = watch(await context.newPage()), item = '';
    const walk = ['harbour', 'lighthouse', 'boats'].map(photo);
    const go = async (hash) => { await page.goto(`${base}/${hash}`); await page.locator('main, article p').first().waitFor(); };
    const saveLink = async (address, title) => {
      await go('#/add');
      await page.getByLabel('Article link').fill(address);
      await page.getByRole('button', { name: 'Preview' }).click();
      await page.getByRole('button', { name: 'Save & read' }).click();
      await page.waitForURL(/#\/read\//);
      await page.getByRole('heading', { name: title }).first().waitFor();
      return decodeURIComponent(/#\/read\/([^?]+)/.exec(page.url())[1]);
    };
    const keptPictures = () => page.evaluate(async () => (await (await caches.open('paperdesk-pictures')).keys()).map((r) => r.url).sort());
    const kept = async (...addresses) => {
      const wanted = addresses.sort().join();
      for (let i = 0; i < 100 && (await keptPictures()).join() !== wanted; i++) await page.waitForTimeout(100);
      assert.equal((await keptPictures()).join(), wanted);
    };
    const shown = async (...addresses) => {
      for (const address of addresses) {
        const picture = page.locator(`article img[src="${address}"]`);
        await picture.scrollIntoViewIfNeeded();
        await page.waitForFunction((img) => img.complete, await picture.elementHandle());
        assert.equal(await picture.evaluate((img) => img.naturalWidth), 640, `${address} is shown`);
      }
    };

    await step('the app installs itself', async () => {
      await go('#/');
      await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
    });
    await step('an article is saved by its link, and its pictures are kept', async () => {
      item = await saveLink(`${NEWS}/walk`, 'A walk by the sea');
      await kept(...walk);
      const photos = sites.asked.filter((x) => x.path.startsWith('/photos.'));
      assert.equal(photos.length, 3, 'each picture is fetched once');
      for (const { headers } of photos) for (const name of ['cookie', 'referer', 'origin', 'x-paperdesk']) assert.equal(headers[name], undefined, `sites aren't sent “${name}”`);
    });
    await step('once kept, a picture is no longer asked for at its own site', async () => {
      direct.length = 0;
      await page.reload();
      await shown(...walk);
      assert.deepEqual(direct, []);
    });

    await stop(); stop = async () => {};
    online = false;
    await context.setOffline(true);
    assert.equal(await fetch(base).then(() => true, () => false), false, 'the server is gone');

    await step('offline: the app and the library open', async () => {
      await go('#/inbox');
      await page.reload();
      await page.getByText('A walk by the sea').first().waitFor();
    });
    await step('offline: the article is there with its pictures and its typeface', async () => {
      await go(`#/read/${item}`);
      await page.reload();
      await shown(...walk);
      assert.ok(await page.evaluate(() => {
        const name = (family) => family.split(',')[0].replaceAll('"', ''), chosen = name(getComputedStyle(document.querySelector('article p')).fontFamily);
        return [...document.fonts].some((face) => name(face.family) === chosen && face.status === 'loaded');
      }), 'the typeface is there');
      assert.deepEqual(direct, []);
    });
    await step('offline: a passage is highlighted', async () => {
      const words = page.locator('article p', { hasText: 'The keeper left forty years ago' });
      await words.scrollIntoViewIfNeeded();
      const box = await words.boundingBox(), line = await words.evaluate((p) => parseFloat(getComputedStyle(p).lineHeight));
      await page.mouse.move(box.x + 2, box.y + line / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 260, box.y + line / 2, { steps: 8 });
      await page.mouse.up();
      await page.locator('.kit-toolbar .kit-swatch').first().click();
      await go(`#/item/${item}`);
      await page.locator('.d-marks').getByText('The keeper left forty').waitFor();
    });
    await step('offline: a note is written', async () => {
      await go('#/notes?new=1');
      await page.getByRole('textbox', { name: 'Note' }).click();
      await page.keyboard.type('Boats float again twice a day.');
      await page.getByLabel('Your notes').getByText('Boats float again').first().waitFor();
      await page.waitForTimeout(1500); // it saves itself when you stop typing
    });
    await step('offline: every other screen opens', async () => {
      for (const [hash, words] of [['#/', 'Offline'], ['#/practice', ''], ['#/explore', ''], ['#/recovery', ''], ['#/settings', 'Settings'], ['#/settings?section=storage', '3 pictures from 1 item']]) {
        await go(hash);
        await page.locator('main', { hasText: words }).first().waitFor();
        assert.equal(await page.getByText('couldn’t be loaded').count() + await page.getByText("couldn't be loaded").count(), 0, hash);
      }
    });
    await step('offline: it says quietly what has to wait', async () => {
      await go('#/add');
      await page.getByText('You’re offline').first().waitFor();
      assert.equal(await page.getByRole('alert').count(), 0);
    });
    await step('offline: all of it is still there after a cold start from the home screen', async () => {
      const { start_url } = JSON.parse(await readFile(resolve(root, 'dist/manifest.webmanifest'), 'utf8'));
      await page.close();
      page = watch(await context.newPage());
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(new URL(start_url, base).href);
      await page.getByText('A walk by the sea').first().waitFor();
      await go(`#/item/${item}`);
      await page.locator('.d-marks').getByText('The keeper left forty').waitFor();
      await go('#/notes');
      await page.getByText('Boats float again').first().waitFor();
      await go(`#/read/${item}`);
      await shown(...walk);
    });

    stop = await startServer(port, sites.address);
    online = true;
    await context.setOffline(false);
    await step('back online: everything goes on, and new pictures are kept', async () => {
      await page.setViewportSize({ width: 1280, height: 860 });
      await go('#/add');
      assert.equal(await page.getByText('You’re offline').count(), 0);
      await saveLink(`${NEWS}/garden`, 'The garden behind the wall');
      await kept(...walk, `${NEWS}/garden.png`); // written in the page as /garden.png
      await go(`#/item/${item}`);
      await page.locator('.d-marks').getByText('The keeper left forty').waitFor();
    });
    assert.deepEqual(problems, [], 'no errors in the browser');
    console.log(`Offline reading passed in Chromium ${browser.version()}:\n${passed.map((x) => `  - ${x}`).join('\n')}`);
  } finally {
    await browser?.close();
    await stop();
    sites.close();
  }
}

if (process.argv[2] === '--server') await serve();
else await check();
