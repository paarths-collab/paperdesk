import { flow, rows, select, everything } from './helpers/harness.ts';
import { addItem, openItem, paras, para, toolbar, onWords, painted, tapWords, said, says, highlights, live, itemContent, topOf, onScreen, wheelTo } from './helpers/batch-C.ts';
await flow('R7 search inside an item', async (f) => {
  const { page } = await f.reader();
  const m = `r7${Date.now()}`;
  const text = `# Search ${m}\n\nFirst a zephyrine wind came in.\n\n${paras('A', 15)}\n\nLater the Zephyrine flag was raised.\n\n${paras('B', 15)}\n\nAt last the zephyrine song ended.\n\n${paras('C', 4)}`;
  const id = await addItem(page, m, text, 'At last the zephyrine song');
  await onWords(page, 'walks past the orchard', 'Highlight');
  await f.see('a highlight for the read-only check', 1, async () => (await highlights(page)).length);
  const before = [await itemContent(page, id), JSON.stringify(await rows(page, 'highlights'))];
  await page.evaluate(() => scrollTo(0, 0));
  await page.keyboard.press('/');
  const box = page.getByRole('searchbox', { name: 'Search this article and your library' });
  await box.waitFor();
  await box.fill('zephyrine');
  const here = page.getByRole('region', { name: 'In this article' });
  const marks = () => page.evaluate(() => [...((CSS as any).highlights.get('kit-find') ?? [])].map((r: Range) => r.toString()));
  await f.see("'1 of 3'", true, async () => (await here.innerText()).includes('1 of 3'));
  await f.see('the matches are marked', ['zephyrine', 'Zephyrine', 'zephyrine'], marks);
  const back = page.getByRole('button', { name: 'Back to where you were' });
  for (const [n, words] of [[1, 'First a zephyrine'], [2, 'Later the Zephyrine'], [3, 'At last the zephyrine']] as const) {
    await box.press('Enter');
    await f.see(`Enter ${n}: '${n} of 3'`, true, async () => (await here.innerText()).includes(`${n} of 3`));
    await f.see(`Enter ${n}: that match is on screen`, true, async () => { const y = await topOf(page, words); return y !== null && y >= 0 && y < 820; });
    f.note(`way back offered after Enter ${n}`, await back.isVisible());
    await page.waitForTimeout(400);
  }
  await f.see("'Back to where you were' is offered", true, () => back.isVisible());
  await box.fill('quetzalcoatl');
  await f.see("'No matches'", true, async () => (await here.innerText()).includes('No matches'));
  await f.see('no marks', [], marks);
  await f.see('item and highlights unchanged', before, async () => [await itemContent(page, id), JSON.stringify(await rows(page, 'highlights'))]);
});
