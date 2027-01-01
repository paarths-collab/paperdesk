import { flow, rows, BASE } from './helpers/harness.ts';
import { addMd, live, onSelection, openLibrary, libraryTitle, png } from './helpers/batch-B.ts';

await flow('L3', async (f) => {
  const m = `l3${Date.now()}`, title = `Detail study ${m}`, next = `Renamed study ${m}`;
  const noteText = `MARGIN${m} a note on the highlight`, padText = `PADLINE${m} a line in the notepad`;
  const folder = `Study shelf ${m}`;
  const { page } = await f.reader();
  const id = await addMd(page, title, `This made-up piece ${m} mentions a copper kettle on the windowsill and little else of note.`);
  await onSelection(page, 'copper kettle', 'Note');
  const pop = page.getByRole('dialog', { name: 'Note' });
  await pop.locator('textarea').fill(noteText);
  await pop.getByRole('button', { name: 'Save note' }).click();
  const tab = page.getByRole('tab', { name: /^Notepad/ }), show = page.getByRole('button', { name: 'Side panel', exact: true });
  await tab.or(show).first().waitFor();
  if (!(await tab.isVisible())) await show.click();
  await tab.click();
  const pad = page.locator('#rp-panel-notepad [contenteditable="true"]').first();
  await pad.click();
  await page.keyboard.type(padText);
  await f.see('the notepad line is stored', true, async () => JSON.stringify(await rows(page, 'notes')).includes(padText));
  await openLibrary(page);
  await page.getByRole('button', { name: 'Show folders' }).click();
  await page.getByRole('group', { name: 'Folders' }).first().getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill(folder);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  const marksBefore = live(await rows(page, 'highlights')).map((h: any) => [h.text ?? h.quote, h.note]);

  await openLibrary(page);
  await page.getByRole('link', { name: `Details of “${title}”` }).click();
  const main = page.locator('main');
  const fact = (label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');
  await f.see('the page shows Words', true, async () => Number((await fact('Words').innerText()).replace(/\D/g, '')) > 0);
  await f.see('Highlights 1', '1', () => fact('Highlights').innerText());
  const marks = page.getByRole('region', { name: 'Highlights and notes' });
  await f.see('the highlight with its note is under Highlights and notes', [true, true], async () => { const t = await marks.innerText(); return [t.includes('copper kettle'), t.includes(noteText)]; });
  const box = page.locator('.d-box').filter({ has: page.getByRole('heading', { name: 'Notepad' }) });
  await f.see('the Notepad box shows the line', true, async () => (await box.innerText()).includes(padText));

  await page.getByRole('link', { name: 'Edit details' }).click().catch(async () => page.goto(`${BASE}/#/item/${encodeURIComponent(id)}?tab=edit`));
  await page.locator('#e-title').waitFor();
  await page.locator('#e-title').fill(next);
  await page.locator('#e-author').fill('Avery Madeup');
  await page.getByLabel('Cover picture').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png(200, 300) });
  await page.locator('#e-cover', { hasText: 'Replace' }).waitFor();
  const old = await page.locator('#e-genre').inputValue();
  const genre = (await page.locator('#e-genre option').allTextContents()).find((g: string) => g !== old)!;
  await page.locator('#e-genre').selectOption(genre);
  await page.locator('#e-folder').selectOption({ label: folder });
  await page.locator('#e-tags').fill('kettle, windowsill');
  await page.locator('#e-summary').fill(`SUMMARY${m} a made-up summary.`);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await f.see('Saved shows', true, () => page.getByText('Saved', { exact: true }).first().isVisible());
  const shown = async () => [
    await page.locator('h1.feature-title').innerText(),
    await page.locator('.d-by').innerText(),
    await page.locator('.d-cover img').evaluate((i: any) => i.src.startsWith('data:image/') && i.complete && i.naturalWidth > 0).catch(() => false),
    await page.locator('.d-pills .genre').innerText(),
    await fact('Folder').innerText(),
    await page.locator('.d-tags p').innerText().then((t: string) => [t.includes('#kettle'), t.includes('#windowsill')]),
    await page.locator('.d-summary p').first().innerText(),
  ];
  const wanted = [next, 'by Avery Madeup', true, genre, folder, [true, true], `SUMMARY${m} a made-up summary.`];
  await f.see('the Overview shows every new value', wanted, shown);

  await page.goto(`${BASE}/#/item/${encodeURIComponent(id)}?tab=edit`);
  await page.locator('#e-title').fill('A title that is not saved');
  let asked = '';
  page.once('dialog', (d: any) => { asked = d.message(); d.accept(); });
  await page.getByRole('link', { name: 'Cancel' }).click();
  await f.see('it asks before leaving', 'Leave without saving what you wrote?', async () => asked);
  await f.see('the saved title stays', next, () => page.locator('h1.feature-title').innerText());
  await page.reload();
  await f.see('all seven changes are there after a reload', wanted, shown);
  await f.see('highlight count, note and notepad are unchanged', ['1', true, true], async () => [await fact('Highlights').innerText(), (await marks.innerText()).includes(noteText), (await box.innerText()).includes(padText)]);
  await f.see('stored highlight unchanged', marksBefore, async () => live(await rows(page, 'highlights')).map((h: any) => [h.text ?? h.quote, h.note]));
  await openLibrary(page);
  await f.see('the Library shows the new title', [1, 0], async () => [await libraryTitle(page, next).count(), await libraryTitle(page, title).count()]);
  f.note('main', await main.innerText());
});
