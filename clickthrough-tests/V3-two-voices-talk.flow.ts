import { flow } from './helpers/harness.ts';
import { addText, open, answers, filler } from './helpers/batch-E.ts';
import { fakeSpeech } from './helpers/batch-E-browser.ts';

const quotes = ['The salt pans are raked at dawn before the wind rises.', 'Each pan holds a thin sheet of seawater for nine days.', 'The rakers heap the salt in white cones along the path.', 'Carts take the dry salt to the shed before the rain.'];
const lines = quotes.map((quote, i) => ({ who: i % 2 ? 'B' : 'A', text: `STAND-IN LINE ${i + 1} about the salt pans.`, quote }));

await flow('V3 two voices talk about an item and the talk is kept', async (f) => {
  const { context, page } = await f.reader();
  await fakeSpeech(context, 700);
  const m = `${Date.now()}`;
  const id = await addText(page, `v3-${m}`, [`# Salt works ${m}`, '## Pans', quotes.join(' '), filler(3, 'A')].join('\n\n'));
  await answers([JSON.stringify({ title: 'STAND-IN TALK on salt', lines })]);
  const talkDialog = page.getByRole('dialog', { name: /Two people talk|STAND-IN TALK/ });
  const openTalk = async () => {
    await page.getByRole('button', { name: 'Listen', exact: true }).click();
    await page.getByRole('button', { name: /Voice and speed$/ }).click();
    await page.getByRole('button', { name: 'Two people talk about it' }).click();
  };
  await openTalk();
  const three = page.getByRole('button', { name: '3 min', exact: true });
  await f.see('3 min is chosen', 'true', () => three.getAttribute('aria-pressed'));
  await page.getByRole('button', { name: 'Make it' }).click();
  const dialog = page.getByRole('dialog').last();
  await f.see('the scripted lines appear', [true, true, true, true], async () => Promise.all(lines.map((l) => dialog.getByText(l.text).isVisible())));
  await f.see('by First voice and Second voice', [true, true], async () => { const t = await dialog.innerText(); return [/First voice/i.test(t), /Second voice/i.test(t)]; });
  await f.see("labelled 'Written by AI from' the text", true, async () => /Written by AI from/.test(await dialog.innerText()));
  f.note('talk', await dialog.innerText());
  const before = await page.evaluate(() => (window as any).__said.length);
  await dialog.getByRole('button', { name: 'Play', exact: true }).click();
  await f.see('the stand-in voice says the lines in order', lines.map((l) => l.text), () => page.evaluate((b: number) => (window as any).__said.slice(b).map((s: string) => s.trim()), before), 20000);
  await page.reload();
  await page.locator('article p').first().waitFor();
  await openTalk();
  const again = page.getByRole('dialog').last();
  await f.see('Made before is listed', true, () => again.getByText('Made before').first().isVisible());
  f.note('after reload', await again.innerText());
  const kept = again.getByRole('button', { name: /STAND-IN TALK on salt/ });
  if (!(await again.getByText(lines[0].text).isVisible())) await kept.click();
  await f.see('the same conversation', [true, true], async () => [await again.getByText(lines[0].text).isVisible(), await again.getByText(lines[3].text).isVisible()]);
  await f.see('one AI request in all', 1, async () => (await f.aiRequests()).length);
});
