import { flow, rows, BASE } from './helpers/harness.ts';
import { addMd, live, paragraphs } from './helpers/batch-B.ts';

await flow('L6', async (f) => {
  const m = `l6${Date.now()}`;
  const { context, page } = await f.reader();
  const body = (tag: string) => paragraphs(`${m}-${tag}`, 60).join('\n\n');
  const first = await addMd(page, `Long walk ${m}`, body('one'));
  const second = await addMd(page, `Long river ${m}`, body('two'));
  const target = page.locator('article p', { hasText: `Paragraph 30 of the made-up piece ${m}-two` });
  await target.hover();
  await target.evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
  await page.mouse.wheel(0, 40);
  const progress = async () => live(await rows(page, 'docs')).find((d: any) => d.id === second)?.progress ?? 0;
  await f.see('the place in the second item is kept', true, async () => (await progress()) > 0.3 && (await progress()) < 0.75);
  f.note('progress saved', await progress());
  const again = await f.tab(context);
  await again.goto(`${BASE}/#/continue`);
  await again.waitForURL(/#\/read\//);
  await f.see('the reader opens the second item', true, async () => decodeURIComponent(again.url()).includes(second) && !decodeURIComponent(again.url()).includes(first));
  await f.see('near the place left', true, () => again.locator('article p', { hasText: `Paragraph 30 of the made-up piece ${m}-two` }).evaluate((e: any) => Math.abs(e.getBoundingClientRect().top) < 860));
  await f.see('read-only apart from its own place: still two items', 2, async () => live(await rows(again, 'docs')).length);
  const fresh = await f.reader();
  await fresh.page.goto(`${BASE}/#/continue`);
  await f.see('in a fresh profile Home opens', [false, true], async () => [/#\/(continue|read)/.test(fresh.page.url()), await fresh.page.getByRole('button', { name: 'Open AI chat' }).first().isVisible()]);
  f.note('fresh profile address', fresh.page.url());
});
