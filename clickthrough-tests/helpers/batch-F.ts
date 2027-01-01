// Steps shared by batch F's flows. Only the normal interface is used.
import { readFileSync } from 'node:fs';
import { BASE, select } from './harness.ts';

export const go = async (page: any, hash: string, base = BASE) => { await page.goto(`${base}/${hash}`); await page.locator('main').first().waitFor(); };

/** Accepts every confirm() the page asks and remembers the words. */
export function confirms(page: any, said: string[] = []) {
  page.on('dialog', (d: any) => { said.push(d.message()); void d.accept(); });
  return said;
}

/** Adds a Markdown file through Add → Upload a file → Save & read. Returns the item id. */
export async function addItem(page: any, title: string, body: string, base = BASE) {
  await go(page, '#/add?tab=file', base);
  await page.locator('main input[type=file]').first().setInputFiles({ name: `${title}.md`, mimeType: 'text/markdown', buffer: Buffer.from(`# ${title}\n\n${body}`) });
  await page.getByRole('button', { name: 'Save & read' }).first().click();
  await page.waitForURL(/#\/read\//);
  await page.locator('article p').first().waitFor();
  return decodeURIComponent(page.url().split('#/read/')[1].split(/[?/]/)[0]) as string;
}

/** Selects the words in the open reader and presses Highlight. */
export async function highlight(page: any, words: string) {
  await select(page, words);
  await page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: 'Highlight' }).click();
}

const noteStatus = (page: any) => page.locator('.note-status');

/** Writes a new standalone note in one go and waits until it says it is saved. Returns its id. */
export async function newNote(page: any, text: string) {
  await go(page, '#/notes?new=1');
  const box = page.getByRole('textbox', { name: 'Note', exact: true });
  await box.click();
  await page.keyboard.insertText(text);
  await page.waitForURL(/#\/notes\/[^?]+/);
  await noteStatus(page).filter({ hasText: 'Saved' }).waitFor();
  return decodeURIComponent(page.url().split('#/notes/')[1].split('?')[0]) as string;
}

export async function deleteNote(page: any, id: string) {
  await go(page, `#/notes/${id}`);
  await page.getByRole('button', { name: 'More for this note' }).click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();
}

/** Removes an item from its row in the Library. */
export async function removeFromLibrary(page: any, title: string) {
  await go(page, '#/library');
  await page.getByRole('button', { name: `More actions for “${title}”` }).click();
  await page.getByRole('button', { name: 'Remove from library' }).click();
}

/** Presses a button and collects what the browser downloads until `count` files have come. */
export async function downloads(page: any, press: () => Promise<unknown>, count = 1, timeout = 60_000) {
  const got: any[] = [];
  const on = (d: any) => got.push(d);
  page.on('download', on);
  await press();
  const until = Date.now() + timeout;
  while (got.length < count && Date.now() < until) await page.waitForTimeout(100);
  await page.waitForTimeout(700);
  page.off('download', on);
  const files: { name: string; path: string; bytes: () => Buffer }[] = [];
  for (const d of got) { const path = await d.path(); files.push({ name: d.suggestedFilename(), path, bytes: () => readFileSync(path) }); }
  return files;
}

export async function exportEverything(page: any, count = 1, timeout = 60_000) {
  await go(page, '#/settings?section=backup');
  return downloads(page, () => page.getByRole('button', { name: 'Export everything (JSON)' }).click(), count, timeout);
}

/** Chooses a file for Import a backup (the button's hidden file field). */
export async function importBackup(page: any, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await go(page, '#/settings?section=backup');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import a backup' }).click();
  await (await chooser).setFiles(file);
}

/** Text of the toasts on screen. */
export const said = (page: any, text: string | RegExp) => page.getByText(text).first().isVisible();
