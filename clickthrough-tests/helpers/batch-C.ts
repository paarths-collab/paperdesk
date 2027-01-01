// Steps shared by batch C's flows (reading, highlights and notes). Only the normal interface is used to act.
import { BASE, rows, select } from './harness.ts';

const WORDS = ['harbour', 'orchard', 'meadow', 'lantern', 'bakery', 'station', 'garden', 'library', 'workshop', 'market', 'bridge', 'chapel'];
/** A paragraph that can be told from every other one by its first words. */
export const para = (tag: string, i: number) =>
  `Paragraph ${tag} ${i} walks past the ${WORDS[i % WORDS.length]} in an ordinary way. The street was quiet, the shops were open, and people moved slowly past the windows while the light changed over the roofs. Nobody was in a hurry, and the talk drifted from the weather to the price of bread and back again without reaching any conclusion worth repeating here.`;
export const paras = (tag: string, n: number) => Array.from({ length: n }, (_, i) => para(tag, i + 1)).join('\n\n');

/** Adds a Markdown item through Add → Upload a file and opens it in the reader. */
export async function addItem(page: any, name: string, text: string, ready: string) {
  await page.goto(`${BASE}/#/add?tab=file`);
  await page.locator('main input[type=file]').first().setInputFiles({ name: `${name}.md`, mimeType: 'text/markdown', buffer: Buffer.from(text) });
  await page.locator('.result').waitFor();
  await page.getByRole('button', { name: 'Save & read' }).first().click();
  await page.waitForURL(/#\/read\//);
  await page.locator('article', { hasText: ready }).waitFor();
  return decodeURIComponent(page.url().split('#/read/')[1].split(/[?/]/)[0]);
}

export async function openItem(page: any, id: string, ready: string) {
  await page.goto(`${BASE}/#/read/${encodeURIComponent(id)}`);
  await page.locator('article', { hasText: ready }).waitFor();
}

export const toolbar = (page: any) => page.getByRole('toolbar', { name: 'Selection actions' });

/** Selects words and presses a button of the selection menu. */
export async function onWords(page: any, words: string, button: string, more = false) {
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await page.waitForTimeout(300);
  await select(page, words);
  await toolbar(page).getByRole('button', { name: 'Highlight', exact: true }).waitFor();
  if (more) await toolbar(page).getByRole('button', { name: 'More', exact: true }).click();
  await toolbar(page).getByRole('button', { name: button, exact: true }).click();
}

/** The words painted in each highlight colour. */
export const painted = (page: any) => page.evaluate(() => {
  const out: Record<string, string[]> = {};
  for (const c of ['yellow', 'orange', 'coral', 'pink', 'purple', 'blue', 'cyan', 'mint', 'lime', 'slate']) {
    const h = (CSS as any).highlights.get(`kit-${c}`);
    const words = h ? [...h].map((r: Range) => r.toString()) : [];
    if (words.length) out[c] = words.sort();
  }
  return out;
});

/** Clicks the first line of some words in the text, as a reader taps a highlight. */
export async function tapWords(page: any, words: string) {
  const at = await page.evaluate((words: string) => {
    const walk = document.createTreeWalker(document.querySelector('article')!, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      const i = node.data.indexOf(words);
      if (i < 0) continue;
      node.parentElement!.scrollIntoView({ block: 'center' });
      const r = document.createRange();
      r.setStart(node, i); r.setEnd(node, i + words.length);
      const b = r.getClientRects()[0];
      return [b.left + b.width / 2, b.top + b.height / 2];
    }
    throw new Error(`Not in the text: ${words}`);
  }, words);
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await page.mouse.click(at[0], at[1]);
}

/** The reader's short message. */
export const said = (page: any) => page.evaluate(() => document.querySelector('.kit-toast')?.textContent ?? '');
export const says = (page: any, text: string) => async () => (await said(page)).includes(text);

export const highlights = async (page: any) => (await rows(page, 'highlights')).filter((h: any) => !h.deleted).sort((a: any, b: any) => a.start - b.start);
export const live = async (page: any, table: string) => (await rows(page, table)).filter((r: any) => !r.deleted);

/** The stored text and HTML of an item, wherever the app keeps them. */
export async function itemContent(page: any, id: string) {
  const doc = (await rows(page, 'docs')).find((d: any) => d.id === id);
  const big = (await rows(page, 'contents')).find((d: any) => d.id === id || d.docId === id);
  return JSON.stringify([doc?.html ?? null, doc?.text ?? null, big?.html ?? null, big?.text ?? null]);
}

/** Top of the paragraph that holds these words, in window pixels. */
export const topOf = (page: any, words: string) => page.evaluate((words: string) => {
  const p = [...document.querySelectorAll('article p')].find((e) => e.textContent!.includes(words));
  return p ? Math.round(p.getBoundingClientRect().top) : null;
}, words);
export const onScreen = (page: any, words: string) => async () => { const y = await topOf(page, words); return y !== null && y > -120 && y < 700; };

/** Scrolls with the mouse wheel, as a reader does, until the paragraph starts just above the reading line. */
export async function wheelTo(page: any, words: string, at = 64) {
  await page.mouse.move(400, 500);
  for (let i = 0; i < 80; i++) {
    const y = await topOf(page, words);
    if (y === null) throw new Error(`No paragraph with ${words}`);
    if (Math.abs(y - at) <= 8) return;
    await page.mouse.wheel(0, Math.max(-600, Math.min(600, y - at)));
    await page.waitForTimeout(80);
  }
}
