import { flow, rows } from './helpers/harness.ts';
import { article, idOf, live, png, startSite } from './helpers/batch-B.ts';

await flow('A1', async (f) => {
  const m = `a1${Date.now()}`, title = `Harbour lamps ${m}`;
  const address = `http://stories.ct-synthetic-site.com/read/${m}`, picture = `https://stories.ct-synthetic-site.com/pictures/${m}.png`;
  const image = png();
  const site = await startSite('a1', { [address]: { body: article(title, m, picture) }, [picture]: { type: 'image/png', base64: image.toString('base64') } });
  try {
    const { context, page } = await f.reader();
    let offline = false;
    const asked = { online: 0, offline: 0 };
    // The browser itself shows a picture from its site while online. Here the test is that site; offline it hands out nothing.
    await context.route('https://stories.ct-synthetic-site.com/**', (route: any) => {
      if (offline) { asked.offline++; return route.abort('internetdisconnected'); }
      asked.online++;
      return route.fulfill({ contentType: 'image/png', body: image });
    });
    const loaded = () => page.evaluate((url: string) => [...document.querySelectorAll('article img')].some((i: any) => i.src === url && i.complete && i.naturalWidth === 320), picture);

    await page.goto(`${site.url}/#/add?tab=link`);
    await page.getByRole('textbox', { name: 'Article link' }).fill(address);
    await page.getByRole('button', { name: 'Preview' }).click();
    await f.see('the screen says it found the title', true, () => page.getByText(`Found “${title}”.`).isVisible());
    const preview = page.locator('.result');
    await f.see('the preview has the title, the text and the picture', [true, true, 1],
      async () => [(await preview.innerText()).includes(title), (await preview.innerText()).includes(`OPENING ${m}`), await preview.locator('img').count()]);
    await page.getByRole('button', { name: 'Save & read' }).click();
    await page.waitForURL(/#\/read\//);
    const id = idOf(page.url());
    await f.see('the reader opens the article with its text and picture', [true, true, true], async () => {
      const text = await page.locator('article').first().innerText();
      return [text.includes(`OPENING ${m}`), text.includes(`CLOSING ${m}`), await loaded()];
    });

    await f.see('the app keeps its own copy of the picture', true,
      () => page.evaluate(async (url: string) => !!(await (await caches.open('paperdesk-pictures')).match(url)), picture), 30_000);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await f.see('the app is controlled by its service worker before going offline', true, () => page.evaluate(() => !!navigator.serviceWorker.controller));

    const pageRequests = site.hits(address);
    offline = true;
    await context.setOffline(true);
    f.allow((p) => p.includes('ERR_INTERNET_DISCONNECTED'), 'the test itself takes the connection away');
    await page.reload();
    await page.goto(`${site.url}/#/inbox`);
    await page.getByRole('link', { name: title }).first().click();
    await page.waitForURL(/#\/read\//);
    await f.see('offline, the item opened from the Library shows the same text and picture', [true, true, true], async () => {
      const text = await page.locator('article').first().innerText();
      return [text.includes(`OPENING ${m}`), text.includes(`CLOSING ${m}`), await loaded()];
    });
    await page.reload();
    await f.see('after an offline reload the text and picture still show', [true, true], async () => [(await page.locator('article').first().innerText()).includes(`CLOSING ${m}`), await loaded()]);
    await f.see('exactly one item with that address is stored, after the offline reload', [1, true], async () => {
      const docs = live(await rows(page, 'docs')).filter((d: any) => d.url === address);
      return [docs.length, docs[0]?.id === id];
    });
    await f.see('the site was asked for the page exactly once', [1, 1], async () => [pageRequests, site.hits(address)]);
    await f.see('no request left the browser for the picture while offline: it came from the kept copy', 0, async () => asked.offline);
    f.note('site log', site.log());
    f.note('browser requests for the picture', asked);
    await context.setOffline(false);
  } finally {
    await site.stop();
  }
});
