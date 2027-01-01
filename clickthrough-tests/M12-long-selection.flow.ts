import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M12 a selection over 400 characters sends nothing', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m12${Date.now()}`);
  const length = await selectParagraph(page, 'Filler paragraph A 2 ');
  f.note('selected characters', length);
  await f.see('the selection is over 400 characters', true, async () => length > 400);
  const button = page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Meaning' });
  await button.click();
  const card = page.getByRole('dialog', { name: 'Meaning' });
  await f.see('the card says it is a long selection', true, async () => /long selection/i.test(await card.innerText()));
  await f.see('no meaning', false, async () => (await card.innerText()).includes(MEANING));
  await f.see('no saved word', 0, async () => (await savedWords(page)).length);
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
