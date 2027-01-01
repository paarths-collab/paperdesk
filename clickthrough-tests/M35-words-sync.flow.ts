import { flow, rows, everything } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';
import { meaning, savedWords, SENTENCE } from './helpers/app.ts';

const FIRST = 'STAND-IN MEANING ONE: brief in speech, written for the first word.';
const SECOND = 'STAND-IN MEANING TWO: cheerful and lively, written for the second word.';

await flow('M35 saved words and meanings reach the other device, and deleting for good removes them', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { page: b } = await h.profile('B');
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    const item = await h.addItem(a, 'M35');
    await f.see('start: the item is on B too', true, async () => !!(await h.docRow(b, item.id)), 45_000);
    await fetch(`${process.env.CT_AI_URL}/__answers`, { method: 'POST', body: JSON.stringify([FIRST, SECOND]) });
    await h.openReader(a, item.id);
    let card = await meaning(a, 'laconic');
    await f.see('A: the first meaning is shown', true, async () => (await card.textContent()).includes(FIRST));
    await a.keyboard.press('Escape');
    await card.waitFor({ state: 'hidden' });
    card = await meaning(a, 'ebullient');
    await f.see('A: the second meaning is shown', true, async () => (await card.textContent()).includes(SECOND));
    await a.keyboard.press('Escape');
    await f.see('A saved two words', 2, async () => (await savedWords(a)).length);

    await b.goto(`${h.origin}/#/notes?view=words`);
    const list = b.locator('.word-row');
    await f.see('B My Words lists both words with their meanings', [2, true, true], async () => {
      const text = (await list.allTextContents()).join(' | ');
      return [await list.count(), text.includes('laconic') && text.includes(FIRST), text.includes('ebullient') && text.includes(SECOND)];
    }, 45_000);
    await f.see('B did not ask the AI: the stand-in has only A\'s two requests', 2, async () => (await f.aiRequests()).length);

    await a.goto(`${h.origin}/#/notes?view=words`);
    await a.getByRole('button', { name: 'Remove laconic', exact: true }).click();
    await f.see('A My Words no longer lists the first word', 1, () => a.locator('.word-row').count());
    await f.see('the first word leaves B\'s My Words', [1, false], async () => [await list.count(), (await list.allTextContents()).join(' ').includes('laconic')], 45_000);
    await b.goto(`${h.origin}/#/recovery`);
    const inTrash = (page: any) => page.locator('.recovery-list li').filter({ hasText: 'Saved word' }).filter({ hasText: 'laconic' });
    await f.see('B Recovery lists it as Saved word', 1, () => inTrash(b).count(), 30_000);

    await a.goto(`${h.origin}/#/recovery`);
    await inTrash(a).getByRole('button', { name: /^Delete for good:/ }).click();
    await a.getByRole('dialog').getByRole('button', { name: 'Delete for good', exact: true }).click();
    await f.see('it leaves Trash on A', 0, () => inTrash(a).count());
    await h.synced(a);
    await f.see('it leaves Trash on B', 0, () => inTrash(b).count(), 45_000);
    await h.synced(b);

    // The item's own text holds the sentence; it is looked for in every other table.
    const holds = async (page: any) => {
      const found: string[] = [];
      if ((await everything(page)).includes(FIRST)) found.push('meaning (any table)');
      const names = await page.evaluate(async () => {
        const db: IDBDatabase = await new Promise((done) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => done(r.result); });
        const n = Array.from(db.objectStoreNames); db.close(); return n;
      });
      for (const name of names) if (!['docs', 'contents', 'files'].includes(name)) if (JSON.stringify(await rows(page, name)).includes(SENTENCE)) found.push(`sentence (${name})`);
      return found;
    };
    await f.check('A\'s database holds neither the deleted meaning nor its sentence', [], () => holds(a), 20_000);
    await f.check('B\'s database holds neither the deleted meaning nor its sentence', [], () => holds(b), 20_000);
    await f.check('control: both databases still hold the second meaning', [true, true], async () => [(await everything(a)).includes(SECOND), (await everything(b)).includes(SECOND)]);

    const { page: c } = await h.profile('C');
    await h.signIn(c, { sync: true });
    await f.see('a fresh profile has only the second word', ['ebullient'], async () => (await savedWords(c)).map((w: any) => (JSON.stringify(w).includes(SECOND) ? 'ebullient' : 'laconic')), 45_000);
    await c.goto(`${h.origin}/#/notes?view=words`);
    await f.see('fresh profile: My Words lists only the second word', [1, true], async () => [await c.locator('.word-row').count(), (await c.locator('.word-row').allTextContents()).join(' ').includes(SECOND)]);
    await f.check('fresh profile holds neither the deleted meaning nor its sentence', [], () => holds(c));
    await f.see('the AI stand-in got two requests in all', 2, async () => (await f.aiRequests()).length);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
