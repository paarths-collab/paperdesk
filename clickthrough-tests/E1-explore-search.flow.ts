import { flow, rows, select } from './helpers/harness.ts';
import { go, addItem, highlight, newNote } from './helpers/batch-F.ts';
await flow('E1 Search everything finds items, text inside them, highlights, notes, cards and actions', async (f) => {
  const title = 'Zyqlor atlas', other = 'Brimvek ledger';
  const body = 'grumblefax', marked = 'snorflewick', hlNote = 'quibberant', note = 'plonkadive', action = 'vandrasket';
  const { page } = await f.reader();
  await addItem(page, title, `The ${body} is kept in the cellar.\n\nA ${marked} was seen near the bridge.`);
  await select(page, marked);
  await page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Note' }).click();
  await page.getByRole('dialog', { name: 'Note' }).getByRole('textbox').fill(`about ${hlNote}`);
  await page.getByRole('button', { name: 'Save note' }).click();
  await f.see('setup: one highlight with a note', [`about ${hlNote}`], async () => (await rows(page, 'highlights')).filter((h: any) => !h.deleted).map((h: any) => h.note));
  await addItem(page, other, 'Nothing here matches any of the searches.');
  await newNote(page, `A standalone ${note} thought`);
  await go(page, '#/actions');
  await page.getByRole('button', { name: 'Add an action' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New action' });
  await dialog.getByRole('textbox', { name: 'What will you do?' }).fill(`Try the ${action}`);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await f.see('setup: one action is stored', 1, async () => (await rows(page, 'tasks')).filter((t: any) => !t.deleted).length);
  const content = async () => JSON.stringify([
    (await rows(page, 'docs')).map((d: any) => [d.id, d.title, d.deleted, d.updatedAt]),
    await rows(page, 'highlights'), await rows(page, 'notes'), await rows(page, 'tasks'), await rows(page, 'cards')]);
  await go(page, '#/explore');
  const before = await content();
  const field = page.getByRole('searchbox', { name: 'Search everything' });
  const region = (name: string) => page.getByRole('region', { name, exact: true });
  const count = (words: string) => page.locator('.xp-state').getByText(words, { exact: true }).isVisible();

  await field.fill(title);
  await f.see('title: the item is under Items', true, async () => (await region('Items').innerText()).includes(title));
  await f.see('title: the second item is not', false, async () => (await region('Items').innerText()).includes(other));
  f.note('state for title', await page.locator('.xp-state').innerText());
  await field.fill(body);
  await f.see('body word: under Inside your items', true, async () => (await region('Inside your items').innerText()).includes(title));
  await f.see('body word: a result count', true, () => count('1 result'));
  await field.fill(hlNote);
  await f.see('highlight marker: under Your highlights', true, async () => (await region('Your highlights').innerText()).includes(hlNote));
  await f.see('highlight marker: a result count', true, () => count('1 result'));
  await field.fill(note);
  await f.see('note marker: under Your notes', true, async () => (await region('Your notes').innerText()).includes(note));
  await f.see('note marker: a result count', true, () => count('1 result'));
  await field.fill(action);
  await f.see('action marker: under Flashcards and actions', true, async () => (await region('Flashcards and actions').innerText()).includes(action));
  await f.see('action marker: a result count', true, () => count('1 result'));

  // Enter keeps the search among the recent ones (Explore.tsx).
  await field.press('Enter');
  await page.getByRole('button', { name: 'Clear the search' }).click();
  await f.see("'Clear the search': the field is empty", '', () => field.inputValue());
  await f.see('and the browse view is back (no result kinds, no results)', [0, 0], async () => [await page.getByRole('navigation', { name: 'Kind of result' }).count(), await page.locator('.xp-results').count()]);
  await field.fill('ooblemark');
  await f.see('a nowhere word says so', true, () => page.getByRole('heading', { name: 'Nothing found for “ooblemark”' }).isVisible());
  await f.see('nothing in the library changed', true, async () => (await content()) === before);
  const recent = await page.evaluate(() => localStorage.getItem('reader:explore-recent'));
  f.note('recent searches (localStorage)', recent);
  await f.see('recent searches are kept on this device only (localStorage, no library row)', [true, false], async () => [!!recent, JSON.stringify(await rows(page, 'settings')).includes(action)]);
});
