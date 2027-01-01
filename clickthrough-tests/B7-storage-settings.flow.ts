import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { flow, rows } from './helpers/harness.ts';
import { pretendSites, wait } from './helpers/batch-A-hosted.ts';
import { startServer } from './helpers/servers.ts';

function png([r, g, b]: number[], width = 640, height = 360) {
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.alloc(1 + width * 3); for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), part('IEND', Buffer.alloc(0))]);
}
const WALK = [
  'The harbour wakes before the town does. Ropes creak, gulls argue over the first scraps of the morning, and the smell of salt hangs over the quay.',
  'A path leads past the last houses to the lighthouse. It climbs slowly, and every bend shows a little more of the bay. Nobody hurries here, because the wind decides how fast you walk.',
  'The keeper left forty years ago, but the lamp still turns. A small motor does what three people used to do, and it never tells stories about the winter of the great storm.',
  'On the way back the tide has gone out. The boats lean on their sides in the mud, waiting. In six hours they will float again, as they have done twice a day for as long as there have been boats.',
];
const PICTURES: Record<string, Buffer> = { 'harbour.png': png([96, 128, 160]), 'lighthouse.png': png([200, 170, 120]), 'boats.png': png([120, 150, 110]) };
const HTML = `<!doctype html><html lang="en"><head><title>A walk by the sea</title><meta name="author" content="Ann Writer"></head><body><article><h1>A walk by the sea</h1>${Object.keys(PICTURES).map((n) => `<figure><img src="https://photos.example.com/${n}" width="640" height="360" alt="A picture"></figure>`).join('')}${WALK.map((p) => `<p>${p}</p>`).join('')}</article></body></html>`;
const sitefile = (path: string) => path === '/news.example.com/walk' ? { type: 'text/html; charset=utf-8', body: HTML } : PICTURES[path.replace('/photos.example.com/', '')] ? { type: 'image/png', body: PICTURES[path.replace('/photos.example.com/', '')] } : { status: 404 };

await flow('B7 how much this device keeps, and removing it', async (f) => {
  const sites = await pretendSites(({ url }) => sitefile(url));
  const local = await startServer('pictures', { CT_SCRIPT: 'scripts/local-server.mjs', PRETEND_SITES: sites.address }, { script: join(import.meta.dirname, 'helpers/batch-A-server.mjs') });
  try {
    const { context, page } = await f.reader();
    // What the browser asks the pretend sites for itself is answered here, so that nothing leaves the machine.
    await context.route((url: URL) => url.hostname.endsWith('.example.com'), (route: any) => {
      const { hostname, pathname } = new URL(route.request().url());
      const a: any = sitefile(`/${hostname}${pathname}`);
      return route.fulfill({ status: a.status ?? 200, contentType: a.type, body: a.body });
    });
    const bad: string[] = [];
    page.on('response', (r: any) => { if (r.url().startsWith(local.url) && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
    await page.goto(`${local.url}/#/add`);
    await page.getByLabel('Article link').fill('https://news.example.com/walk');
    await page.getByRole('button', { name: 'Preview' }).click();
    await page.getByRole('button', { name: 'Save & read' }).click();
    await page.waitForURL(/#\/read\//);
    await page.getByRole('heading', { name: 'A walk by the sea' }).first().waitFor();
    const kept = () => page.evaluate(async () => (await (await caches.open('paperdesk-pictures')).keys()).length);
    const article = async () => { const d: any = (await rows(page, 'docs')).find((x: any) => x.title === 'A walk by the sea'); const c: any = (await rows(page, 'contents')).find((x: any) => x.docId === d.id); return JSON.stringify([d.title, d.author, c?.html ?? d.html, c?.text ?? d.text]); };
    await f.see('the three pictures were kept', 3, kept, 30_000);
    const before = await article();
    await page.goto(`${local.url}/#/settings?section=storage`);
    const row = page.locator('.set-row').filter({ has: page.getByText('Pictures on this device', { exact: true }) });
    await f.see('Pictures on this device reports 3 pictures from 1 item', true, async () => ((await row.textContent()) ?? '').includes('3 pictures from 1 item'));
    f.note('the row', await row.textContent());
    await page.getByRole('button', { name: 'Protect my library' }).click();
    const toasts = ['This browser will keep your library', 'This browser hasn’t promised it. Your library is still saved here.'];
    await f.see('Protect my library answers with one of the two messages', true, async () => { for (const t of toasts) if (await page.getByText(t).first().isVisible()) { f.note('toast', t); return true; } return false; });
    let asked = '';
    page.once('dialog', (d: any) => { asked = d.message(); void d.accept(); });
    await page.getByRole('button', { name: 'Remove them' }).click();
    f.note('the confirmation', asked);
    await f.see('Pictures removed from this device', true, () => page.getByText('Pictures removed from this device').first().isVisible());
    await f.see('None yet.', true, async () => ((await row.textContent()) ?? '').includes('None yet.'));
    const sw = page.getByRole('button', { name: 'Keep pictures for offline reading' });
    await sw.click();
    await f.see('the switch is off', 'false', () => sw.getAttribute('aria-pressed'));
    await page.reload();
    await sw.waitFor();
    await wait(6000);
    await f.see('after a reload the switch is still off', 'false', () => sw.getAttribute('aria-pressed'));
    await f.see('and no pictures are kept', [0, true], async () => [await kept(), ((await row.textContent()) ?? '').includes('None yet.')], 500);
    await f.see('the article is unchanged', true, async () => (await article()) === before);
    await f.check('no error answers from the local server', [], async () => bad, 500);
    f.note('setup', 'Own local server from a copy of the build; news.example.com and photos.example.com are pretend sites served by the test.');
  } finally { await local.stop(); }
});
