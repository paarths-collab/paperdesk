import { flow, rows, BASE } from './helpers/harness.ts';
import { live } from './helpers/batch-B.ts';

await flow('A14', async (f) => {
  const m = `${Date.now()}`, title = `Photographed page ${m}`;
  const { context, page } = await f.reader();
  const outside: string[] = [];
  context.on('request', (r: any) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1') outside.push(u.host); });
  // A picture of clear printed English, made here.
  const maker = await context.newPage();
  await maker.setViewportSize({ width: 900, height: 1100 });
  await maker.setContent(`<body style="margin:60px;background:#fff;color:#000;font:34px/1.7 'DejaVu Serif',Georgia,serif"><p>The lighthouse keeper walked down to the harbour every morning.</p><p>He counted the fishing boats and wrote the number in a small green book.</p><p>Nobody in the village knew why he did it, and nobody ever asked him.</p></body>`);
  const picture = await maker.screenshot();
  await maker.close();
  await page.goto(`${BASE}/#/add?tab=file`);
  await page.locator('summary', { hasText: 'Photos of a book’s pages' }).click();
  await page.locator('.ocr-photos input[type=file]').setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: picture });
  await page.getByRole('textbox', { name: 'Name' }).fill(title);
  await page.getByRole('button', { name: 'Read the pages' }).click();
  await page.waitForURL(/#\/read\//, { timeout: 30_000 });
  await f.see('after reading on the device the reader shows the words of the picture', [true, true, true], async () => {
    const t = (await page.locator('article').first().innerText()).replace(/\s+/g, ' ');
    return [t.includes('lighthouse keeper walked down'), t.includes('small green book'), t.includes('nobody ever asked him')];
  }, 90_000);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Original pages' }).or(page.getByRole('button', { name: 'Original pages' })).first().click();
  const original = page.getByRole('dialog', { name: 'Original pages' });
  await f.see('the picture of the page is shown', true, () => original.locator('img, canvas').first().evaluate((e: any) => (e.naturalWidth ?? e.width) > 300 && e.getBoundingClientRect().width > 100), 30_000);
  await page.reload();
  await f.see('one book with the read words after a reload', [1, 'book', true], async () => {
    const docs = live(await rows(page, 'docs'));
    return [docs.length, docs[0]?.kind, !!docs[0]?.text.replace(/\s+/g, ' ').includes('small green book')];
  });
  await f.see('nothing went to the AI service', 0, async () => (await f.aiRequests()).length);
  await f.see('the browser asked no other site', [], async () => outside);
});
