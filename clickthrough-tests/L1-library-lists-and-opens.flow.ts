import { flow, rows, BASE } from './helpers/harness.ts';
import { addMd, live } from './helpers/batch-B.ts';

await flow('L1', async (f) => {
  const m = `l1${Date.now()}`;
  const one = `Orchard notes ${m}`, two = `Harbour notes ${m}`;
  const { page } = await f.reader();
  await addMd(page, one, `The orchard piece ${m} speaks of a persimmon tree beside the wall.`);
  await addMd(page, two, `The harbour piece ${m} speaks of a lighthouse keeper and his boat.`);
  const text = async () => live(await rows(page, 'docs')).map((d: any) => [d.title, d.text]).sort();
  const before = await text();

  await page.goto(`${BASE}/#/inbox`);
  const item = (title: string) => page.getByRole('heading', { level: 3, name: title }).getByRole('link');
  await f.see('the Library heading, the count and both titles show', [true, true, 1, 1], async () => [
    await page.getByRole('heading', { name: 'Library', level: 1 }).isVisible(), await page.getByText('2 items', { exact: true }).isVisible(), await item(one).count(), await item(two).count()]);
  const search = page.getByRole('searchbox', { name: 'Search the library' }).or(page.getByRole('textbox', { name: 'Search the library' }));
  await search.fill('persimmon');
  await f.see('searching a word of one item lists only that item', [1, 0], async () => [await item(one).count(), await item(two).count()]);
  await search.fill('');
  await f.see('clearing the search lists both again', [1, 1], async () => [await item(one).count(), await item(two).count()]);
  await item(two).first().click();
  await page.waitForURL(/#\/read\//);
  await f.see('the reader opens that item with its own text', [true, false], async () => {
    const t = await page.locator('article').first().innerText();
    return [t.includes('lighthouse keeper'), t.includes('persimmon')];
  });
  await page.goto(`${BASE}/#/inbox`);
  await page.reload();
  await f.see('both items are listed after a reload', [1, 1], async () => [await item(one).count(), await item(two).count()]);
  await f.see('their stored text is unchanged', before, text);
});
