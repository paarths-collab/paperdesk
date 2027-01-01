import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
import { saveWord, download, unzipped } from './helpers/batch-G.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
await flow('M19 a saved word inside a highlight opens the word', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m19${Date.now()}`);
  await select(page, SENTENCE);
  await page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Highlight', exact: true }).click();
  await f.see('the sentence is highlighted', [SENTENCE], async () => (await rows(page, 'highlights')).filter((h: any) => !h.lookup && !h.deleted).map((h: any) => h.text));
  await saveWord(f, page, 'laconic');
  const before = JSON.stringify(await rows(page, 'highlights'));
  await tapSaved(page, 'laconic');
  const word = page.getByRole('dialog', { name: 'Meaning' }), mark = page.getByRole('dialog', { name: 'Highlight' });
  await f.see('tapping the word opens the Meaning card with the saved meaning, not the highlight card', [true, 0], async () => [await word.getByText(MEANING).isVisible(), await mark.count()]);
  await page.waitForTimeout(600); // the card ignores the tap that opened it for half a second
  await page.keyboard.press('Escape');
  await word.waitFor({ state: 'hidden' });
  const at = await page.evaluate(() => {
    const p = [...document.querySelectorAll('article p')].find((e) => e.textContent!.includes('laconic'))!;
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      const i = n.data.indexOf('everyone');
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 8);
      const b = r.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    }
    throw new Error('word not found');
  });
  await page.mouse.click(at[0], at[1]);
  await f.see('tapping elsewhere in the sentence opens the highlight card', [true, 0], async () => [await mark.isVisible(), await word.count()]);
  await f.see('one highlight and one saved word, unchanged', true, async () => JSON.stringify(await rows(page, 'highlights')) === before);
  await f.see('no further AI request', 1, async () => (await f.aiRequests()).length);
});
