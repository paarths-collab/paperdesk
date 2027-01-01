import { flow } from './helpers/harness.ts';
import { hosted, wait, LAUNCH } from './helpers/batch-A-hosted.ts';
import { openSync, syncLine } from './helpers/batch-A-more.ts';
import { meaning, savedWords } from './helpers/app.ts';

await flow('M37 Keep away from AI switched on elsewhere reaches an open reader', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { page: b } = await h.profile('B');
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    const item = await h.addItem(a, 'M37');
    await f.see('start: the item is on B', true, async () => !!(await h.docRow(b, item.id)), 45_000);
    await h.openReader(b, item.id);
    await h.synced(b);
    await b.evaluate(() => { (window as any).ctSamePage = true; });

    await a.goto(`${h.origin}/#/item/${encodeURIComponent(item.id)}?tab=edit`);
    const away = a.locator('#e-away');
    await away.waitFor();
    await away.click();
    const before = await h.lastSync(a);
    await a.getByRole('button', { name: 'Save changes' }).click();
    await f.see('A saved Keep away from AI', true, async () => (await h.docRow(a, item.id))?.noAi === true);
    await h.synced(a);
    await openSync(h, a);
    await f.see('A shows a new Last synced time', true, async () => (await h.lastSync(a)) > before && ((await syncLine(a).textContent()) ?? '').startsWith('Last synced'));
    await h.synced(b);
    await f.see('B was not reloaded', true, () => b.evaluate(() => !!(window as any).ctSamePage));
    f.note('B’s row says kept away', (await h.docRow(b, item.id))?.noAi);

    const card = await meaning(b, 'laconic');
    await f.see('the card says You keep this item away from AI.', true, async () => ((await card.textContent()) ?? '').includes('You keep this item away from AI'));
    await wait(3000);
    f.note('what the card says', await card.textContent());
    await f.check('no meaning is shown', false, async () => ((await card.textContent()) ?? '').includes('STAND-IN MEANING'), 500);
    await f.check('the AI service got no request', 0, async () => (await f.aiRequests()).length, 500);
    await h.synced(b);
    await f.check('no saved word on either device', [0, 0], async () => [(await savedWords(a)).length, (await savedWords(b)).length], 500);
    await f.check('no saved word on the server', 0, async () => Number((await h.sql`SELECT count(*) AS n FROM reader_items WHERE collection = 'highlights'`)[0].n), 500);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
