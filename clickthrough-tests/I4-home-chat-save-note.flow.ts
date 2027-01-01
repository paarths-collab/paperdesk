import { flow, rows } from './helpers/harness.ts';
import { addText, ask, answers } from './helpers/batch-E.ts';

await flow('I4 a Home chat answer can be saved as a note, and the chat is cleared on leaving', async (f) => {
  const { page } = await f.reader();
  const m = `${Date.now()}`;
  const mark = `ORCHARD${m}`, title = `Pear orchard ${m}`, question = `When are the pears picked ${m}?`;
  await addText(page, `i4-${m}`, [`# ${title}`, `The ${mark} pears are picked in late September, before the first frost.`].join('\n\n'));
  await page.goto(`${process.env.CT_BASE_URL}/#/`);
  await page.getByRole('button', { name: 'Open AI chat' }).click();
  const chat = page.getByRole('dialog', { name: 'Paperdesk AI' });
  const ref = chat.getByRole('combobox', { name: 'Chat reference' });
  const value = await ref.locator('option', { hasText: title }).getAttribute('value');
  await ref.selectOption(value);
  await answers(['STAND-IN ORCHARD ANSWER late September']);
  await ask(page, question);
  await f.see('the question and the stand-in answer', [true, true], async () => [await chat.getByText(question).first().isVisible(), await chat.getByText('STAND-IN ORCHARD ANSWER').isVisible()]);
  await f.see('Copy and Save as note', [true, true], async () => [await chat.getByRole('button', { name: 'Copy', exact: true }).isVisible(), await chat.getByRole('button', { name: 'Save as note' }).isVisible()]);
  await f.check('the footer says the chat and the article are sent', true, async () => /Your chat and this article are sent to /.test(await chat.innerText()));
  f.note('chat', await chat.innerText());
  await chat.getByRole('button', { name: 'Save as note' }).click();
  await f.see("'Saved to Notes'", true, () => page.getByText('Saved to Notes').first().isVisible());
  const notes = async () => (await rows(page, 'notes')).filter((n: any) => !n.deleted && JSON.stringify(n).includes('STAND-IN ORCHARD ANSWER'));
  await f.see('one note holds the answer', 1, async () => (await notes()).length);

  await page.getByRole('link', { name: 'Library', exact: true }).first().click();
  await page.waitForURL(/#\/inbox/);
  await page.getByRole('link', { name: 'Home', exact: true }).first().click();
  const open = page.getByRole('button', { name: 'Open AI chat' });
  await open.or(chat).first().waitFor();
  if (await open.isVisible()) await open.click();
  await f.see("'What are you curious about?' with no earlier turns", [true, 0, 0], async () => [await chat.getByText('What are you curious about?').isVisible(), await chat.getByRole('log', { name: 'Conversation' }).getByText(question).count(), await chat.getByRole('log', { name: 'Conversation' }).getByText('STAND-IN ORCHARD ANSWER').count()]);

  await page.goto(`${process.env.CT_BASE_URL}/#/notes`);
  await page.reload();
  await f.see('after reload one note is listed, titled from the question', true, () => page.getByText(question).first().isVisible());
  await page.getByText(question).first().click();
  await f.see('the note holds the answer', true, () => page.getByRole('textbox', { name: 'Note' }).getByText('STAND-IN ORCHARD ANSWER').isVisible());
  await f.see('still one such note', 1, async () => (await notes()).length);
  const note = (await notes())[0];
  f.note('stored note title', note.title);
  await f.see('the stored note is titled from the question', true, async () => String(note.title ?? '').startsWith('When are the pears picked'));
  const sent = await f.aiRequests();
  await f.see("one request, holding the item's marker", [1, true], async () => [sent.length, sent[0].text.includes(mark)]);
});
