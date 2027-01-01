import { flow, rows } from './helpers/harness.ts';
import { addText } from './helpers/batch-E.ts';
import { fakeSpeech, marked } from './helpers/batch-E-browser.ts';

const sentence = (n: number) => `Step ${n} of the river walk passes a different landmark, and the walker writes it down carefully before going on along the old towpath toward the next lock and the bridge beyond it.`;

await flow('V1 listening marks words, resumes the same sentence and keeps the place', async (f) => {
  const { context, page } = await f.reader();
  await fakeSpeech(context);
  const speechCalls: string[] = [];
  context.on('request', (r: any) => { if (new URL(r.url()).pathname === '/api/speech') speechCalls.push(r.method()); });
  await addText(page, `v1-${Date.now()}`, ['# River walk', ...Array.from({ length: 30 }, (_, i) => sentence(i + 1))].join('\n\n'));
  const said = () => page.evaluate(() => (window as any).__said as string[]);
  const last = async () => (await said()).at(-1)?.trim();
  const end = async (n: number) => { await page.evaluate(() => (window as any).__end()); await f.see(`sentence ${n} is asked for`, sentence(n), last); await page.waitForTimeout(100); };
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  await f.see('the stand-in is asked to say the first sentence', sentence(1), async () => (await said())[0]?.trim());
  await page.waitForTimeout(200);
  await page.evaluate(() => (window as any).__boundary(0, 4));
  await f.see('the sentence is marked', [sentence(1)], async () => (await marked(page, 'kit-said')).map((s: string) => s.trim()));
  await f.see('the spoken word is marked', ['Step'], async () => (await marked(page, 'kit-word')).map((s: string) => s.trim()));
  await page.evaluate((at: number) => (window as any).__boundary(at, 5), sentence(1).indexOf('river'));
  await f.see('the mark moves with the next boundary', ['river'], async () => (await marked(page, 'kit-word')).map((s: string) => s.trim()));
  await end(2);
  await end(3);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const count = (await said()).length;
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Go on listening' }).click();
  await f.see('it says the third sentence again', [count + 1, sentence(3)], async () => [(await said()).length, await last()]);
  // Further on, so that the place differs clearly from the top of the page.
  for (let n = 4; n <= 14; n++) await end(n);
  const para = page.locator('article p', { hasText: 'Step 14 of the river walk' });
  const inView = () => para.evaluate((e: Element) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  await f.see('the page follows the voice', true, inView);
  await page.getByRole('button', { name: 'Stop listening' }).click();
  await page.waitForTimeout(1500);
  const progress = async () => (await rows(page, 'docs'))[0].progress;
  f.note('saved progress', await progress());
  await f.see('a reading position is saved', true, async () => (await progress()) > 0.2);
  await page.reload();
  await page.locator('article p').first().waitFor();
  await f.see('the reader opens at the same place', true, inView);
  await f.see('no request to /api/speech', 0, async () => speechCalls.length);
  await f.see('no request to the AI service', 0, async () => (await f.aiRequests()).length);
});
