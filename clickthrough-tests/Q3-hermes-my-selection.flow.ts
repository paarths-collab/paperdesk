import { flow, rows, everything } from './helpers/harness.ts';
import { startServer } from './helpers/servers.ts';
import { startHermes } from './helpers/batch-E-hermes.mjs';
import { addText, open, act, filler, standInEnv, watchOrigin } from './helpers/batch-E.ts';

await flow('Q3 with My selection only the selection menu reaches Hermes', async (f) => {
  const hermes = await startHermes();
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    server = await startServer('q3', { ...standInEnv(), HERMES_BASE_URL: hermes.base, HERMES_API_KEY: 'dummy-hermes-key' });
    const url = server.url, problems: string[] = [];
    const { page } = await f.reader();
    watchOrigin(page, url, problems);
    await page.goto(`${url}/#/settings?section=learning`);
    await page.getByText('Hermes reading coach').first().click();
    const use = page.getByRole('button', { name: 'Use Hermes', exact: true });
    await use.click();
    await f.see('Use Hermes is on', 'true', () => use.getAttribute('aria-pressed'));
    await page.goto(`${url}/#/settings?section=ai`);
    const mine = page.getByRole('button', { name: 'My selection', exact: true });
    await mine.click();
    await page.reload();
    await f.see('What the AI may see is My selection after reload', 'true', () => mine.getAttribute('aria-pressed'));
    const sentence = 'The cooper bends each stave over a small fire before fitting the hoop.';
    const m = `q3${Date.now()}`;
    const id = await addText(page, m, [`# Cooperage ${m}`, '## Staves', sentence, filler(3, 'A')].join('\n\n'), url);
    const guide = page.getByRole('complementary', { name: 'Reading guide' });
    const tab = guide.getByRole('button', { name: 'Coach', exact: true });
    await page.waitForTimeout(800);
    if (!(await tab.isVisible())) await page.getByRole('button', { name: 'Reading guide', exact: true }).click();
    // A saved goal, so that there is a personal detail that has to stay out (the switch shows only when there is one).
    const goal = `GOALMARK${m} learn barrel making`;
    await guide.getByRole('button', { name: 'Focus', exact: true }).click();
    const box = guide.getByRole('textbox', { name: 'What would make this worth reading?' });
    await box.fill(goal);
    await box.press('Tab');
    const save = guide.getByRole('button', { name: /^(Save goal|Set goal|Save)$/ });
    if (await save.isVisible()) await save.click();
    await f.see('the goal is saved on the item (fixture)', goal, async () => (await rows(page, 'docs')).find((d: any) => d.id === id)?.goal);
    await tab.click();
    await f.see('Coach says Hermes only reads words you select', true, async () => /Hermes only reads words you select/.test(await guide.innerText()));
    await f.see('there is no allow button', 0, () => guide.getByRole('button', { name: /^Allow automatic coaching/ }).count());
    f.note('Coach', await guide.innerText());
    await page.getByRole('button', { name: 'Reading help' }).click();
    const help = page.getByRole('dialog', { name: 'What would help?' });
    await help.getByRole('button', { name: /^I forgot/ }).waitFor();
    await f.see('Reading help has no Hermes tile', 0, () => help.getByRole('button', { name: /^Hermes/ }).count());
    f.note('Reading help', await help.innerText());
    await help.getByRole('button', { name: 'Close', exact: true }).click();
    const everythingBefore = (await rows(page, 'highlights')).length;

    await open(page, id, url);
    await act(page, sentence, 'Hermes');
    const sheet = page.getByRole('dialog', { name: 'Ask Hermes' });
    await f.see('the preview holds the selection', true, () => sheet.locator('blockquote').getByText(sentence).isVisible());
    f.note('preview', await sheet.innerText());
    const personal = sheet.getByRole('button', { name: /Include personal details/ }).or(sheet.getByRole('switch', { name: /Include personal details/ })).or(sheet.getByRole('checkbox', { name: /Include personal details/ }));
    await f.see('personal details are off', 'false', async () => (await personal.getAttribute('aria-pressed')) ?? (await personal.getAttribute('aria-checked')) ?? String(await personal.isChecked()));
    await sheet.getByRole('button', { name: 'Ask Hermes' }).click();
    await f.see('a suggestion appears', true, () => page.getByText('A flashcard from Hermes').first().isVisible());
    await f.see('one request', 1, async () => hermes.requests.length);
    const input = hermes.requests[0].input;
    f.note('request', input);
    await f.see('the request holds the selection with empty goal and memory', [sentence, '', ''], async () => [input.passage, input.goal, input.memory]);
    await f.see('nothing is saved', [everythingBefore, false], async () => [(await rows(page, 'highlights')).length, (await everything(page)).includes('STAND-IN QUESTION')]);
    await f.see('no failed requests on the test server', [], async () => problems);
  } finally {
    await server?.stop();
    await hermes.stop();
  }
});
