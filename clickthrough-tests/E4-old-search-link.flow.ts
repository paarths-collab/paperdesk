import { flow } from './helpers/harness.ts';
import { go, addItem } from './helpers/batch-F.ts';
await flow('E4 an old search address opens Explore with the words', async (f) => {
  const word = 'mirelquist', title = `The ${word} report`;
  const { page } = await f.reader();
  await addItem(page, title, 'A short body about nothing much.');
  await go(page, `#/?search=1&q=${word}`);
  await f.see('Explore opens', true, () => page.getByRole('heading', { name: 'Explore', level: 1 }).isVisible());
  await f.see("the word is in 'Search everything'", word, () => page.getByRole('searchbox', { name: 'Search everything' }).inputValue());
  await f.see('the item is found', true, async () => (await page.getByRole('region', { name: 'Items', exact: true }).innerText()).includes(title));
  await f.see('the address is now #/explore?q=<word>', `#/explore?q=${word}`, () => Promise.resolve(new URL(page.url()).hash));
});
