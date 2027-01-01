import { flow } from './helpers/harness.ts';
import { startServer } from './helpers/servers.ts';
import { startOpenAI } from './helpers/batch-E-openai.mjs';
import { watchOrigin } from './helpers/batch-E.ts';

await flow('I9 presets, budget and starting credit are saved on the server', async (f) => {
  const openai = await startOpenAI();
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    // OpenAI's form of the settings with no key. The preload only guards: nothing should be sent anywhere.
    server = await startServer('i9', { OPENAI_API_KEY: '', AI_BASE_URL: '', CT_OPENAI_STANDIN: openai.url, NODE_OPTIONS: `--import=${new URL('./helpers/batch-E-openai-preload.mjs', import.meta.url).href}` });
    const url = server.url, problems: string[] = [];
    const { page } = await f.reader();
    watchOrigin(page, url, problems);
    const openSection = async (target: any) => {
      await target.goto(`${url}/#/settings?section=ai`);
      await target.getByText('Models, spending and limits').click();
      await target.getByRole('spinbutton', { name: 'Monthly budget (USD)' }).waitFor();
    };
    await openSection(page);
    f.note('section', await page.locator('main').innerText());
    const deeper = page.getByRole('combobox', { name: /^Deeper/ });
    const was = await deeper.inputValue();
    const options = await deeper.locator('option').evaluateAll((o: any[]) => o.filter((x) => !x.disabled).map((x) => x.value));
    const pick = options.filter((v: string) => v !== was).pop()!;
    await deeper.selectOption(pick);
    f.note('Deeper preset changed', { from: was, to: pick });
    const budget = page.getByRole('spinbutton', { name: 'Monthly budget (USD)' });
    await budget.fill('5');
    await page.getByRole('button', { name: 'Save models and budget' }).click();
    await f.see("'Models and budget saved.'", true, () => page.getByText('Models and budget saved.').first().isVisible());
    const text = (target: any) => async () => (await target.locator('main').innerText()).replace(/\s+/g, ' ');
    const left = (target: any) => async () => /Budget left \$5\.00/.test(await text(target)());
    const credit = (target: any) => async () => /Estimated credit \$10\.00/.test(await text(target)());
    await f.see('Budget left $5.00', true, left(page));
    await page.getByText(/^(Set starting credit balance|Update credit balance)$/).click();
    await page.getByRole('spinbutton', { name: 'Current balance (USD)' }).fill('10');
    await page.getByRole('button', { name: 'Update balance' }).click();
    await f.see("'Balance updated.'", true, () => page.getByText('Balance updated.').first().isVisible());
    await f.see('Estimated credit $10.00', true, credit(page));

    await page.reload();
    await openSection(page);
    await f.see('after reload the preset, budget and credit are still shown', [pick, '5', true, true], async () => [await deeper.inputValue(), await budget.inputValue(), await left(page)(), await credit(page)()]);

    const { page: other } = await f.reader();
    watchOrigin(other, url, problems);
    await openSection(other);
    await f.see('a fresh browser profile reads the same values', [pick, '5', true, true], async () => [await other.getByRole('combobox', { name: /^Deeper/ }).inputValue(), await other.getByRole('spinbutton', { name: 'Monthly budget (USD)' }).inputValue(), await left(other)(), await credit(other)()]);
    f.note('section after reload', await text(other)());

    await other.getByText(/^(Set starting credit balance|Update credit balance)$/).click();
    await other.getByRole('button', { name: 'Clear balance' }).click();
    await f.see('the balance is cleared', false, async () => /Estimated credit \$10\.00/.test(await text(other)()));
    await other.getByRole('spinbutton', { name: 'Monthly budget (USD)' }).fill('');
    await other.getByRole('button', { name: 'Save models and budget' }).click();
    await f.see('the budget is cleared', false, async () => /Budget left \$5\.00/.test(await text(other)()));
    await f.see('nothing was sent to OpenAI', 0, async () => openai.calls.length);
    await f.see('no failed requests on the test server', [], async () => problems);
  } finally {
    await server?.stop();
    await openai.stop();
  }
});
