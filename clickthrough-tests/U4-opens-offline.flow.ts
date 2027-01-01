import { flow, rows } from './helpers/harness.ts';
import { go, addItem } from './helpers/batch-F.ts';
await flow('U4 the app opens and reads offline', async (f) => {
  const title = 'Readable without a connection', body = 'The lighthouse keeper wrote this down for later.';
  const { context, page } = await f.reader();
  await go(page, '#/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  const id = await addItem(page, title, body);
  await f.see('setup: the service worker controls the page', true, () => page.evaluate(() => !!navigator.serviceWorker.controller));
  await page.waitForTimeout(1500);
  const library = async () => JSON.stringify([(await rows(page, 'docs')).map((d: any) => [d.id, d.title, d.deleted]), await rows(page, 'notes'), await rows(page, 'highlights')]);
  const before = await library();
  await go(page, '#/');
  f.allow((p) => /ERR_INTERNET_DISCONNECTED|Failed to load resource|\/api\//.test(p), 'the journey itself: the connection is off, so requests to the server fail');
  await context.setOffline(true);
  await page.reload();
  await f.see('offline: Home lists the item', true, async () => (await page.locator('main').innerText()).includes(title));
  await go(page, `#/read/${id}`);
  await f.see('offline: its text is readable', true, () => page.locator('article p', { hasText: body }).isVisible());
  for (const [hash, heading] of [['#/notes', 'Notes'], ['#/settings', 'Settings'], ['#/explore', 'Explore']]) {
    await page.goto(new URL(hash, page.url().split('#')[0]).href);
    await page.reload();
    await f.see(`offline: ${heading} loads`, true, () => page.getByRole('heading', { name: heading, level: 1 }).first().isVisible());
  }
  await context.setOffline(false);
  await go(page, '#/');
  await page.reload();
  await f.see('online again: Home as before', true, async () => (await page.locator('main').innerText()).includes(title));
  await f.see('the library is unchanged (apart from the opened mark)', true, async () => (await library()) === before);
});
