import { flow } from './helpers/harness.ts';
import { addText, open, filler, answers, act } from './helpers/batch-E.ts';

await flow('I6 explain, translate and main points work and are kept', async (f) => {
  const { page } = await f.reader();
  const m = `${Date.now()}`;
  const sentence = 'The glassblower turned the molten bulb until it held an even shape.';
  const quote = 'Paragraph B1 tells of an ordinary afternoon.';
  const id = await addText(page, `i6-${m}`, [`# Workshop ${m}`, '## Furnace', filler(3, 'A'), '## Bench', sentence, filler(3, 'B'), '## Kiln', filler(3, 'C')].join('\n\n'));
  const explain = page.getByRole('dialog', { name: 'Explain this' });
  await answers(['STAND-IN PLAIN explanation.', 'STAND-IN TEN year old explanation.']);
  await act(page, sentence, 'Explain');
  await f.see("the scripted explanation with 'Written by AI'", [true, true], async () => [await explain.getByText('STAND-IN PLAIN explanation.').isVisible(), await explain.getByText(/Written by AI/).isVisible()]);
  await explain.getByRole('button', { name: 'Like I’m 10' }).click();
  await f.see("the second scripted explanation with 'Written by AI'", [true, true], async () => [await explain.getByText('STAND-IN TEN year old explanation.').isVisible(), await explain.getByText(/Written by AI/).isVisible()]);
  await explain.getByRole('button', { name: 'Close', exact: true }).click();

  await answers([JSON.stringify({ parts: ['STAND-IN TRANSLATION of the sentence'] })]);
  await open(page, id);
  await act(page, sentence, 'Translate');
  const tr = page.getByRole('dialog', { name: 'Translate' });
  const language = await tr.getByRole('combobox', { name: 'Language' }).inputValue();
  f.note('language kept', language);
  await tr.getByRole('button', { name: 'Translate', exact: true }).click();
  await f.see('the scripted translation', true, () => tr.getByText('STAND-IN TRANSLATION of the sentence').isVisible());
  await tr.getByRole('button', { name: 'Close', exact: true }).click();
  const translateRequest = (await f.aiRequests())[2].text;

  await answers([JSON.stringify({ summary: 'STAND-IN SUMMARY of this part.', points: [{ text: 'STAND-IN POINT one.', quote }], terms: [] })]);
  await open(page, id);
  await page.locator('article p', { hasText: 'Paragraph B3 tells' }).evaluate((e: Element) => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Reading help' }).click();
  await page.getByRole('dialog', { name: 'What would help?' }).getByRole('button', { name: /^I forgot/ }).click();
  const recap = page.getByRole('dialog', { name: 'The story so far' });
  await recap.getByRole('button', { name: 'This part' }).click();
  const points = page.getByRole('dialog', { name: 'Main points' });
  await points.getByRole('button', { name: 'Write a summary' }).click();
  await f.see("'Main points' with the scripted summary and point", [true, true, true], async () => [await points.getByRole('heading', { name: 'Main points' }).isVisible(), await points.getByText('STAND-IN SUMMARY of this part.').isVisible(), await points.getByText('STAND-IN POINT one.').isVisible()]);
  await points.getByRole('button', { name: 'Close', exact: true }).click();
  await f.see('one request per answer', 4, async () => (await f.aiRequests()).length);

  await open(page, id);
  await act(page, sentence, 'Translate');
  await f.see('the kept translation appears at once', true, () => tr.getByText('STAND-IN TRANSLATION of the sentence').isVisible(), 4000);
  await page.waitForTimeout(1500);
  await f.see('no request for the reopened translation', 4, async () => (await f.aiRequests()).length);
  f.note('translate request', translateRequest);
  await f.see('Translate sent only the selected words', [true, false, false], async () => [translateRequest.includes(sentence), /Paragraph [ABC]\d tells/.test(translateRequest), translateRequest.includes(`Workshop ${m}`)]);
});
