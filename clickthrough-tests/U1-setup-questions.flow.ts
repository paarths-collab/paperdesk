import { flow, rows } from './helpers/harness.ts';
import { go, addItem } from './helpers/batch-F.ts';
await flow('U1 the setup questions switch on reading aids and can be run again', async (f) => {
  const { page } = await f.reader();
  await go(page, '#/');
  await page.getByRole('link', { name: 'Get started' }).click();
  const h = (name: string | RegExp) => page.getByRole('heading', { level: 1, name });
  await f.see("'What makes reading hard for you?'", true, () => h(/What makes reading hard for you\?/).isVisible());
  await page.getByRole('button', { name: 'I lose focus' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await h(/Which is easiest to read\?/).waitFor();
  await page.locator('button.setup-sample').first().click();
  await h(/Try it/).waitFor();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: '10 minutes a day' }).click();
  await f.see("'You’re all set'", true, () => h('You’re all set').isVisible());
  const reasons = await page.locator('.setup-reasons li').allInnerTexts();
  f.note('reasons', reasons);
  await f.see('with reasons (the sentence is marked, the rest dimmed)', true, async () => reasons.some((r) => /lose focus/i.test(r) && /dimmed/.test(r)));
  await page.getByRole('button', { name: 'Go to Home' }).click();
  await page.getByRole('heading', { name: 'Today' }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Today' }).waitFor();
  await f.see("after a reload 'Get started' is gone", 0, () => page.getByRole('link', { name: 'Get started' }).count());
  const settings = async () => JSON.stringify(await rows(page, 'settings'));
  await go(page, '#/settings?section=reading');
  const before = await settings();
  await page.getByRole('link', { name: 'Set up again' }).click();
  await f.see("'I lose focus' is picked", 'true', () => page.getByRole('button', { name: 'I lose focus' }).getAttribute('aria-pressed'));
  await f.see("'Cancel' instead of 'Skip setup'", [1, 0], async () => [await page.getByRole('button', { name: 'Cancel', exact: true }).count(), await page.getByRole('button', { name: 'Skip setup' }).count()]);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await f.see('Cancel goes back to Settings, Reading', '#/settings?section=reading', () => Promise.resolve(new URL(page.url()).hash));
  await f.see('nothing changed', before, settings);
  await page.reload();
  const guide = page.getByRole('group', { name: 'Dynamic highlighting' });
  await f.see('Settings: Sentence highlighting is on', 'true', () => guide.getByRole('button', { name: 'Sentence' }).getAttribute('aria-pressed'));
  await f.see('Settings: Spotlight is on', 'true', () => page.getByRole('button', { name: 'Spotlight', exact: true }).getAttribute('aria-pressed'));
  await f.see('stored: 10 minutes a day', 10, async () => (await rows(page, 'settings'))[0].goal.minutes);
  const goal = await page.locator('main').getByText('Daily reading goal').locator('xpath=ancestor::*[.//button or .//select][1]').first();
  f.note('goal row', await goal.innerText());
  await f.see('Settings shows the 10-minute goal', true, async () => goal.evaluate((row: Element) => {
    const select = row.querySelector('select') as HTMLSelectElement | null;
    const pressed = row.querySelector('[aria-pressed="true"]');
    return /^10 minutes$/.test((select?.selectedOptions[0]?.textContent ?? pressed?.textContent ?? '').trim());
  }));
  await addItem(page, 'A quiet piece', 'The first sentence stands here. The second sentence follows it. A third one closes the paragraph.\n\nAnother paragraph waits below with more words.');
  await page.waitForTimeout(1500);
  const look = await page.evaluate(() => ({
    marks: Array.from((CSS as any).highlights.keys()).map((k: any) => [k, Array.from((CSS as any).highlights.get(k)).map((r: any) => String(r).slice(0, 80))]),
    classes: Array.from(document.querySelectorAll('[class]')).map((e) => e.getAttribute('class')!).filter((c) => /spot|dim|guide|mode|now|focus/.test(c)).slice(0, 30),
    opacity: Array.from(document.querySelectorAll('article p')).map((p) => getComputedStyle(p).opacity + ' ' + getComputedStyle(p).color),
  }));
  f.note('how the opened item is drawn', look);
  const ranges = (name: string) => (look.marks.find(([k]: any) => k === name)?.[1] ?? []) as string[];
  await f.see('in the opened item one sentence is marked', ['The first sentence stands here.'], async () => ranges('kit-guide'));
  await f.see('and the rest is dimmed', true, async () => ranges('kit-dim').join(' ').includes('Another paragraph'));
});
