// Steps through Paperdesk's own screens that several flows share. Only the normal interface is used.
import { BASE, rows, select } from './harness.ts';

const filler = (n: number, tag: string) => Array.from({ length: n }, (_, i) =>
  `Filler paragraph ${tag} ${i + 1} describes an ordinary afternoon in some detail. The street was quiet, the shops were open, and people walked slowly past the windows while the light changed over the roofs. Nobody was in a hurry, and the conversation drifted from the weather to the price of bread and back again without reaching any conclusion worth repeating here. By evening the lamps came on one by one, and the whole town seemed to settle into a calm that lasted well past midnight.`).join('\n\n');

/** A Markdown item with known words, and markers far from them that Meaning must never send. */
export function sample(marker: string) {
  const title = `Sample ${marker}`;
  const text = [
    `# ${title}`,
    `FARSTART${marker} The opening paragraph talks about gardens and morning light.`,
    filler(6, 'A'),
    'The old sailor spoke with a laconic grace that puzzled everyone in the harbour.',
    'Her ebullient laughter filled the small kitchen after supper.',
    filler(6, 'B'),
    'At the very end of the story, a quixotic plan finally takes shape.',
    `FAREND${marker} The closing line says goodbye.`,
  ].join('\n\n');
  return { title, text };
}

export const MEANING = 'STAND-IN MEANING: a plain explanation written by the stand-in.';
export const SENTENCE = 'The old sailor spoke with a laconic grace that puzzled everyone in the harbour.';

/** Adds the sample through Add → Upload a file and opens it in the reader. Returns the item id. */
export async function addSample(page: any, marker: string) {
  const { title, text } = sample(marker);
  await page.goto(`${BASE}/#/add?tab=file`);
  await page.locator('main input[type=file]').first().setInputFiles({ name: `sample-${marker}.md`, mimeType: 'text/markdown', buffer: Buffer.from(text) });
  await page.locator('.result').waitFor();
  await page.getByRole('button', { name: 'Save & read' }).first().click();
  await page.waitForURL(/#\/read\//);
  await page.locator('article p', { hasText: 'laconic' }).waitFor();
  return { id: decodeURIComponent(page.url().split('#/read/')[1].split(/[?/]/)[0]), title };
}

export async function openReader(page: any, id: string) {
  await page.goto(`${BASE}/#/read/${encodeURIComponent(id)}`);
  await page.locator('article p', { hasText: 'laconic' }).waitFor();
}

/** Selects the words and presses Meaning in the selection menu. Returns the card. */
export async function meaning(page: any, words: string) {
  await select(page, words);
  const button = page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Meaning' });
  await button.waitFor();
  await button.click();
  const card = page.getByRole('dialog', { name: 'Meaning' });
  await card.waitFor();
  return card;
}

/** Saved words in the browser's database: highlight rows with a meaning, not deleted. */
export const savedWords = async (page: any) => (await rows(page, 'highlights')).filter((h: any) => h.lookup && !h.deleted);

/** Switches a setting button in Settings → AI and privacy to the wanted state, and reads it back. */
export async function setPressed(page: any, name: string, wanted: boolean) {
  await page.goto(`${BASE}/#/settings?section=ai`);
  const button = page.getByRole('button', { name, exact: true });
  await button.waitFor();
  if ((await button.getAttribute('aria-pressed')) !== String(wanted)) await button.click();
  for (let i = 0; i < 50 && (await button.getAttribute('aria-pressed')) !== String(wanted); i++) await page.waitForTimeout(100);
}

/** Reads a setting button's state from a freshly loaded Settings page: what was saved, not what was clicked. */
export async function savedPressed(page: any, name: string) {
  await page.goto(`${BASE}/#/settings?section=ai`);
  await page.reload();
  const button = page.getByRole('button', { name, exact: true });
  await button.waitFor();
  return button.getAttribute('aria-pressed');
}

/** The item's Edit tab: switches Keep away from AI on and saves. */
export async function keepAway(page: any, id: string) {
  await page.goto(`${BASE}/#/item/${encodeURIComponent(id)}?tab=edit`);
  const away = page.locator('#e-away');
  await away.waitFor();
  if ((await away.getAttribute('aria-pressed')) !== 'true') await away.click();
  await page.getByRole('button', { name: 'Save changes' }).click();
}

/** Today's AI usage as the Paperdesk server reports it. */
export const usage = async () => (await fetch(`${BASE}/api/ai/usage`)).json();

/** Sets the Quick daily limit in Settings → AI and privacy and saves it. */
export async function setQuickLimit(page: any, n: number) {
  await page.goto(`${BASE}/#/settings?section=ai`);
  const box = page.getByRole('spinbutton', { name: 'Quick daily limit' });
  if (!(await box.isVisible())) await page.getByText('Models, spending and limits').click();
  await box.waitFor();
  await box.fill(String(n));
  await page.getByRole('button', { name: 'Save daily limits' }).click();
}
