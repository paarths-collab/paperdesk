// Steps through Paperdesk's own screens shared by batch D (personal notes, practice and insights, actions).
import { BASE, rows } from './harness.ts';

export const go = (page: any, hash: string) => page.goto(`${BASE}/${hash}`);
export const liveNotes = async (page: any) => (await rows(page, 'notes')).filter((n: any) => !n.deleted);
export const liveRows = async (page: any, table: string) => (await rows(page, table)).filter((r: any) => !r.deleted);
export const editor = (page: any) => page.getByRole('textbox', { name: 'Note', exact: true });
export const status = async (page: any) => (await page.locator('.note-status').innerText()).trim();
export const saved = (f: any, page: any, what = 'the status shows Saved') => f.see(what, true, async () => /^Saved\b/.test(await status(page)));
export const noteIdOf = (page: any) => decodeURIComponent(page.url().split('#/notes/')[1]?.split('?')[0] ?? '');
export const noteRows = (page: any) => page.getByRole('region', { name: 'Your notes' }).getByRole('listitem');
export const rowTitles = (page: any) => page.locator('.note-row-title').allInnerTexts().then((a: string[]) => a.map((s) => s.trim()));

/** Notes → New note, then the lines typed with the keyboard. Returns the note id. */
export async function newNoteWith(f: any, page: any, lines: string[]) {
  await go(page, '#/notes');
  await page.getByRole('button', { name: 'New note', exact: true }).first().click();
  await page.waitForURL(/#\/notes\/./);
  await editor(page).click();
  for (let i = 0; i < lines.length; i++) { if (i) await page.keyboard.press('Enter'); await page.keyboard.type(lines[i]); }
  await saved(f, page, `note "${lines[0]}" is saved`);
  await f.see(`note "${lines[0]}" holds its lines in the database`, true, async () => { const n = (await liveNotes(page)).find((x: any) => x.title === lines[0]); return !!n && lines.every((l) => n.text.includes(l)); });
  return noteIdOf(page);
}

/** Add → Upload a file → Save & read. Returns the item id. */
export async function addDoc(page: any, name: string, text: string) {
  await go(page, '#/add?tab=file');
  await page.locator('main input[type=file]').first().setInputFiles({ name: `${name}.md`, mimeType: 'text/markdown', buffer: Buffer.from(text) });
  await page.locator('.result').waitFor();
  await page.getByRole('button', { name: 'Save & read' }).first().click();
  await page.waitForURL(/#\/read\//);
  await page.locator('article p').first().waitFor();
  return decodeURIComponent(page.url().split('#/read/')[1].split(/[?/]/)[0]);
}

const pad = (topic: string, n: number) => Array.from({ length: n }, (_, i) =>
  `Paragraph ${i + 1} about ${topic} describes how the ${topic} crew works through an ordinary day. They note the ${topic} readings, compare them with the week before, and talk over what changed. Small patterns matter more than single events, and the ${topic} record shows them over time.`).join('\n\n');

/** A headed item with one sentence of advice in each of three sections. */
export const advice = (title: string, topic = 'harbour') => [
  `# ${title}`,
  `## Morning watch`, `You should write down one ${topic} observation before breakfast.`, pad(topic, 4),
  `## Midday check`, `Try to check the ${topic} gauge at noon each day.`, pad(topic, 4),
  `## Evening log`, `Remember to review the ${topic} log before you sleep.`, pad(topic, 4),
].join('\n\n');

export const T0 = '2027-03-01T10:00:00Z';
export const at = (s: string) => new Date(s).getTime();

/** Practice → Write a flashcard yourself (or New flashcard), fill it and save. */
export async function writeCard(page: any, question: string, answer: string) {
  await go(page, '#/practice');
  await page.getByRole('button', { name: 'Write a flashcard yourself' }).click();
  const dialog = page.getByRole('dialog', { name: 'New flashcard' });
  await dialog.getByRole('textbox', { name: 'Question' }).fill(question);
  await dialog.getByRole('textbox', { name: 'Answer', exact: true }).fill(answer);
  await dialog.getByRole('button', { name: 'Save' }).click();
}

/** Jump the clock to a moment and open Practice afresh. */
export async function practiceAt(page: any, when: string) {
  await page.clock.setSystemTime(at(when));
  await go(page, '#/practice');
  await page.reload();
  await page.locator('main.practice:not([aria-busy="true"]) h2').first().waitFor();
}
export const dueToday = (page: any) => page.getByRole('heading', { name: /\d+ flashcards? today/ }).allInnerTexts();

/** Start, Show the answer; returns the label under Good. */
export async function askOne(page: any) {
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Show the answer' }).click();
  return goodLabel(page);
}
export const goodLabel = async (page: any) => (await page.getByRole('group', { name: 'How well did you know it?' }).getByRole('button', { name: /^Good/ }).locator('small').innerText()).trim();
export async function pressGood(page: any) {
  await page.waitForTimeout(450); // the app ignores a grade within 300 ms of showing the answer (double-tap guard)
  await page.getByRole('group', { name: 'How well did you know it?' }).getByRole('button', { name: /^Good/ }).click();
}

/** Switches AI off and waits for the saved settings to say so. Settings shows defaults for a moment after a reload,
 *  so the button is waited for, not read once. */
export async function aiOff(f: any, page: any) {
  await go(page, '#/settings?section=ai');
  const button = page.getByRole('button', { name: 'Use AI', exact: true });
  await button.click();
  await f.see('the saved settings say AI is off', false, async () => (await rows(page, 'settings')).find((r: any) => r.key === 'me')?.ai?.enabled);
  await page.reload();
  await f.see('Use AI reads off after a reload', true, async () => (await page.locator('button[aria-label="Use AI"][aria-pressed="false"]').count()) === 1);
}

/** Reading guide → a page of it. */
export async function guide(page: any, name: 'Focus' | 'Plan' | 'Report') {
  // The Guide button does nothing in the first moments after the text is drawn: let the reader finish setting up.
  await page.evaluate(() => new Promise((done) => requestIdleCallback(() => done(0))));
  const panel = page.getByRole('group', { name: 'Reading guide' });
  if (!(await panel.isVisible())) await page.getByRole('button', { name: 'Reading guide', exact: true }).first().click();
  await panel.getByRole('button', { name, exact: true }).click();
}
