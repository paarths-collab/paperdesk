import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
await flow('M23 My Words with no words', async (f) => {
  const { page } = await f.reader();
  await page.goto(`${BASE}/#/notes?view=words`);
  await f.see('No words yet.', true, () => page.getByText('No words yet.').isVisible());
  await f.see('the way to add one', true, () => page.getByText('Select a word while you read and tap Meaning.').isVisible());
  await f.see('nothing is stored', [0, 0, 0], async () => [(await rows(page, 'docs')).length, (await rows(page, 'highlights')).length, (await rows(page, 'cards')).length]);
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
