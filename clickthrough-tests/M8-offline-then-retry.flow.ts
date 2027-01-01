import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M8 offline Meaning sends nothing, Try again works once back online', async (f) => {
  const { context, page } = await f.reader();
  const { id } = await addSample(page, `m8${Date.now()}`);
  f.allow((p) => /ERR_INTERNET_DISCONNECTED/.test(p), 'the browser was offline on purpose');
  await context.setOffline(true);
  const card = await meaning(page, 'laconic');
  await f.see('the card says there is no connection', true, () => card.getByText('You’re offline. AI works again when you’re connected.').isVisible());
  await f.see('the card offers Try again', true, () => card.getByRole('button', { name: 'Try again' }).isVisible());
  await f.see('no request while offline', 0, async () => (await f.aiRequests()).length);
  await context.setOffline(false);
  await card.getByRole('button', { name: 'Try again' }).click();
  await f.see('the meaning appears after reconnecting', true, () => card.getByText(MEANING).isVisible());
  await f.see('Saved to My Words', true, () => card.getByText('Saved to My Words').isVisible());
  await f.see('one saved word', 1, async () => (await savedWords(page)).length);
  await f.see('exactly one request, after reconnecting', 1, async () => (await f.aiRequests()).length);
});
