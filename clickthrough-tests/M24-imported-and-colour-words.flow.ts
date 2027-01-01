import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
/** A made-up Kobo database with no highlights and one saved word. */
function kobo(book: string, word: string) {
  const dir = mkdtempSync(join(process.env.ATTEMPT!, 'kobo-')), file = join(dir, 'KoboReader.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE content (ContentID TEXT, ContentType TEXT, BookID TEXT, Title TEXT, Attribution TEXT, BookTitle TEXT, Language TEXT, VolumeIndex INTEGER, ___FileOffset INTEGER, ___FileSize INTEGER);
    CREATE TABLE Bookmark (BookmarkID TEXT, VolumeID TEXT, ContentID TEXT, Text TEXT, Annotation TEXT, Type TEXT, Color INTEGER, DateCreated TEXT, ChapterProgress REAL, Hidden TEXT, StartContainerPath TEXT, StartOffset INTEGER, EndContainerPath TEXT, EndOffset INTEGER);
    CREATE TABLE WordList (Text TEXT, VolumeId TEXT, DictSuffix TEXT, DateCreated TEXT);`);
  db.prepare('INSERT INTO WordList VALUES (?, ?, ?, ?)').run(word, `file:///mnt/onboard/${book}.epub`, '-en', '2026-01-02T10:00:00Z');
  db.close();
  return file;
}
await flow('M24 coloured and imported words appear in My Words', async (f) => {
  const { page } = await f.reader();
  const { title } = await addSample(page, `m24${Date.now()}`);
  await select(page, 'quixotic');
  const bar = page.getByRole('toolbar', { name: 'Selection actions' });
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  await bar.getByRole('button', { name: /^Highlight New vocabulary \(orange\)/i }).click();
  await f.see('toast Added to your words', true, () => page.getByText('Added to your words').isVisible());
  await page.goto(`${BASE}/#/bring`);
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose files', exact: true }).click();
  await (await picking).setFiles(kobo('Madeupbook', 'perspicacious'));
  const keep = page.getByRole('checkbox', { name: /saved word/ });
  await f.see('the saved words are ticked', true, () => keep.isChecked());
  await page.getByRole('button', { name: 'Save 1 word' }).click();
  await page.getByRole('heading', { name: 'Done' }).waitFor();
  const report = await page.getByRole('main').innerText();
  f.note('import report', report);
  await f.see('the import reports the word saved', true, async () => /1 (new |saved )?word/i.test(await page.getByRole('main').innerText()));
  await page.goto(`${BASE}/#/notes?view=words`);
  const mine = page.getByRole('listitem').filter({ hasText: 'quixotic' }), theirs = page.getByRole('listitem').filter({ hasText: 'perspicacious' });
  await f.see('the coloured word links to the item by title', [1, true], async () => [await mine.getByRole('link').count(), (await mine.getByRole('link').innerText()).includes(title)]);
  await f.see('the imported word says where it is from, with no link and no Book removed', [true, 0, 0], async () => [await theirs.getByText('From “Madeupbook”.').isVisible(), await theirs.getByRole('link').count(), await theirs.getByText('Book removed').count()]);
  await page.reload();
  await f.see('both still listed after a reload', 2, () => page.locator('.word-row').count());
  await f.see('two word cards, the imported one with an empty docId', [['perspicacious', 'word', true], ['quixotic', 'word', false]], async () => (await rows(page, 'cards')).filter((c: any) => !c.deleted).map((c: any) => [c.front, c.kind, c.docId === '']).sort());
});
