import { flow } from './helpers/harness.ts';
import { startServer } from './helpers/servers.ts';
import { addText, ask, sidePanel, standInEnv, watchOrigin, answers } from './helpers/batch-E.ts';

await flow('I8 the daily limit set in Settings refuses the next question', async (f) => {
  // A server of its own, so the limit and the counts belong to this flow only.
  const server = await startServer('i8', standInEnv());
  try {
    const url = server.url, problems: string[] = [];
    const { page } = await f.reader();
    watchOrigin(page, url, problems);
    f.allow((p) => p.startsWith('console error: Failed to load resource') && p.includes('429'), 'the refused question is the journey');
    const id = await addText(page, `i8-${Date.now()}`, ['# Limit notes', 'The ferry leaves the quay at seven every morning.'].join('\n\n'), url);
    await page.getByRole('button', { name: 'Side panel' }).first().waitFor();
    const panel = sidePanel(page);
    const openAsk = async () => {
      await page.goto('about:blank');
      await page.goto(`${url}/#/read/${id}`);
      await page.locator('article p').first().waitFor();
      const tab = panel.getByRole('tab', { name: 'Ask AI' });
      await page.waitForTimeout(800);
      if (!(await tab.isVisible())) await page.getByRole('button', { name: 'Side panel' }).click();
      await tab.click();
    };
    await answers(['STAND-IN FIRST', 'STAND-IN SECOND', 'STAND-IN THIRD']);
    await openAsk();
    await ask(page, 'When does the ferry leave?');
    await f.see('the first answer', true, () => panel.getByText('STAND-IN FIRST').isVisible());
    const footer = async () => (await panel.innerText()).match(/Today: Quick (\d+)\/(\d+)/)!;
    await f.see("the used count under the panel includes it", '1/80', async () => { const [, u, l] = await footer(); return `${u}/${l}`; });
    const used = Number((await footer())[1]);

    await page.goto(`${url}/#/settings?section=ai`);
    const box = page.getByRole('spinbutton', { name: 'Quick daily limit' });
    await page.getByText('Models, spending and limits').click();
    await box.fill(String(used + 1));
    await page.getByRole('button', { name: 'Save daily limits' }).click();
    await f.see("'Daily limits saved.'", true, () => page.getByText('Daily limits saved.').first().isVisible());

    await openAsk();
    await ask(page, 'Second question about the ferry?');
    await f.see('the first of the two is answered', true, () => panel.getByText('STAND-IN SECOND').isVisible());
    await ask(page, 'Third question about the ferry?');
    await f.see("the second shows 'You’ve reached today’s limit'", true, () => panel.getByText('You’ve reached today’s limit').isVisible());
    await f.see("and 'You've used today's N Quick AI answers'", true, () => panel.getByText(`You've used today's ${used + 1} Quick AI answers`).isVisible());
    await f.see('no answer to the refused question', 0, () => panel.getByText('STAND-IN THIRD').count());
    const sent = await f.aiRequests();
    await f.see('the AI service did not get the refused question', [2, false], async () => [sent.length, sent.some((r) => r.text.includes('Third question'))]);

    await page.goto(`${url}/#/settings?section=ai`);
    await page.reload();
    await page.getByText('Models, spending and limits').click();
    await f.see('the saved limit is still shown', String(used + 1), () => box.inputValue());
    const usage = await (await fetch(`${url}/api/ai/usage`)).json();
    f.note('server usage', usage);
    f.note('responses of 400 and above', problems);
    await f.see('only the refused question failed', ['POST /api/ai 429'], async () => problems);
    // Restore, although this server is thrown away.
    await box.fill('80');
    await page.getByRole('button', { name: 'Save daily limits' }).click();
    await f.see('Quick restored to 80', true, () => page.getByText('Daily limits saved.').first().isVisible());
  } finally {
    await server.stop();
  }
});
