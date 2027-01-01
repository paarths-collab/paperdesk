import { flow, rows, select, everything } from './helpers/harness.ts';
import { addItem, openItem, paras, para, toolbar, onWords, painted, tapWords, said, says, highlights, live, itemContent, topOf, onScreen, wheelTo } from './helpers/batch-C.ts';
const BASE = process.env.CT_BASE_URL!;
await flow('R5 a short session with a place to stop and the daily goal', async (f) => {
  const { page } = await f.reader();
  await page.clock.install();
  const m = `r5${Date.now()}`;
  await page.goto(`${BASE}/#/settings?section=learning`);
  const goal = page.getByRole('combobox', { name: 'Daily reading goal' });
  await goal.selectOption('5');
  await f.see('goal set', '5', () => goal.inputValue());
  await page.waitForTimeout(800);
  const id = await addItem(page, m, `# Session ${m}\n\n${paras('S', 60)}`, 'Paragraph S 60');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Short session' }).click();
  await page.getByRole('dialog', { name: 'How long have you got?' }).getByRole('button', { name: '2 minutes' }).click();
  const bar = page.getByRole('group', { name: 'Short session' });
  await f.see("a 'Short session' bar shows the time left", true, async () => /min/i.test(await bar.innerText()));
  f.note('bar', await bar.innerText());
  const stop = page.getByRole('button', { name: 'Stop here' }), more = page.getByRole('button', { name: 'A bit more' });
  await page.mouse.move(400, 500);
  let seconds = 0;
  for (; seconds < 260 && !(await stop.isVisible()); seconds += 10) {
    await page.clock.runFor(10_000);
    await page.mouse.wheel(0, 160);
    await page.waitForTimeout(150);
  }
  f.note('clock seconds advanced until the offer', seconds);
  await f.see("an offer with 'Stop here' and 'A bit more'", [true, true], async () => [await stop.isVisible(), await more.isVisible()]);
  await f.see('the offer came a little over 2 minutes in', true, async () => seconds >= 110 && seconds <= 260);
  f.note('offer text', await page.locator('.rx-offer, [role=status]').allInnerTexts());
  await stop.click();
  const card = page.getByRole('dialog', { name: 'That’s it for now' });
  await card.waitFor();
  const words = await card.innerText();
  f.note('end card', words);
  await f.see('minutes read, next start and the 5 minute goal', [true, true, true], async () => [/\b[23] minutes\b/.test(words), words.includes('Next time you start at'), /of your 5 minutes today/.test(words)]);
  const named = (await card.locator('.sn-next span').innerText()).replace(/^[“"]|[”"]$/g, '').replace(/…$/, '');
  f.note('named place', named);
  await f.check('the named place starts a sentence, so the stop was at a sentence end', true, () => page.evaluate((named: string) => { const t = document.querySelector('article')!.textContent!; return /(^|[.!?…]["”’]?\s*)$/.test(t.slice(0, t.indexOf(named))); }, named));
  await card.getByRole('button', { name: 'Done' }).click();
  await page.clock.runFor(3000);
  await page.waitForTimeout(800);
  await page.reload();
  await page.locator('article', { hasText: 'Paragraph S 60' }).waitFor();
  await page.clock.runFor(3000);
  const where = () => page.evaluate((named: string) => {
    const root = document.querySelector('article')!, at = root.textContent!.indexOf(named);
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let seen = 0;
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      if (at >= seen && at < seen + n.length) { const r = document.createRange(); r.setStart(n, at - seen); r.setEnd(n, at - seen + 1); return Math.round(r.getBoundingClientRect().top); }
      seen += n.length;
    }
    return null;
  }, named);
  await f.see('the item opens at the named sentence', true, async () => { const y = await where(); return y !== null && y > 0 && y < 300; });
  f.note('named sentence top', await where());
  const sessions = await live(page, 'sessions');
  f.note('sessions', sessions);
  await f.see('one reading session of about 2 minutes', [1, true], async () => { const s = sessions.filter((x: any) => x.docId === id); const ms = s[0]?.ms ?? s[0]?.activeMs ?? (s[0]?.end - s[0]?.start); return [s.length, ms >= 100_000 && ms <= 270_000]; });
  const pos = (await rows(page, 'positions')).find((p: any) => p.docId === id);
  f.note('position', pos);
  await f.see('position stored at the named place', true, () => page.evaluate(([o, named]: any) => Math.abs(document.querySelector('article')!.textContent!.indexOf(named) - o) <= 5, [pos?.offset ?? -999, named]));
  await page.goto(`${BASE}/#/settings?section=learning`);
  await f.see('goal 5 minutes is stored', '5', () => goal.inputValue());
});
