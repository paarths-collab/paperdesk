import { flow, rows, BASE } from './helpers/harness.ts';
import { live } from './helpers/batch-B.ts';

await flow('A8', async (f) => {
  const m = `a8${Date.now()}`, title = `Shared thought ${m}`;
  const words = `SHARED${m} a made-up paragraph sent from another app, about a ferry that waits for the tide before it crosses the bay.`;
  const { page } = await f.reader();
  await page.goto(`${BASE}/?share-title=${encodeURIComponent(title)}&share-text=${encodeURIComponent(words)}`);
  await f.see('Save to Paperdesk shows', true, () => page.getByRole('heading', { name: 'Save to Paperdesk' }).isVisible());
  await f.see('with the title and words', [true, true], async () => { const t = await page.locator('main').innerText(); return [t.includes(title), t.includes(`SHARED${m}`)]; });
  const count = async () => live(await rows(page, 'docs')).length;
  await page.waitForLoadState('networkidle');
  await f.see('nothing is saved yet', 0, count);
  await page.getByRole('button', { name: 'Save for later' }).click();
  await f.see('Saved shows', true, () => page.getByText('Saved', { exact: true }).first().isVisible());
  await f.see('with the title', true, async () => (await page.locator('main').innerText()).includes(title));
  const read = page.getByRole('button', { name: 'Read now' }).or(page.getByRole('link', { name: 'Read now' }));
  await f.see('and a Read now button', 1, () => read.count());
  await read.click();
  await page.waitForURL(/#\/read\//);
  await f.see('the reader shows the shared words', true, async () => (await page.locator('article').first().innerText()).includes(words));
  await page.reload();
  await f.see('exactly one item with the shared words after a reload', [1, true], async () => {
    const docs = live(await rows(page, 'docs'));
    return [docs.length, !!docs[0]?.text.includes(words)];
  });
});
