import { flow, rows } from './helpers/harness.ts';
import { readFileSync } from 'node:fs';
import { go, liveNotes, editor } from './helpers/batch-D.ts';
const MD = '# Imported harbour N5\n\nA short opening line.\n\n- rope\n- anchor\n\n- [ ] check the lamp\n- [x] fill the tank\n';
await flow('N5 imports Markdown and downloads the note as Markdown', async (f) => {
  const { context, page } = await f.reader();
  const outside: string[] = [], downloads: string[] = [];
  context.on('request', (r: any) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1') outside.push(u.host); });
  page.on('download', (d: any) => downloads.push(d.suggestedFilename()));
  await go(page, '#/notes');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import a Markdown file' }).click();
  await (await chooser).setFiles({ name: 'source-file.md', mimeType: 'text/markdown', buffer: Buffer.from(MD) });
  await f.see('Document imported', true, () => page.getByText('Document imported').isVisible());
  const p = editor(page);
  await f.see('the note opens with heading, list and check list', [['Imported harbour N5'], ['rope', 'anchor'], [false, true]],
    async () => [await p.locator('h1').allInnerTexts(), await p.locator('ul:not([data-type=taskList]) li').allInnerTexts(), await p.getByRole('checkbox').evaluateAll((a: HTMLInputElement[]) => a.map((x) => x.checked))]);
  await page.getByRole('button', { name: 'More for this note' }).click();
  const wait = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Download .md' }).click();
  const d = await wait;
  const text = readFileSync(await d.path(), 'utf8');
  f.note('downloaded name', d.suggestedFilename());
  f.note('downloaded text', text);
  await f.see('a .md file named after the title', true, async () => /^imported[-_ ]harbour[-_ ]n5\.md$/i.test(d.suggestedFilename()));
  await f.see('same heading, items and check boxes', [true, true, true, true, true],
    async () => [/^# Imported harbour N5$/m.test(text), /^[-*] rope$/m.test(text), /^[-*] anchor$/m.test(text), /^[-*] \[ \] check the lamp$/m.test(text), /^[-*] \[x\] fill the tank$/im.test(text)]);
  await page.reload();
  await p.locator('h1').waitFor();
  await f.see('exactly one imported note after a reload', [1, 'Imported harbour N5'], async () => { const n = await liveNotes(page); return [n.length, n[0]?.title]; });
  await f.see('one download, no request to an outside host', [1, []], async () => [downloads.length, outside]);
});
