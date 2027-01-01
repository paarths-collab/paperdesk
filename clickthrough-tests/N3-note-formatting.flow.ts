import { flow, rows } from './helpers/harness.ts';
import { go, liveNotes, editor, saved } from './helpers/batch-D.ts';
await flow('N3 headings, bold, italic, lists, check list, table and link are kept', async (f) => {
  const { page } = await f.reader();
  await go(page, '#/notes?new=1');
  await page.waitForURL(/#\/notes\/./);
  await editor(page).click();
  const bar = page.getByRole('toolbar', { name: 'Formatting' });
  const tool = (name: string) => bar.getByRole('button', { name, exact: true }).click();
  const type = (t: string) => page.keyboard.type(t);
  const enter = () => page.keyboard.press('Enter');
  await type('Formatting title N3'); await enter();
  await bar.getByRole('combobox', { name: 'Text style' }).selectOption({ label: 'Heading 2' });
  await editor(page).focus(); await type('Section heading'); await enter();
  await tool('Bold'); await type('boldwords'); await tool('Bold'); await type(' plain '); await tool('Italic'); await type('slanted'); await tool('Italic'); await enter();
  await tool('Bullet list'); await type('bullet one'); await enter(); await enter();
  await tool('Numbered list'); await type('number one'); await enter(); await enter();
  await tool('Check list'); await type('check one'); await enter(); await type('check two'); await enter(); await enter();
  const prose = editor(page);
  await f.see('heading, bold and italic appear', [['Section heading'], ['boldwords'], ['slanted']],
    async () => [await prose.locator('h2').allInnerTexts(), await prose.locator('strong').allInnerTexts(), await prose.locator('em').allInnerTexts()]);
  await prose.getByRole('checkbox').first().check();
  await f.see('both lists appear and the first check item is ticked', [['bullet one'], ['number one'], [true, false]],
    async () => [await prose.locator('ul:not([data-type=taskList]) li').allInnerTexts(), await prose.locator('ol li').allInnerTexts(), await prose.getByRole('checkbox').evaluateAll((a: HTMLInputElement[]) => a.map((x) => x.checked))]);
  await prose.locator('> p').last().click();
  await type('visit harbourlink');
  // Select the last word with the keyboard and link it (before the table, so the cursor is outside it).
  for (let i = 0; i < 'harbourlink'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await tool('Link');
  await page.getByRole('textbox', { name: 'Link address' }).fill('https://example.invalid/page');
  await page.getByRole('button', { name: 'Add link' }).click();
  // The link is still selected: wait for it, then collapse the selection before Enter, or Enter replaces the word.
  await prose.locator('a[href]').waitFor();
  await editor(page).focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => getSelection()!.isCollapsed);
  await page.keyboard.press('End'); await enter();
  await tool('Insert table');
  await type('cell A'); await page.keyboard.press('Tab'); await type('cell B');
  await f.see('a 3 by 3 table holds the cell text', [3, 9, true], async () => [await prose.locator('table tr').count(), await prose.locator('table th, table td').count(), /cell A[\s\S]*cell B/.test(await prose.locator('table').innerText())]);
  await f.see('the word is a link', [['harbourlink', 'https://example.invalid/page']], () => prose.locator('a[href]').evaluateAll((a: HTMLAnchorElement[]) => a.map((x) => [x.textContent, x.getAttribute('href')])));
  await saved(f, page);
  const marks = async () => {
    const n = (await liveNotes(page))[0], seen = new Set<string>(); let ticks: boolean[] = [];
    const walk = (x: any) => { if (!x) return; seen.add(x.type); for (const m of x.marks ?? []) seen.add(m.type); if (x.type === 'taskItem') ticks.push(!!x.attrs?.checked); (x.content ?? []).forEach(walk); };
    walk(n.doc);
    return [['heading', 'bold', 'italic', 'bulletList', 'orderedList', 'taskList', 'table', 'link'].filter((t) => !seen.has(t)), ticks, /cell B/.test(JSON.stringify(n.doc))];
  };
  await f.see('the stored doc holds every format (none missing), one tick, the table text', [[], [true, false], true], marks);
  await page.reload();
  await prose.locator('table').waitFor();
  await f.see('after reload every format, tick, table and link are there', [1, 1, 1, 1, 1, [true, false], 9, 1],
    async () => [await prose.locator('h2').count(), await prose.locator('strong').count(), await prose.locator('em').count(), await prose.locator('ul:not([data-type=taskList]) li').count(), await prose.locator('ol li').count(),
      await prose.getByRole('checkbox').evaluateAll((a: HTMLInputElement[]) => a.map((x) => x.checked)), await prose.locator('table th, table td').count(), await prose.locator('a[href="https://example.invalid/page"]').count()]);
  await f.see('the stored doc is unchanged after reload', [[], [true, false], true], marks);
});
