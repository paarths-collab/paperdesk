import { flow, rows, everything } from './helpers/harness.ts';
import { BASE } from './helpers/harness.ts';
import { docx, epub, live, pdf } from './helpers/batch-B.ts';

await flow('A4', async (f) => {
  const m = `a4${Date.now()}`;
  const { page } = await f.reader();
  const bookTitle = `Two chapters ${m}`;
  await page.goto(`${BASE}/#/add?tab=file`);
  await page.locator('main input[type=file]').first().setInputFiles({ name: `book-${m}.epub`, mimeType: 'application/epub+zip', buffer: epub(bookTitle, m) });
  await f.see('the book is announced as ready to save', true, () => page.getByText(/Ready to save: /).first().isVisible());
  await f.see('a preview with the title is shown', true, async () => (await page.locator('.result').innerText()).includes(bookTitle));
  await page.getByRole('button', { name: 'Save & read' }).first().click();
  await page.waitForURL(/#\/read\//);
  const article = page.locator('article').first();
  await f.see('the reader has both chapters and the footnote', [true, true, true], async () => {
    const t = await article.textContent();
    return [t!.includes(`EPUBONE ${m}`), t!.includes(`EPUBTWO ${m}`), t!.includes(`FOOTNOTE ${m}`)];
  });
  await f.see('the reader shows the picture', true, () => page.evaluate(() => [...document.querySelectorAll('article img')].some((i: any) => i.complete && i.naturalWidth === 320)));

  await page.getByRole('link', { name: 'Back to the library' }).click();
  await page.goto(`${BASE}/#/`);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  const titles = { pdf: `Paged ${m}`, docx: `Worded ${m}`, md: `Marked ${m}`, txt: `Plain ${m}`, html: `Saved page ${m}` };
  const files = [
    { name: `${titles.pdf}.pdf`, type: 'application/pdf', data: pdf([titles.pdf, `PDFMARK ${m} is the sentence of the paged file.`, 'It goes on for a second made-up line of ordinary words.', 'A third line keeps the page from looking empty at all.']) },
    { name: `${titles.docx}.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: docx(titles.docx, [`DOCXMARK ${m} is the sentence of the word file.`, 'It goes on with ordinary made-up words about the harbour.']) },
    { name: `${titles.md}.md`, type: 'text/markdown', data: Buffer.from(`# ${titles.md}\n\nMDMARK ${m} is the sentence of the markdown file.`) },
    { name: `${titles.txt}.txt`, type: 'text/plain', data: Buffer.from(`${titles.txt}\n\nTXTMARK ${m} is the sentence of the text file.\n\nAnother plain paragraph follows it here.`) },
    { name: `${titles.html}.html`, type: 'text/html', data: Buffer.from(`<!doctype html><html lang="en"><head><title>${titles.html}</title></head><body><article><h1>${titles.html}</h1><p>HTMLMARK ${m} is the sentence of the saved web page.</p><p>The shops were open, the street was quiet and nobody was in any hurry to leave before the lamps came on in the town by the sea.</p></article></body></html>`) },
  ];
  // The five files are dropped on the window at once, as a drag from the desktop does.
  const transfer = await page.evaluateHandle((list: any[]) => {
    const dt = new DataTransfer();
    for (const x of list) dt.items.add(new File([Uint8Array.from(atob(x.data), (c) => c.charCodeAt(0))], x.name, { type: x.type }));
    return dt;
  }, files.map((x) => ({ name: x.name, type: x.type, data: x.data.toString('base64') })));
  await page.dispatchEvent('body', 'dragover', { dataTransfer: transfer });
  await page.dispatchEvent('body', 'drop', { dataTransfer: transfer });
  await f.see('the Add screen opens and the list ends with Done: 5 added', true, () => page.getByText('Done: 5 added.').isVisible(), 60_000);
  const list = page.getByRole('region', { name: 'Files' });
  f.note('list', await list.innerText());
  await f.see('each of the five rows has an Open link', 5, () => list.getByRole('link', { name: /^Open / }).count());

  const stored = live(await rows(page, 'docs'));
  f.note('stored titles', stored.map((d: any) => d.title));
  const marks: [string, string][] = [[bookTitle, `EPUBTWO ${m}`], [titles.pdf, `PDFMARK ${m}`], [titles.docx, `DOCXMARK ${m}`], [titles.md, `MDMARK ${m}`], [titles.txt, `TXTMARK ${m}`], [titles.html, `HTMLMARK ${m}`]];
  for (const [, mark] of marks) {
    const kind = mark.split(' ')[0];
    await page.goto(`${BASE}/#/inbox`);
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    // The title is read from the stored item that holds this file's sentence, then opened from the Library.
    const doc = live(await rows(page, 'docs')).find((d: any) => JSON.stringify(d).includes(mark));
    if (!doc) { await f.check(`${kind}: an item holds its sentence`, true, async () => false, 100); continue; }
    await page.getByRole('link', { name: doc.title }).first().click();
    await page.waitForURL(/#\/read\//);
    await f.check(`${kind}: opened from the Library it shows its own sentence`, true, async () => (await page.locator('body').innerText()).includes(mark), 30_000);
  }

  await page.reload();
  await page.goto(`${BASE}/#/inbox`);
  await page.reload();
  await f.see('after a reload the Library lists six items', true, () => page.getByText('6 items', { exact: true }).isVisible());
  await f.see('six stored items, each once', [6, 6], async () => { const docs = live(await rows(page, 'docs')); return [docs.length, new Set(docs.map((d: any) => d.title)).size]; });
  await f.see('every marker sentence is stored', [true, true, true, true, true, true], async () => { const all = await everything(page); return marks.map(([, mark]) => all.includes(mark)); });
  await f.see('nothing was sent to the AI service', 0, async () => (await f.aiRequests()).length);
});
