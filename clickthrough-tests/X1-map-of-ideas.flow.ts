import { flow, rows } from './helpers/harness.ts';
import { go, addItem, highlight } from './helpers/batch-F.ts';
await flow('X1 the map of ideas lists a shared tag and leads back to the items', async (f) => {
  const tag = 'quorvane', one = 'Tide tables', two = 'Salt marsh walk';
  const { page } = await f.reader();
  const ids: string[] = [];
  ids.push(await addItem(page, one, `We talked of ${tag} at length by the water.`));
  await highlight(page, `talked of ${tag}`);
  await f.see('setup: one highlight', 1, async () => (await rows(page, 'highlights')).filter((h: any) => !h.deleted).length);
  ids.push(await addItem(page, two, 'The path ran along the dyke for an hour.'));
  for (const id of ids) {
    await go(page, `#/item/${id}?tab=edit`);
    await page.locator('#e-tags').fill(tag);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await f.see('setup: the tag is saved', [tag], async () => (await rows(page, 'docs')).find((d: any) => d.id === id).tags);
  }
  const content = async () => JSON.stringify([(await rows(page, 'docs')).map((d: any) => [d.id, d.title, d.tags, d.deleted]).sort(), await rows(page, 'highlights'), await rows(page, 'notes')]);
  const before = await content();
  await go(page, '#/map');
  await f.see("the map is 'Your ideas'", true, () => page.getByRole('heading', { name: 'Your ideas', level: 1 }).isVisible());
  const entry = page.getByRole('main').getByRole('listitem').getByRole('link', { name: new RegExp(tag, 'i') });
  await f.see("it lists the tag with '2 items'", [1, true], async () => [await entry.count(), (await entry.innerText()).includes('2 items')]);
  await entry.click();
  await f.see('the idea page has the name and counts', [true, true], async () => [await page.getByRole('heading', { level: 1, name: new RegExp(tag, 'i') }).isVisible(), /2 items/.test(await page.getByRole('main').innerText())]);
  const show = page.getByRole('group', { name: 'Show as' });
  await f.see("'Show as' offers List and Picture", [1, 1], async () => [await show.getByRole('button', { name: 'List' }).count(), await show.getByRole('button', { name: 'Picture' }).count()]);
  await show.getByRole('button', { name: 'List' }).click();
  const where = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Where it comes up' }) });
  await f.see("'Where it comes up' lists both as links", [1, 1], async () => [await where.getByRole('link', { name: new RegExp(one) }).count(), await where.getByRole('link', { name: new RegExp(two) }).count()]);
  const text = await page.getByRole('main').innerText();
  f.note('idea page', text);
  await f.see('the highlight that names the idea is listed', true, async () => (await page.locator('section').filter({ has: page.getByRole('heading', { name: 'Your highlights and notes on them' }) }).innerText()).includes(`talked of ${tag}`));
  await where.getByRole('link', { name: new RegExp(one) }).click();
  await f.see('the link opens that item (at the passage, or its page)', true, async () => new RegExp(`^#/(read|item)/${ids[0]}`).test(new URL(page.url()).hash));
  await f.see('and shows it', true, async () => (await page.getByRole('main').innerText().catch(() => page.locator('body').innerText())).includes(one));
  await f.see('nothing changed', true, async () => (await content()) === before);
  await f.see('no AI request was made', 0, async () => (await f.aiRequests()).length);
});
