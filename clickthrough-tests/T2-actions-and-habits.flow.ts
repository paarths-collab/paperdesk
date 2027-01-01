import { flow, rows } from './helpers/harness.ts';
import { go, liveRows } from './helpers/batch-D.ts';
await flow('T2 creates, edits and completes actions and habits', async (f) => {
  const { page } = await f.reader({ timezoneId: 'UTC' });
  await page.clock.install({ time: new Date('2027-03-03T10:00:00Z') });
  await go(page, '#/actions');
  await f.see('Nothing to do yet', true, () => page.getByText('Nothing to do yet').isVisible());
  const add = async (text: string, often: string, day?: string) => {
    await page.getByRole('button', { name: 'Add an action' }).first().click();
    const d = page.getByRole('dialog', { name: 'New action' });
    await d.getByRole('textbox', { name: 'What will you do?' }).fill(text);
    await d.getByRole('button', { name: often, exact: true }).click();
    if (day) await d.getByRole('group', { name: 'Day' }).getByRole('button', { name: day }).click();
    await d.getByRole('button', { name: 'Add', exact: true }).click();
    await d.waitFor({ state: 'detached' });
  };
  const today = page.locator('section[aria-labelledby=act-today]'), habits = page.locator('section[aria-labelledby=act-habits]');
  await add('Oil the winch after lunch', 'Once', 'Today');
  await f.see('listed under Today', 1, () => today.getByText('Oil the winch after lunch').count());
  await add('Read the barometer every morning', 'Every day');
  await f.see('the daily one is under Habits with day dots', [1, true], async () => [await habits.getByText('Read the barometer every morning').count(), (await habits.locator('.act-dots i').count()) > 0]);
  await page.getByRole('button', { name: 'Change “Oil the winch after lunch”' }).click();
  const edit = page.getByRole('dialog', { name: 'Change this action' });
  await edit.getByRole('textbox', { name: 'What will you do?' }).fill('Oil the winch before dusk');
  await edit.getByRole('button', { name: 'Save' }).click();
  await f.see('the new words show', 1, () => today.getByText('Oil the winch before dusk').count());
  const row = today.locator('li', { hasText: 'Oil the winch before dusk' }), box = row.getByRole('checkbox');
  await box.check();
  await f.see('the tick shows', true, () => box.isChecked());
  await row.getByRole('button', { name: 'Undo' }).click();
  await f.see('the tick comes off', false, () => box.isChecked());
  await box.check();
  await f.see('and shows again', true, () => box.isChecked());
  const did = habits.getByRole('button', { name: /^I did it/ });
  f.note('habit buttons offered', await did.allInnerTexts());
  if (await did.count()) { const n = await did.count(); await did.first().click(); await f.see('the habit press is taken', n - 1, () => did.count()); }
  await f.see('the task rows are stored', 1, async () => (await liveRows(page, 'tasks')).filter((t: any) => t.done).length);
  const before = await habits.locator('.act-week').innerText();
  await page.reload();
  await f.see('words and tick are as left', [1, true], async () => [await page.getByText('Oil the winch before dusk').count(), await page.locator('li', { hasText: 'Oil the winch before dusk' }).getByRole('checkbox').isChecked()]);
  await f.see('the habit is as left', before, () => habits.locator('.act-week').innerText());
  await f.see('Done counts 1 this week', true, async () => /1 this week/.test(await page.locator('details', { has: page.getByRole('heading', { name: 'Done' }) }).locator('summary').innerText()));
  const tasks = await liveRows(page, 'tasks');
  f.note('tasks', tasks);
  await f.see('two rows: one done with doneAt and edited text; one daily habit', [2, ['Oil the winch before dusk', true, true], ['Read the barometer every morning', 'daily', false]], async () => {
    const one = tasks.find((t: any) => !t.repeat), habit = tasks.find((t: any) => t.repeat);
    return [tasks.length, [one.text, one.done, one.doneAt > 0], [habit.text, habit.repeat, habit.done]];
  });
});
