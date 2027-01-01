// Steps shared by batch E's flows. Only the normal interface is used.
import { BASE, select } from './harness.ts';

export const AI = process.env.CT_AI_URL!.replace(/\/$/, '');
export const answers = (list: string[]) => fetch(`${AI}/__answers`, { method: 'POST', body: JSON.stringify(list) });
export const fail = (status: number) => fetch(`${AI}/__fail?status=${status}`, { method: 'POST' });

/** Settings that point a test's own Paperdesk server at the batch's AI stand-in. */
export const standInEnv = () => ({ AI_BASE_URL: `${AI}/v1`, AI_FORM: 'chat', AI_MODEL_QUICK: 'stand-in-quick', AI_MODEL_DEEPER: 'stand-in-deeper' });

/** Collects failed requests, error responses and page errors of a server the harness does not watch. */
export function watchOrigin(page: any, url: string, into: string[]) {
  page.on('requestfailed', (r: any) => { if (r.url().startsWith(url)) into.push(`${r.method()} ${new URL(r.url()).pathname} failed: ${r.failure()?.errorText}`); });
  page.on('response', (r: any) => { if (r.url().startsWith(url) && r.status() >= 400) into.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
}

/** Add → Upload a file → Save & read. Returns the item id, with the reader open. */
export async function addText(page: any, name: string, markdown: string, base = BASE) {
  await page.goto(`${base}/#/add?tab=file`);
  await page.locator('main input[type=file]').first().setInputFiles({ name: `${name}.md`, mimeType: 'text/markdown', buffer: Buffer.from(markdown) });
  await page.locator('.result').waitFor();
  await page.getByRole('button', { name: 'Save & read' }).first().click();
  await page.waitForURL(/#\/read\//);
  await page.locator('article p').first().waitFor();
  return decodeURIComponent(page.url().split('#/read/')[1].split(/[?/]/)[0]);
}

export async function open(page: any, id: string, base = BASE) {
  // A blank page first, so that going to the address already shown loads it anew.
  await page.goto('about:blank');
  await page.goto(`${base}/#/read/${encodeURIComponent(id)}`);
  await page.locator('article p').first().waitFor();
}

const FILL = [
  'The street was quiet, the shops were open, and people walked slowly past the windows while the light changed over the roofs.',
  'Nobody was in a hurry, and the conversation drifted from the weather to the price of bread and back again without any conclusion.',
  'By evening the lamps came on one by one, and the whole town seemed to settle into a calm that lasted well past midnight.',
  'A cart went by with empty baskets, and the woman at the corner counted her coins twice before she closed the little wooden box.',
];
/** n ordinary paragraphs, each about 380 characters. */
export const filler = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `Paragraph ${tag}${i + 1} tells of an ordinary afternoon. ${FILL.join(' ').slice(0, 340)}.`).join('\n\n');

export const selectionBar = (page: any) => page.getByRole('toolbar', { name: 'Selection actions' });

/** Selects the words and picks an action, from the menu itself or under More. */
export async function act(page: any, words: string, name: string) {
  await select(page, words);
  const bar = selectionBar(page);
  await bar.waitFor();
  const direct = bar.getByRole('button', { name, exact: true });
  if (!(await direct.isVisible())) await bar.getByRole('button', { name: 'More', exact: true }).click();
  await direct.click();
}

export const sidePanel = (page: any) => page.getByRole('complementary', { name: 'Side panel' });

export async function ask(page: any, question: string) {
  await page.getByRole('textbox', { name: 'Your question' }).fill(question);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
}
