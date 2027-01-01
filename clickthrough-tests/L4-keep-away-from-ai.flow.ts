import { flow, rows, select, BASE } from './helpers/harness.ts';
import { addMd, live } from './helpers/batch-B.ts';

await flow('L4', async (f) => {
  const m = `l4${Date.now()}`;
  const oneTitle = `Quince ledger ${m}`, twoTitle = `Marlin ledger ${m}`;
  const { page } = await f.reader();
  const one = await addMd(page, oneTitle, `ONEMARK${m} opens the first piece, where the old sailor spoke with a laconic grace.`);
  const two = await addMd(page, twoTitle, `TWOMARK${m} opens the second piece, about a lantern on the pier.`);
  const read = async (id: string) => { await page.goto(`${BASE}/#/read/${encodeURIComponent(id)}`); await page.locator('article p').first().waitFor(); };
  const ask = async () => {
    const tab = page.getByRole('tab', { name: /^Ask AI/ });
    const show = page.getByRole('button', { name: 'Side panel', exact: true });
    await tab.or(show).first().waitFor();
    if (!(await tab.isVisible())) await show.click();
    await tab.click();
  };

  // The control: one question about item one reaches the stand-in.
  await read(one);
  await ask();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What is the first piece about?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await f.see('control: the question about item one reaches the stand-in', true, async () => (await f.aiRequests()).some((r) => r.text.includes(`ONEMARK${m}`)));
  await f.see('control: the answer is shown', true, () => page.getByText('STAND-IN MEANING', { exact: false }).first().isVisible());
  const afterControl = (await f.aiRequests()).length;

  await page.goto(`${BASE}/#/item/${encodeURIComponent(one)}?tab=edit`);
  const away = page.getByRole('button', { name: 'Keep away from AI', exact: true });
  await away.click();
  await f.see('the switch is on', 'true', () => away.getAttribute('aria-pressed'));
  await page.getByRole('button', { name: 'Save changes' }).click();
  await f.see('the Overview shows AI Kept away', true, () => page.getByText('Kept away', { exact: true }).isVisible());

  await read(one);
  await ask();
  await f.see('the Ask AI panel says the item is kept away', true, () => page.getByText('This item is kept away from AI').isVisible());
  await f.see('and offers no question box', 0, () => page.getByRole('textbox', { name: 'Your question' }).count());
  await read(one);
  await select(page, 'laconic');
  const meaning = page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Meaning' });
  await meaning.click();
  await f.see('Meaning says the item is kept away', true, () => page.getByRole('dialog', { name: 'Meaning' }).getByText('You keep this item away from AI.', { exact: false }).isVisible());

  await page.goto(`${BASE}/#/`);
  await page.getByRole('button', { name: 'Open AI chat' }).first().click();
  const reference = page.getByRole('combobox', { name: 'Chat reference' });
  await f.see('on Home item one is disabled and marked kept away', [[true, true]], async () =>
    (await reference.locator('option').evaluateAll((list: any[]) => list.map((o) => [o.textContent, o.disabled])))
      .filter(([t]: any) => t.includes(oneTitle)).map(([t, disabled]: any) => [disabled, t.includes('(kept away from AI)')]));

  await read(two);
  await ask();
  await page.getByRole('button', { name: 'Keep this item away from AI' }).click();
  await f.see('the toast says nothing of it will be sent', true, () => page.getByText('Kept away from AI. Nothing of it will be sent.').first().isVisible());
  await f.see('item two cannot be asked about', [true, 0, 0], async () => [
    await page.getByText('This item is kept away from AI').isVisible(),
    await page.getByRole('textbox', { name: 'Your question' }).count(),
    await page.getByRole('button', { name: 'Ask', exact: true }).count()]);

  await page.goto(`${BASE}/#/inbox`);
  await page.reload();
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
  await f.see('both items are still stored as kept away after a reload', [true, true], async () => {
    const docs = live(await rows(page, 'docs'));
    return [one, two].map((id) => !!docs.find((d: any) => d.id === id)?.noAi);
  });
  await read(two);
  await ask();
  await f.see('after the reload item two is still refused in its panel', true, () => page.getByText('This item is kept away from AI').isVisible());
  await read(one);
  await ask();
  await f.see('after the reload item one is still refused in its panel', true, () => page.getByText('This item is kept away from AI').isVisible());
  const sent = await f.aiRequests();
  f.note('requests', sent.map((r) => ({ model: r.model, length: r.text.length })));
  await f.see('the stand-in got no request after the control', afterControl, async () => (await f.aiRequests()).length);
  await f.see('no request after a switch held a title or marker (there is none)', 0, async () =>
    (await f.aiRequests()).slice(afterControl).filter((r) => [oneTitle, twoTitle, `ONEMARK${m}`, `TWOMARK${m}`].some((w) => r.text.includes(w))).length);
  await f.see('no request ever held item two\'s title or marker', 0, async () => (await f.aiRequests()).filter((r) => r.text.includes(twoTitle) || r.text.includes(`TWOMARK${m}`)).length);
});
