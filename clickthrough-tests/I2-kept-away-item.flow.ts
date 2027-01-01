import { flow, select } from './helpers/harness.ts';
import { keepAway } from './helpers/app.ts';
import { addText, open, act, ask, sidePanel, answers } from './helpers/batch-E.ts';

await flow('I2 an item kept away from AI is never in a request', async (f) => {
  const { page } = await f.reader();
  const m = `${Date.now()}`;
  const aTitle = `Aprivate${m} diary`, bTitle = `Bshared${m} almanac`, aMark = `ASECRET${m}`, bMark = `BOPEN${m}`;
  const aSentence = `The lighthouse hides ${aMark} behind the green door.`;
  const aId = await addText(page, `i2a-${m}`, [`# ${aTitle}`, aSentence, `Another ${aMark} line speaks of quartzlanterns in the cellar.`].join('\n\n'));
  await addText(page, `i2b-${m}`, [`# ${bTitle}`, `The lighthouse warns ships and ${bMark} keeps its lamp trimmed.`, `A second paragraph about ${bMark} and the tide.`].join('\n\n'));
  await keepAway(page, aId);
  await page.goto(`${process.env.CT_BASE_URL}/#/item/${aId}?tab=edit`);
  await page.reload();
  await f.see('Keep away from AI is saved on A', 'true', () => page.locator('#e-away').getAttribute('aria-pressed'));

  await open(page, aId);
  await act(page, aSentence, 'Ask AI');
  const panel = sidePanel(page);
  await f.see("the panel says 'This item is kept away from AI'", true, () => panel.getByText('This item is kept away from AI').isVisible());
  await f.see("it offers 'Let AI help with it again'", true, () => panel.getByRole('button', { name: 'Let AI help with it again' }).isVisible());
  await f.see('there is no question box', 0, () => panel.getByRole('textbox', { name: 'Your question' }).count());

  const aiButtons = /^(Simpler|Simpler still|Give an example|Like I’m 10|Key words|Write it for me|Write a summary|Ask|Draw .*)$/;
  await open(page, aId);
  await act(page, aSentence, 'Explain');
  const explain = page.getByRole('dialog', { name: 'Explain this' });
  await f.see("Explain says 'You keep this item away from AI.'", true, async () => (await explain.innerText()).includes('You keep this item away from AI.'));
  await f.check('Explain offers no button that asks the AI', 0, () => explain.getByRole('button', { name: aiButtons }).count());
  f.note('Explain sheet', await explain.innerText());
  await explain.getByRole('button', { name: 'Close', exact: true }).click();
  await open(page, aId);
  await page.getByRole('button', { name: 'Reading help' }).click();
  await page.getByRole('dialog', { name: 'What would help?' }).getByRole('button', { name: /^I forgot/ }).click();
  const recap = page.getByRole('dialog', { name: 'The story so far' });
  await f.see("I forgot says 'You keep this item away from AI.'", true, async () => (await recap.innerText()).includes('You keep this item away from AI.'));
  await f.check('I forgot offers no button that asks the AI', 0, () => recap.getByRole('button', { name: aiButtons }).count());
  f.note('I forgot sheet', await recap.innerText());

  await page.goto(`${process.env.CT_BASE_URL}/#/`);
  await page.getByRole('button', { name: 'Open AI chat' }).click();
  const chat = page.getByRole('dialog', { name: 'Paperdesk AI' });
  const ref = chat.getByRole('combobox', { name: 'Chat reference' });
  await f.see("item A is disabled and labelled '(kept away from AI)'", [{ disabled: true, labelled: true }], () => ref.locator('option').evaluateAll((o: any[], t: string) => o.filter((x) => x.textContent.includes(t)).map((x) => ({ disabled: x.disabled, labelled: x.textContent.includes('(kept away from AI)') })), `Aprivate${m}`));
  await f.see('no request has been made so far', 0, async () => (await f.aiRequests()).length);
  await answers(['STAND-IN LIBRARY ANSWER']);
  await ref.selectOption({ label: 'All you’ve read' });
  await ask(page, 'What does the lighthouse do?');
  await f.see('the answer appears', true, () => chat.getByText('STAND-IN LIBRARY ANSWER').isVisible());
  f.note('chat after answer', await chat.innerText());
  const sent = await f.aiRequests();
  const all = sent.map((r) => r.text).join('\n');
  await f.see('the answer is built from item B', true, async () => all.includes(bMark));
  await f.see("no request contains A's title or A's words", [false, false, false, false], async () => [all.includes(`Aprivate${m}`), all.includes(aMark), all.includes('green door'), all.includes('quartzlanterns')]);
  f.note('number of requests', sent.length);
});
