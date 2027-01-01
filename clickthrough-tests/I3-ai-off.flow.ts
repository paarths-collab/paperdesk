import { flow, rows, select } from './helpers/harness.ts';
import { setPressed, savedPressed } from './helpers/app.ts';
import { addText, open, act, filler, sidePanel, selectionBar } from './helpers/batch-E.ts';

await flow('I3 with AI off nothing asks the AI and reading still works', async (f) => {
  const { page } = await f.reader();
  const m = `i3${Date.now()}`;
  const sentence = 'A heron stood motionless beside the millpond until dusk.';
  const id = await addText(page, m, [`# Mill notes ${m}`, '## First', filler(2, 'A'), '## Second', sentence, filler(2, 'B'), 'The last line of the notes.'].join('\n\n'));
  await setPressed(page, 'Use AI', false);
  await f.see('Use AI is off after reload', 'false', () => savedPressed(page, 'Use AI'));
  // Read to the end, so that "I forgot" has something to look back on.
  await open(page, id);
  await page.getByText('You reached the end.').scrollIntoViewIfNeeded();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Ask AI' }).or(page.getByRole('button', { name: 'Ask AI', exact: true })).first().click();
  const panel = sidePanel(page);
  await f.see("Ask AI says 'AI is switched off'", true, () => panel.getByText('AI is switched off').first().isVisible());
  await f.see("it offers 'Turn it on in Settings'", true, () => panel.getByText('Turn it on in Settings').isVisible());
  await f.see("it offers 'Copy for ChatGPT'", true, () => panel.getByRole('button', { name: 'Copy for ChatGPT' }).isVisible());
  await f.see('there is no question box', 0, () => panel.getByRole('textbox', { name: 'Your question' }).count());

  await open(page, id);
  await act(page, sentence, 'Explain');
  const explain = page.getByRole('dialog', { name: 'Explain this' });
  await f.see('Explain says AI is switched off', true, async () => /AI is switched off/.test(await explain.innerText()));
  f.note('Explain sheet', await explain.innerText());
  await explain.getByRole('button', { name: 'Close', exact: true }).click();
  await open(page, id);
  await page.getByText('You reached the end.').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Reading help' }).click();
  await page.getByRole('dialog', { name: 'What would help?' }).getByRole('button', { name: /^I forgot/ }).click();
  const recap = page.getByRole('dialog', { name: 'The story so far' });
  await recap.waitFor();
  await f.check('I forgot shows a line saying AI is switched off', true, async () => /AI is switched off/.test(await recap.innerText()), 6000);
  f.note('I forgot sheet', await recap.innerText());
  await recap.getByRole('button', { name: 'Close', exact: true }).click();

  await open(page, id);
  await select(page, sentence);
  await selectionBar(page).getByRole('button', { name: 'Highlight', exact: true }).click();
  const marks = async () => (await rows(page, 'highlights')).filter((h: any) => !h.deleted && JSON.stringify(h).includes('A heron stood motionless')).length;
  await f.see('the highlight is saved', 1, marks);
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  await f.see('Pause and Stop listening appear', [true, true], async () => [await page.getByRole('button', { name: 'Pause', exact: true }).isVisible(), await page.getByRole('button', { name: 'Stop listening' }).isVisible()]);
  await page.reload();
  await page.locator('article p').first().waitFor();
  await f.see('the highlight is still there after reload', 1, marks);

  await page.goto(`${process.env.CT_BASE_URL}/#/`);
  await page.getByRole('button', { name: 'Open AI chat' }).click();
  await f.see("the Home chat says 'Turn on AI in Settings'", true, () => page.getByRole('dialog', { name: 'Paperdesk AI' }).getByText('Turn on AI in Settings').isVisible());
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
