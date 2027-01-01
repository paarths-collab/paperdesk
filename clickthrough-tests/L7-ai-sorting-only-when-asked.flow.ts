import { flow, rows, BASE } from './helpers/harness.ts';
import { libraryTitle, live, paragraphs } from './helpers/batch-B.ts';

await flow('L7', async (f) => {
  const m = `l7${Date.now()}`;
  const one = `First sorted piece ${m}`, two = `Second sorted piece ${m}`, three = `Uploaded piece ${m}`;
  const { page } = await f.reader();
  const answers = (list: unknown[]) => fetch(`${process.env.CT_AI_URL}/__answers`, { method: 'POST', body: JSON.stringify(list.map((a) => JSON.stringify(a))) });
  const count = async () => (await f.aiRequests()).length;
  const paste = async (title: string, tag: string) => {
    await page.goto(`${BASE}/#/add?tab=paste`);
    await page.getByRole('textbox', { name: 'Title' }).first().fill(title);
    await page.getByRole('textbox', { name: 'Paste the article here' }).fill(paragraphs(`${m}-${tag}`, 4).join('\n\n'));
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await page.locator('.result').waitFor();
  };
  const why = page.locator('.result p.why[aria-live]');
  await page.goto(`${BASE}/#/settings?section=ai`);
  const sorting = page.getByRole('switch', { name: 'Sort new articles with AI' }).or(page.getByRole('button', { name: 'Sort new articles with AI' }));
  await sorting.waitFor();
  const state = async () => (await sorting.getAttribute('aria-checked')) ?? (await sorting.getAttribute('aria-pressed'));
  await f.see('Sort new articles with AI starts off', 'false', state);

  await paste(one, 'one');
  await f.see('the preview says Sorted as a genre', true, async () => /^Sorted as \S+/.test(await why.innerText()));
  await page.waitForLoadState('networkidle');
  await f.see('no AI request', 0, count);
  await page.locator('summary', { hasText: 'Edit details and tags' }).click();
  const genre = page.getByRole('combobox', { name: 'Genre' });
  const old = await genre.inputValue();
  const next = (await genre.locator('option').allTextContents()).find((g: string) => g !== old && g !== 'General')!;
  await answers([{ genre: next, tags: ['ctharbour', 'ctferry'], summary: `AISUMMARY${m} the made-up answer.`, level: 'Easy' }]);
  await page.getByRole('button', { name: 'Suggest these with AI' }).click();
  await f.see('it says AI suggests the answered genre', `AI suggests ${next}`, () => why.innerText());
  await f.see('with the answered tags and summary', ['ctharbour, ctferry', `AISUMMARY${m} the made-up answer.`], async () => [await page.getByRole('textbox', { name: 'Tags' }).inputValue(), await page.getByRole('textbox', { name: 'Summary' }).inputValue()]);
  await f.see('one sorting request so far', 1, count);
  await page.getByRole('button', { name: 'Save to library' }).click();
  await libraryTitle(page, one).waitFor();

  await page.goto(`${BASE}/#/settings?section=ai`);
  await sorting.click();
  await f.see('the switch is on', 'true', state);
  await answers([{ genre: next, tags: ['ctsecond'], summary: `AISECOND${m} answer.`, level: 'Easy' }]);
  await paste(two, 'two');
  await f.see('the AI suggestion appears without asking', `AI suggests ${next}`, () => why.innerText());
  await f.see('two sorting requests', 2, count);

  await page.goto(`${BASE}/#/add?tab=file`);
  await page.reload();
  await page.locator('main input[type=file]').first().setInputFiles({ name: `${three}.md`, mimeType: 'text/markdown', buffer: Buffer.from(`# ${three}\n\nFILEMARK${m} opens the uploaded piece.\n\n${paragraphs(`${m}-three`, 3).join('\n\n')}`) });
  await page.locator('.result').waitFor();
  await f.see('the uploaded file is sorted on the device', true, async () => /^Sorted as \S+/.test(await why.innerText()));
  await page.waitForLoadState('networkidle');
  await page.goto(`${BASE}/#/inbox`);
  await page.reload();
  await f.see('the first item keeps the suggested genre, tags and summary after a reload', [next, ['ctharbour', 'ctferry'], `AISUMMARY${m} the made-up answer.`], async () => {
    const d = live(await rows(page, 'docs')).find((x: any) => x.title === one);
    return [d?.genre, d?.tags, d?.summary];
  });
  await f.see('exactly two sorting requests, none holding the uploaded file marker', [2, false], async () => { const list = await f.aiRequests(); return [list.length, list.some((r) => r.text.includes(`FILEMARK${m}`))]; });
});
