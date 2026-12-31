import { flow, rows, select, selectParagraph, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, keepAway, usage, setQuickLimit, MEANING, SENTENCE } from './helpers/app.ts';
await flow('M11 at the daily Quick limit Meaning stops and saves nothing', async (f) => {
  const { page } = await f.reader();
  const { id } = await addSample(page, `m11${Date.now()}`);
  f.allow((p) => p === 'POST /api/ai 429' || p === 'console error: Failed to load resource: the server responded with a status of 429 (Too Many Requests)', 'the daily limit refuses the second request, as this journey expects');
  const before = await usage();
  f.note('quick before', before.quick);
  try {
    await setQuickLimit(page, before.quick.used + 1);
    await f.see('the server holds the new limit', before.quick.used + 1, async () => (await usage()).quick.limit);
    await openReader(page, id);
    const first = await meaning(page, 'laconic');
    await f.see('the first new word gets its meaning', true, () => first.getByText(MEANING).isVisible());
    await page.keyboard.press('Escape');
    const second = await meaning(page, 'ebullient');
    await f.see('the second new word hits the daily limit', true, async () => /limit|used today.s \d+ Quick AI answers/i.test(await second.innerText()));
    f.note('second card text', await second.innerText());
    await f.see('no Saved to My Words on the second', false, async () => (await second.innerText()).includes('Saved to My Words'));
    await f.see('one saved word only', ['laconic'], async () => (await savedWords(page)).map((h: any) => h.text));
    await f.see('exactly one request reached the AI service', 1, async () => (await f.aiRequests()).length);
  } finally {
    await setQuickLimit(page, before.quick.limit);
    f.note('limit restored', (await usage()).quick.limit === before.quick.limit);
  }
});
