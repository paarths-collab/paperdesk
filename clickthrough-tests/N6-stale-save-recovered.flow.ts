import { flow, rows } from './helpers/harness.ts';
import { go, liveNotes, editor, saved, newNoteWith, rowTitles, status } from './helpers/batch-D.ts';
await flow('N6 a stale editor save makes a recovered note', async (f) => {
  const { context, page: a } = await f.reader();
  const id = await newNoteWith(f, a, ['Shared note N6', 'original line']);
  const b = await f.tab(context);
  await go(b, '#/notes/' + id);
  await editor(b).locator('p', { hasText: 'original line' }).click();
  await b.keyboard.press('End');
  await b.keyboard.type(' TAB-B-');
  let typing = true, typed = ' TAB-B-';
  const keep = (async () => { for (let i = 0; typing && i < 100; i++) { await b.keyboard.type('b'); typed += 'b'; await b.waitForTimeout(250); } })();
  try {
    await editor(a).locator('p', { hasText: 'original line' }).click();
    await a.keyboard.press('End');
    await a.keyboard.type(' FROM-A');
    await f.see('tab A: FROM-A is stored', true, async () => (await liveNotes(a)).some((n: any) => n.id === id && n.text.includes('FROM-A')));
    await saved(f, a, 'tab A shows Saved');
    f.note('stored while B was typing', (await liveNotes(a)).map((n: any) => [n.title, n.text]));
  } finally { typing = false; await keep; }
  await f.see('tab B says its edits are in a separate recovered note', true,
    () => b.getByText('This note changed in another tab or on another device. Your edits are saved in a separate recovered note.').isVisible());
  await saved(f, b, 'tab B shows Saved');
  await a.reload();
  await go(a, '#/notes');
  await f.see('two notes: the original and a Recovered one', ['Recovered: Shared note N6', 'Shared note N6'], async () => (await rowTitles(a)).sort());
  const all = await liveNotes(a);
  f.note('stored notes', all.map((n: any) => [n.title, n.text]));
  f.note('tab B typed', typed);
  await f.see('the original keeps FROM-A; the recovered one has all of tab B\'s words; neither overwritten', [2, true, false, true, false], async () => {
    const o = all.find((n: any) => n.id === id), r = all.find((n: any) => n.id !== id);
    return [all.length, o.text.includes('original line FROM-A'), o.text.includes('TAB-B-'), r.text.includes('original line' + typed), r.text.includes('FROM-A')];
  });
});
