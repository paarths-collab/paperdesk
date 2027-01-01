import { readFileSync, writeFileSync, readdirSync, renameSync, cpSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { flow, rows } from './helpers/harness.ts';
import { copyBuild, startServer } from './helpers/servers.ts';
import { go, addItem } from './helpers/batch-F.ts';
/** Makes the copy's build into a "second build": every script gets a new name, and the service worker is stamped again by the app's own script. */
async function secondBuild(dir: string) {
  const assets = join(dir, 'dist', 'assets');
  const names = readdirSync(assets).filter((n) => n.endsWith('.js'));
  const renamed = (text: string) => names.reduce((t, n) => t.split(n).join(n.replace(/\.js$/, '.v2.js')), text);
  for (const n of names) writeFileSync(join(assets, n), renamed(readFileSync(join(assets, n), 'utf8')));
  for (const n of names) renameSync(join(assets, n), join(assets, n.replace(/\.js$/, '.v2.js')));
  const index = join(dir, 'dist', 'index.html');
  writeFileSync(index, renamed(readFileSync(index, 'utf8')));
  mkdirSync(join(dir, 'public'), { recursive: true });
  cpSync(resolve(import.meta.dirname, '..', 'public', 'sw.js'), join(dir, 'public', 'sw.js'));
  const { buildServiceWorker } = await import(pathToFileURL(join(dir, 'scripts', 'build-sw.mjs')).href);
  await buildServiceWorker(join(dir, 'dist'));
}
await flow('U3 a new build is offered and Reload moves to it', async (f) => {
  const dir = copyBuild('u3');
  const server = await startServer('u3', {}, { dir });
  try {
    const { page } = await f.reader();
    await go(page, '#/', server.url);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload();
    await f.see('setup: the service worker controls the page', true, () => page.evaluate(() => !!navigator.serviceWorker.controller));
    const id = await addItem(page, 'Kept across updates', 'This text must still be here after the update.', server.url);
    await go(page, '#/library', server.url);
    const script = () => page.evaluate(() => document.querySelector('script[type=module][src]')!.getAttribute('src'));
    const first = await script();
    await page.evaluate(() => { (window as any).__sameDocument = true; });
    await secondBuild(dir);
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
    const note = page.getByRole('status').filter({ hasText: 'Update available' });
    await f.see("'Update available' is shown", true, () => note.isVisible(), 30_000);
    await f.see("with 'Reload' and 'Not now'", [1, 1], async () => [await note.getByRole('button', { name: 'Reload' }).count(), await note.getByRole('button', { name: 'Not now' }).count()]);
    await page.waitForTimeout(3000);
    await f.see('the page was not reloaded by itself', [true, first], async () => [await page.evaluate(() => !!(window as any).__sameDocument), await script()]);
    await note.getByRole('button', { name: 'Reload' }).click();
    await f.see("'Reload' loads the new build", first!.replace(/\.js$/, '.v2.js'), () => script().catch(() => ''), 30_000);
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    await page.waitForTimeout(3000);
    await f.see('the message is gone', 0, () => note.count());
    await f.see('the item is still in the Library', 1, () => page.getByRole('heading', { name: 'Kept across updates' }).count());
    await f.see('and stored once', [id], async () => (await rows(page, 'docs')).map((d: any) => d.id));
  } finally { await server.stop(); }
});
