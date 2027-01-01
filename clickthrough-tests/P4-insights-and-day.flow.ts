import { flow, rows } from './helpers/harness.ts';
import { go, T0, at, addDoc, advice, editor, saved } from './helpers/batch-D.ts';
import { select } from './helpers/harness.ts';
await flow('P4 Insights for 7, 30 days and all time, and one day', async (f) => {
  const { page } = await f.reader({ timezoneId: 'UTC' });
  await page.clock.install({ time: at(T0) });
  const id = await addDoc(page, 'p4', advice('Insight item P4'));
  // Read for a bit over two minutes of the app's clock, moving down now and then so the reader counts as there.
  for (let i = 0; i < 16; i++) { await page.mouse.move(600, 400 + (i % 5)); await page.mouse.wheel(0, 110); await page.clock.runFor(10_000); }
  await select(page, 'Try to check the harbour gauge at noon each day.');
  await page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Highlight', exact: true }).click();
  await page.clock.runFor(2000);
  await go(page, '#/notes?new=1');
  await page.waitForURL(/#\/notes\/./);
  await editor(page).click();
  await page.keyboard.type('Insight note P4');
  await saved(f, page);
  await go(page, '#/insights');
  const week = page.getByRole('region', { name: 'This week' });
  await f.see('This week names the minutes read', true, async () => /You read [\s\S]*\d+ min[\s\S]* on 1 day/.test(await week.innerText()));
  f.note('this week', await week.innerText());
  const roi = page.getByRole('region', { name: 'Return on reading time' });
  await f.see('Return on reading time lists the item', true, () => roi.getByRole('listitem').filter({ hasText: 'Insight item P4' }).first().isVisible());
  for (const name of ['Compare 7 days', 'Compare 30 days', 'Show all time']) {
    const b = roi.getByRole('button', { name });
    await b.click();
    await f.see(name + ' is pressed and today\'s reading is still listed', ['true', 1, true], async () => [await b.getAttribute('aria-pressed'), await roi.locator('.roi-items li').filter({ hasText: 'Insight item P4' }).count(), /\d+ min/.test(await roi.locator('.roi-items').innerText())]);
    f.note(name, await roi.innerText());
  }
  await page.getByRole('link', { name: 'Today', exact: true }).last().click();
  const part = (n: string) => page.getByRole('region', { name: n, exact: true });
  await f.see('the day page lists the item, the highlight and the note', [true, true, true], async () => [(await part('Read').innerText()).includes('Insight item P4'), (await part('Marked').innerText()).includes('harbour gauge'), (await part('Notes').innerText()).includes('Insight note P4')]);
  const box = page.getByRole('textbox', { name: 'Anything to remember about today?' });
  await box.fill('Remember the swell P4');
  await page.clock.runFor(2000);
  await f.see('Saved to your notes', true, () => page.getByText('Saved to your notes.').isVisible());
  await page.reload();
  await f.see('the words are still there', 'Remember the swell P4', () => box.inputValue());
  await page.getByRole('link', { name: 'Open in Notes' }).click();
  await f.see('Open in Notes opens a note with them', true, async () => (await editor(page).innerText()).includes('Remember the swell P4'));
  await page.goBack();
  await page.getByRole('link', { name: 'Day before' }).click();
  await f.see('Nothing that day', true, () => page.getByText('Nothing that day.').isVisible());
  const sessions = (await rows(page, 'sessions')).filter((s: any) => !s.deleted);
  f.note('sessions', sessions);
  await f.see('one session with reading time', [1, true], async () => { const r = sessions.filter((s: any) => s.kind === 'read' && s.docId === id); return [r.length, r[0]?.ms >= 60_000]; });
  const day = (await rows(page, 'notes')).filter((n: any) => n.id === 'day:2027-03-01');
  f.note('day note', day.map((n: any) => [n.id, n.title, n.text]));
  await f.see('one day note titled with the date', [1, true], async () => [day.length, /2027/.test(day[0]?.title) || /March/.test(day[0]?.title)]);
});
