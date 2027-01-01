import { flow } from './helpers/harness.ts';
import { addText, filler, answers, act } from './helpers/batch-E.ts';

const EXPLAIN = 'STAND-IN EXPLANATION in simpler words.';
const RECAP = 'STAND-IN RECAP of what has happened so far.';
const VISUAL = JSON.stringify({ kind: 'steps', title: 'STAND-IN PICTURE', nodes: [{ id: 'a', label: 'Standin box one', note: 'first' }, { id: 'b', label: 'Standin box two', note: 'second' }], links: [{ from: 'a', to: 'b', label: 'then' }] });

await flow('I5 all six reading help answers work', async (f) => {
  const { page } = await f.reader();
  const m = `${Date.now()}`;
  await addText(page, `i5-${m}`, [`# Canal journal ${m}`, '## Spring', filler(4, 'A'), '## Summer', filler(4, 'B'), '## Autumn', filler(4, 'C'), '## Winter', filler(4, 'D')].join('\n\n'));
  const para = (name: string) => page.locator('article p', { hasText: `Paragraph ${name} tells` });
  const place = async () => { await para('C2').evaluate((e: Element) => e.scrollIntoView({ block: 'start' })); await page.mouse.wheel(0, -60); await page.waitForTimeout(700); };
  const top = () => para('C2').evaluate((e: Element) => Math.round(e.getBoundingClientRect().top));
  const sheet = page.getByRole('dialog', { name: 'What would help?' });
  const help = async (tile: string) => {
    await page.getByRole('button', { name: 'Reading help' }).click();
    await sheet.getByRole('button', { name: new RegExp(`^${tile}`) }).click();
  };
  const fresh = async () => { await page.reload(); await page.locator('article p').first().waitFor(); await page.waitForTimeout(800); await place(); };

  await place();
  await page.getByRole('button', { name: 'Reading help' }).click();
  await f.see("'What would help?' with six answers", [true, true, true, true, true, true, true], async () => [await sheet.getByRole('heading', { name: 'What would help?' }).isVisible(), ...(await Promise.all(['I lost focus', 'I’m confused', 'I’m bored', 'I’m tired', 'I forgot', 'I can’t picture this'].map((t) => sheet.getByRole('button', { name: new RegExp(`^${t}`) }).isVisible())))]);
  const before = await top();
  await sheet.getByRole('button', { name: /^I lost focus/ }).click();
  await f.see('the page goes back to an earlier paragraph', true, async () => (await top()) > before + 40);
  await f.see('a line offers One sentence at a time', true, () => page.getByRole('button', { name: 'One sentence at a time' }).isVisible());

  await fresh();
  await answers([EXPLAIN]);
  await help('I’m confused');
  const explain = page.getByRole('dialog', { name: 'Explain this' });
  await f.see("'Explain this' shows the scripted explanation and 'Written by AI'", [true, true], async () => [await explain.getByText(EXPLAIN).isVisible(), await explain.getByText(/Written by AI/).isVisible()]);
  const passage = (await explain.locator('blockquote').first().innerText()).trim();
  f.note('explained passage', passage);
  await explain.getByRole('button', { name: 'Close', exact: true }).click();

  await help('I’m bored');
  const bored = page.getByRole('dialog', { name: 'Something interactive' });
  await f.see("'Something interactive' lists the three ways", [true, true, true], async () => Promise.all(['Answer a few questions', 'One sentence at a time', 'Speed reading'].map((t) => bored.getByRole('button', { name: new RegExp(`^${t}`) }).isVisible())));
  await bored.getByRole('button', { name: 'Close', exact: true }).click();

  await help('I’m tired');
  await f.see('listening starts (Pause and Stop listening shown)', [true, true], async () => [await page.getByRole('button', { name: 'Pause', exact: true }).isVisible(), await page.getByRole('button', { name: 'Stop listening' }).isVisible()]);
  await page.getByRole('button', { name: 'Stop listening' }).click();

  await fresh();
  await answers([RECAP]);
  await help('I forgot');
  const recap = page.getByRole('dialog', { name: 'The story so far' });
  await f.see('places from the text are listed', true, async () => /Paragraph [A-C]\d tells/.test(await recap.innerText()));
  await recap.getByRole('button', { name: 'Write it for me' }).click();
  await f.see('the scripted recap', true, () => recap.getByText(RECAP).isVisible());
  f.note('story so far', await recap.innerText());
  await recap.getByRole('button', { name: 'Close', exact: true }).click();

  await answers([VISUAL]);
  await help('I can’t picture this');
  const pic = page.getByRole('dialog', { name: 'As a picture' });
  await f.see("'As a picture' draws the scripted boxes", [true, true], async () => [await pic.getByText('Standin box one').first().isVisible(), await pic.getByText('Standin box two').first().isVisible()]);
  await f.see("it says 'Drawn by AI'", true, () => pic.getByText(/Drawn by AI/).first().isVisible());
  await pic.getByRole('button', { name: 'Close', exact: true }).click();
  await f.see('three requests: confused, forgot and picture', 3, async () => (await f.aiRequests()).length);

  await fresh();
  await act(page, passage.replace(/^“|”$/g, '').slice(0, 100), 'Explain');
  await f.see('after reload Explain shows the kept answer', true, () => explain.getByText(EXPLAIN).isVisible());
  await page.waitForTimeout(1500);
  await f.see('no new request', 3, async () => (await f.aiRequests()).length);
});
