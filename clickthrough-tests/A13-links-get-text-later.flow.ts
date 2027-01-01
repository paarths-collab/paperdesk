import { flow, rows } from './helpers/harness.ts';
import { article, libraryTitle, live, openLibrary, startSite } from './helpers/batch-B.ts';

await flow('A13', async (f) => {
  const m = `a13${Date.now()}`, one = `First saved link ${m}`, two = `Second saved link ${m}`;
  const first = `http://first.ct-synthetic-site.com/read/${m}`, second = `http://second.ct-synthetic-site.com/read/${m}`;
  const site = await startSite('a13', {});
  try {
    const { context, page } = await f.reader();
    // "Open the original" is not pressed; should the browser ask a made-up host for anything, it gets nothing.
    await context.route((u: URL) => u.hostname.endsWith('ct-synthetic-site.com'), (route: any) => route.abort());
    await page.goto(`${site.url}/#/bring?page=lists`);
    const bookmarks = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n<DT><A HREF="${first}" ADD_DATE="1767000000">${one}</A>\n<DT><A HREF="${second}" ADD_DATE="1767000100">${two}</A>\n</DL><p>\n`;
    await page.getByLabel('Choose files of saved links').setInputFiles({ name: 'bookmarks.html', mimeType: 'text/html', buffer: Buffer.from(bookmarks) });
    await page.getByRole('button', { name: 'Bring them in' }).click();
    await f.see('it says 2 links added', true, () => page.getByText('2 links added. A link gets its text when you open it.').isVisible());
    f.allow((p) => /\/api\/fetch (502|504)$/.test(p) || /status of (502|504)/.test(p), 'the made-up site is failing on purpose in this step');
    await openLibrary(page, site.url);
    await libraryTitle(page, one).click();
    const button = (name: string) => page.getByRole('button', { name }).or(page.getByRole('link', { name }));
    await f.see('the item page gives a plain reason and three ways on', [true, 1, 1, 1], async () => {
      const t = await page.locator('main').innerText();
      return [t.includes("Couldn't reach that site. Check the link and your internet connection."), await button('Open the original').count(), await button('Paste the text').count(), await button('Try again').count()];
    }, 30_000);
    f.note('reason shown', await page.locator('main').innerText());
    site.set({ [first]: { body: article(one, `${m}-one`) }, [second]: { body: article(two, `${m}-two`), delay: 4000 } });
    await button('Try again').click();
    await f.see('the reader opens with the article text', true, async () => (await page.locator('article').first().innerText()).includes(`OPENING ${m}-one`), 30_000);
    await openLibrary(page, site.url);
    const bar = page.getByRole('region', { name: 'Getting the text of saved links' });
    await page.getByRole('button', { name: /^Get it/ }).click();
    let line = '';
    await f.see('the getting-text line counts it', true, async () => { if (await bar.count()) line = await bar.innerText(); return /1 got, 0 to go|0 got, 1 to go/.test(line); });
    f.note('getting-text line', line);
    const texts = async () => { const docs = live(await rows(page, 'docs')); return [docs.length, docs.some((d: any) => d.text.includes(`OPENING ${m}-one`)), docs.some((d: any) => d.text.includes(`OPENING ${m}-two`))]; };
    await f.see('the other item then has its text', [2, true, true], texts, 60_000);
    await page.reload();
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    await f.see('both items hold their text after a reload, each once', [2, true, true], texts);
    await f.see('each listed once', [1, 1], async () => [await libraryTitle(page, one).count(), await libraryTitle(page, two).count()]);
    f.note('site log', site.log());
  } finally {
    await site.stop();
  }
});
