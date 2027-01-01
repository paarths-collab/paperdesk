import { flow, rows, BASE } from './helpers/harness.ts';
import { libraryTitle, live, openLibrary } from './helpers/batch-B.ts';

await flow('A11', async (f) => {
  const m = `a11${Date.now()}`, book = `Made Up Voyage ${m}`;
  const one = `FIRSTMARK${m} the tide keeps its own calendar`, two = `SECONDMARK${m} a lantern is a promise to somebody late`, note = `NOTEMARK${m} worth remembering`;
  const entry = (kind: string, where: string, second: string, text: string) => `${book} (Jo Synthetic)\r\n- Your ${kind} on ${where} | Added on Monday, January 5, 2026 9:00:${second} AM\r\n\r\n${text}\r\n==========\r\n`;
  const clippings = entry('Highlight', 'page 3 | Location 40-42', '01', one) + entry('Note', 'page 3 | Location 42', '20', note) + entry('Highlight', 'page 9 | Location 120-122', '40', two);
  const { page } = await f.reader();
  await page.goto(`${BASE}/#/bring`);
  await page.getByRole('link', { name: 'Kindle', exact: true }).click();
  await page.getByRole('link', { name: 'My highlights and notes' }).click();
  await page.getByLabel('Choose files to bring in').setInputFiles({ name: 'My Clippings.txt', mimeType: 'text/plain', buffer: Buffer.from(clippings) });
  await f.see('Here is what was found shows', true, () => page.getByRole('heading', { name: 'Here is what was found' }).isVisible());
  const found = page.locator('li.bring-book');
  await f.see('with the book, its counts and New', [1, true, true, true], async () => {
    const t = await found.innerText();
    return [await found.count(), t.includes(book) || (await found.locator('input').evaluateAll((l: any[], b: string) => l.some((i) => i.value === b), book)), /2 highlights/.test(t), /\bNew\b/.test(t)];
  });
  f.note('found', await found.innerText());
  const items = async () => live(await rows(page, 'docs')).length;
  const marks = async () => live(await rows(page, 'highlights')).length;
  await f.see('nothing is saved yet', [0, 0], async () => [await items(), await marks()]);
  await page.getByRole('button', { name: 'Save 1 book' }).click();
  await f.see('Saved: 1 book, 2 highlights.', true, () => page.getByText('Saved: 1 book, 2 highlights.').isVisible());
  await f.see('with Undo this import', true, () => page.getByRole('button', { name: 'Undo this import' }).isVisible());
  await openLibrary(page);
  await libraryTitle(page, book).click();
  await page.waitForURL(/#\/(read|item)\//);
  await f.see('the opened book lists the highlights with their words', [true, true, true], async () => { const t = await page.locator('body').innerText(); return [t.includes(one), t.includes(two), t.includes(note)]; });
  f.note('book screen', page.url());
  await page.goto(`${BASE}/#/bring`);
  await page.getByRole('button', { name: 'Undo your last import' }).click();
  await f.see('The import was undone.', true, () => page.getByText('The import was undone.', { exact: false }).first().isVisible());
  await openLibrary(page);
  await page.reload();
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
  await f.see('after a reload no live item or highlight from the import remains', [0, 0, 0], async () => [await items(), await marks(), await libraryTitle(page, book).count()]);
});
