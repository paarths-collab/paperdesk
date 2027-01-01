import { flow, rows, BASE } from './helpers/harness.ts';
import { live, paragraphs } from './helpers/batch-B.ts';

await flow('A3', async (f) => {
  const m = `a3${Date.now()}`, title = `Pasted piece ${m}`;
  const paras = paragraphs(m, 5), text = paras.join('\n\n');
  const { page } = await f.reader();
  await page.goto(`${BASE}/#/add?tab=paste`);
  const name = page.getByRole('textbox', { name: 'Title' }), box = page.getByRole('textbox', { name: 'Paste the article here' });
  await name.fill(title);
  await box.fill(text);
  await page.reload();
  const held = async () => { const t = await box.evaluate((e: any) => e.value ?? e.innerText); return [await name.inputValue(), paras.every((p) => t.includes(p))]; };
  await f.see('after a reload the title and pasted text are still there', [title, true], held);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('.result').waitFor();
  await page.getByRole('button', { name: 'Save & read' }).click();
  await page.waitForURL(/#\/read\//);
  await f.see('the reader opens the new item with its title and all paragraphs', [true, true], async () => {
    const t = await page.locator('article').first().innerText();
    return [(await page.getByRole('heading', { level: 1, name: title }).count()) > 0, paras.every((p) => t.includes(p))];
  });
  await page.reload();
  await f.see('one item with those paragraphs after a reload', [1, title, true], async () => {
    const docs = live(await rows(page, 'docs'));
    return [docs.length, docs[0]?.title, paras.every((p) => docs[0]?.text.includes(p))];
  });
  await page.goto(`${BASE}/#/add?tab=paste`);
  await box.waitFor();
  await f.see('the Paste box is empty on the next visit', ['', ''], async () => [await name.inputValue(), (await box.evaluate((e: any) => e.value ?? e.innerText)).trim()]);
});
