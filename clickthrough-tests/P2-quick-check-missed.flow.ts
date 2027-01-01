import { flow, rows } from './helpers/harness.ts';
import { go, T0, at, addDoc, advice, practiceAt, dueToday, aiOff } from './helpers/batch-D.ts';
await flow('P2 what Quick check missed comes back tomorrow', async (f) => {
  const { page } = await f.reader({ timezoneId: 'UTC' });
  await page.clock.install({ time: at(T0) });
  await aiOff(f, page);
  const id = await addDoc(page, 'p2', advice('Quick check item P2'));
  for (let i = 0; i < 6; i++) { await page.mouse.move(600, 400); await page.mouse.wheel(0, 450); await page.waitForTimeout(150); }
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Quick check' }).click();
  const check = page.getByRole('dialog', { name: 'Quick check' });
  await f.see('What do you remember? with Show me the main points', [true, true], async () => [await check.getByRole('heading', { name: 'What do you remember?' }).isVisible(), await check.getByRole('button', { name: 'Show me the main points' }).isVisible()]);
  await check.getByRole('textbox').first().fill('Check the gauge and keep a log.');
  await check.getByRole('button', { name: 'Show me the main points' }).click();
  const missed = check.getByRole('button', { name: /^Missed it/ }), had = check.getByRole('button', { name: /^Had it/ });
  await missed.waitFor();
  const points: string[] = [];
  const point = () => check.locator('.ck-point').innerText();
  points.push(await point());
  await page.waitForTimeout(450); await missed.click();
  const done = check.getByText(/^(You remembered|Not yet)/);
  for (let i = 0; i < 12; i++) {
    await done.or(had).first().waitFor();
    if (await done.isVisible()) break;
    const now = await point();
    if (points.includes(now)) { await page.waitForTimeout(200); continue; }
    points.push(now);
    await page.waitForTimeout(450); await had.click();
  }
  f.note('points asked', points);
  await f.see('a result: You remembered N of M', true, async () => new RegExp('You remembered ' + (points.length - 1) + ' of ' + points.length + '\\.|Not yet').test(await check.innerText()));
  await f.see('the missed one will come back tomorrow', true, () => check.getByText('The missed one will come back tomorrow.').isVisible());
  f.note('result window', await check.innerText());
  await practiceAt(page, '2027-03-02T05:00:00Z');
  await f.see('one flashcard is due the next day', ['1 flashcard today'], () => dueToday(page));
  const cards = (await rows(page, 'cards')).filter((c: any) => !c.deleted);
  f.note('cards', cards);
  await f.see('exactly one card for this item, due the next reading day', [1, id, '2027-03-02T04:00:00.000Z'], async () => [cards.length, cards[0]?.docId, new Date(cards[0]?.due).toISOString()]);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  f.note('the card as asked', await page.locator('.pc').innerText());
  await f.see('no AI request', 0, async () => (await f.aiRequests()).length);
});
