// Goes through the core of Paperdesk in a real browser the way a reader would: from the first visit to the flashcard on the next day.
// Then it checks what only a browser can tell: that highlights stay on their words in every typeface and size, that a long book
// doesn't hold up a slow phone, and that every screen can be used with a screen reader and with a thumb.
//   npm run build && npm run test:browser
// Playwright isn't a dependency of this project. Without it (npm install --global playwright) the check is skipped.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { failedAt, findPlaywright, freePort, startServer, watch, withoutPlaywright } from './browser.mjs';

const PHONE = { width: 390, height: 844 }, DESK = { width: 1280, height: 860 };
const HABIT = `# The habit of noticing

Most days pass without being seen. We walk the same street for years and could not say what colour the doors are. Nothing is wrong with our eyes. They look, and the mind waves everything through.

This essay is about getting some of it back. It takes no talent and very little time. It does take a question, asked again and again, until asking it becomes a habit of its own.

## Why it fades

The mind saves **effort** wherever it can. What it has met a hundred times it no longer shows us, because it already knows what is there. That is a kindness on the way to work, and a loss everywhere else.

A small child has no such filter. Every beetle stops the walk. Grown people hurry the child along, and in time the child learns to hurry too. Noticing isn’t forgotten in one day. It is worn away.

- a street you take every morning
- a face you have known for years
- the first page of a book you love

## What helps

A question helps most. Ask what is different today, and the street comes back. The answer matters less than the asking, for the asking opens the eyes before there is anything to see.

Drawing helps as well, even drawing badly. A hand that has to follow the line of a roof finds out how little the eye had taken in. Five minutes with a pencil are worth an hour of looking.

> Attention is the rarest and purest form of generosity, somebody once wrote, and it costs nothing but the hurry.

Slowness helps, but only when it is chosen. Waiting for a late train doesn’t count. Walking to the station by the long way does.

## What it changes

People who practise this tell the same story. Nothing new happens to them, and yet their days grow longer. A week holds more, because more of it was there.

| Practice | Time |
| --- | --- |
| One question on the way to work | a minute |
| One drawing a week | five minutes |

Memory changes too. What was noticed is remembered, and what was only passed by is gone by evening. A day that left no trace feels, looking back, as if it had never been.

So the habit is small and the gain is large. Begin with one street, one question and one minute. Tomorrow, ask again.
`;
/** About 250,000 words in fifty chapters, the length of a very long novel. */
const longBook = () => {
  const words = 'the reader turned another page and found that every small idea led to a larger one because attention grows slowly when it is given room to rest among quiet sentences and patient words that carry meaning'.split(' ');
  let seed = 7;
  const pick = (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 8) % n;
  const sentence = () => { const line = Array.from({ length: 8 + pick(16) }, () => words[pick(words.length)]).join(' '); return line[0].toUpperCase() + line.slice(1) + '.'; };
  return Array.from({ length: 50 }, (_, c) => `Chapter ${c + 1}\n\n` + Array.from({ length: 63 }, () => Array.from({ length: 5 }, sentence).join(' ')).join('\n\n')).join('\n\n');
};

/** The rows of a table as the app stored them; `rows` are put into it first. (Only for looking behind the screen, and for settings that
 *  would take a hundred presses. Everything else goes through the app.) */
const table = (page, name, rows) => page.evaluate(async ({ name, rows }) => {
  const db = await new Promise((done, failed) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
  const store = db.transaction(name, rows ? 'readwrite' : 'readonly').objectStore(name);
  for (const row of rows ?? []) store.put(row);
  const all = await new Promise((done, failed) => { const r = store.getAll(); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
  db.close();
  return all.filter((row) => !row.deleted);
}, { name, rows });

/** Selects words of the article, as a long press and the two handles do on a phone. */
const select = (page, words) => page.evaluate((words) => {
  const walk = document.createTreeWalker(document.querySelector('article'), NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const at = node.data.indexOf(words);
    if (at < 0) continue;
    node.parentElement.scrollIntoView({ block: 'center' });
    getSelection().setBaseAndExtent(node, at, node, at + words.length);
    return;
  }
  throw new Error(`Not in the text: ${words}`);
}, words);

/** How far from the top of the window the paragraph with these first words is. */
const topOf = (page, start) => page.evaluate((start) => Math.round([...document.querySelectorAll('article p')].find((p) => p.textContent.startsWith(start)).getBoundingClientRect().top), start);
const bringTo = async (page, start, top) => {
  await page.evaluate(({ start, top }) => { const p = [...document.querySelectorAll('article p')].find((x) => x.textContent.startsWith(start)); scrollTo(0, p.getBoundingClientRect().top + scrollY - top); }, { start, top });
  await page.waitForTimeout(1200); // the place is saved when the page has come to rest
};
/** What is marked on the page, by the name of the mark. */
const marks = (page) => page.evaluate(() => Object.fromEntries([...CSS.highlights].map(([name, ranges]) => [name, [...ranges].map(String)]).filter(([, list]) => list.length)));

/** Tries again for a few seconds, for what the app does a moment later. */
async function until(run) {
  for (let i = 0; ; i++) try { return await run(); } catch (e) { if (i > 40) throw e; await new Promise((done) => setTimeout(done, 100)); }
}
const expectMark = (page, name, words) => until(async () => assert.match((await marks(page))[name]?.[0] ?? '(nothing)', words, name));

/** What is in the way of people who use a screen reader or a thumb, on the page as it is now: the rules of WCAG 2.2 AA (axe-core),
 *  buttons that are too small to hit, and a page wider than its window. */
const faults = (page) => page.evaluate(async () => {
  // A message that is just fading out has no colours of its own yet: look once nothing moves any more.
  const moving = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.playState === 'running');
  await Promise.race([Promise.allSettled(moving.map((a) => a.finished)), new Promise((r) => setTimeout(r, 2000))]);
  const found = [], { violations } = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] });
  for (const rule of violations) for (const node of rule.nodes) found.push(`${rule.id} at ${node.target.join(' ')}: ${(node.any[0] ?? node.all[0] ?? node.none[0])?.message ?? rule.help}`);
  if (matchMedia('(pointer: coarse)').matches) for (const e of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=switch], [role=tab]')) {
    const small = () => {
      const box = e.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, inWindow = (px, py) => px > 0 && py > 0 && px < innerWidth && py < innerHeight;
      if (!box.width || !box.height || !inWindow(x, y) || e.closest('article, [inert]') || (e.tagName === 'A' && getComputedStyle(e).display === 'inline')) return false;
      // A label or something around the button can make the target larger than the button: what matters is what a finger beside its middle hits.
      const hits = (px, py) => { const at = document.elementFromPoint(px, py); return !!at && (e.contains(at) || at.closest('label')?.control === e || (at.contains(e) && !!at.closest('label, button, a'))); };
      const reach = (dx, dy) => [-1, 1].reduce((all, way) => { let n = 0; while (n < 44 && (!inWindow(x + dx * way * (n + 1), y + dy * way * (n + 1)) || hits(x + dx * way * (n + 1), y + dy * way * (n + 1)))) n++; return all + n; }, 0);
      return hits(x, y) && (reach(1, 0) < 42 || reach(0, 1) < 42);
    };
    if (!small()) continue;
    // One that is half behind a bar at the edge of the window is measured again in the middle of it.
    const from = scrollY;
    e.scrollIntoView({ block: 'center', behavior: 'instant' });
    const still = small(), box = e.getBoundingClientRect();
    scrollTo({ top: from, behavior: 'instant' });
    if (still) found.push(`too small for a thumb (${Math.round(box.width)} × ${Math.round(box.height)} px): ${e.getAttribute('aria-label') ?? e.textContent.trim().slice(0, 40)}`);
  }
  const wider = document.documentElement.scrollWidth - innerWidth;
  if (wider > 0) found.push(`${wider} px wider than the window`);
  return found;
});

/** "What can I do with this?" from the highlights marked as something to do. */
async function openActSheet(page, press) {
  await page.locator('article p').first().waitFor();
  await page.keyboard.press('\\');
  await page.getByRole('tab', { name: /Highlights/ }).click();
  await press(/^Actionable/);
  await press('What can I do with this?');
  await page.getByRole('dialog', { name: 'What can I do with this?' }).locator('li').first().waitFor();
}

/** The AI, stood in for: a translation of as many paragraphs as were sent, or a short conversation. */
async function standInAi(page) {
  const talk = { title: 'Two lines', lines: ['This piece is about why attention wanders, and what can be done about it on a bad day.', 'I lose the thread all the time. Is that normal?', 'It happens to everyone.', 'So what should I try first?'].map((text, i) => ({ who: i % 2 ? 'B' : 'A', text, quote: '' })) };
  const answer = (body) => body.task === 'podcast' ? talk : { parts: Array.from({ length: JSON.stringify(body).match(/(?:\\n\\n|":")\[\d+\] /g).length }, () => 'नमस्ते') };
  await page.route('**/api/ai', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: [{ t: JSON.stringify(answer(r.request().postDataJSON())) }, { done: true, sources: [], model: 'Stand-in' }].map((o) => `data: ${JSON.stringify(o)}\n\n`).join('') }));
  const count = { used: 1, limit: 80 };
  await page.route('**/api/ai/usage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: true, day: '2026-01-01', quick: count, deeper: count, web: count, voice: count }) }));
}

/** A sound file that pauses as speech does: so many stretches of tone, each followed by quiet. */
function spokenLike(stretches, rate = 8000) {
  const each = rate * 2.5, data = Buffer.alloc(stretches * each * 2);
  for (let i = 0; i < stretches * each; i++) if (i % each < rate * 2) data.writeInt16LE(Math.round(9000 * Math.sin(i / 3)), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF'); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
async function check() {
  const chromium = await findPlaywright();
  if (!chromium) return withoutPlaywright('read in');
  const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  const port = await freePort(), base = `http://127.0.0.1:${port}`, stop = await startServer(port), problems = [];
  const step = async (name, run) => { try { const said = await run(); console.log(`  - ${name}${said ? ` (${said})` : ''}`); } catch (e) { throw failedAt(name, e, problems); } };
  let browser;
  try {
    browser = await chromium.launch();
    console.log(`Reading in Chromium ${browser.version()}:`);
    const visit = async (options) => {
      const context = await browser.newContext({ acceptDownloads: true, ...options }), page = watch(await context.newPage(), problems);
      const go = async (hash) => { await page.goto(`${base}/${hash}`); await page.locator('main, article p').first().waitFor(); };
      const press = (name, from = page) => from.getByRole('button', { name }).first().click();
      return { context, page, go, press };
    };
    const phone = await visit({ viewport: PHONE, hasTouch: true, isMobile: true }), { page, go, press } = phone;
    let item = '';

    await step('first visit: four questions set the app up', async () => {
      await go('');
      await page.getByRole('link', { name: 'Get started' }).click();
      await press('I lose focus'); await press('Next');
      await press(/^Easier letters/);
      // On a small phone, what can be switched off here is in sight above the button that goes on.
      await page.setViewportSize({ width: 375, height: 553 });
      const [lowest, goOn] = await page.evaluate(() => [Math.max(...[...document.querySelectorAll('.setup-aids button')].map((b) => b.getBoundingClientRect().bottom)), document.querySelector('.setup-foot .btn').getBoundingClientRect().top]);
      assert.ok(lowest > 0 && lowest <= goOn, `a switch ends at ${lowest} px, the button begins at ${goOn} px`);
      await page.setViewportSize(PHONE);
      await press('Next');
      await press('10 minutes a day');
      await page.getByRole('heading', { name: 'You’re all set' }).waitFor();
      await press('Add something to read');
    });
    await step('a file is brought in and opens the way the answers asked for', async () => {
      await page.getByRole('tab', { name: 'Upload a file' }).click();
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'habit.md', mimeType: 'text/markdown', buffer: Buffer.from(HABIT) });
      await page.locator('.result').waitFor();
      await go('#/inbox');
      await go('#/add'); // what isn't saved yet is still there
      await press('Save & read');
      await page.waitForURL(/#\/read\//);
      item = /#\/read\/([^?]+)/.exec(page.url())[1];
      await page.getByRole('heading', { name: 'What it changes' }).waitFor();
      assert.match(await page.locator('article p').first().evaluate((p) => getComputedStyle(p).fontFamily), /Atkinson/, 'the easier letters');
      assert.equal(await page.locator('article li').count(), 3);
      assert.equal(await page.locator('article td').count(), 4);
    });
    await step('the sentence one is on is marked and moves along', async () => {
      await expectMark(page, 'kit-guide', /^Most days pass/);
      await press('Next');
      await expectMark(page, 'kit-guide', /^We walk the same street/);
    });
    await step('one sentence at a time, and back to the same place', async () => {
      await press('Ways to read');
      await press(/^One sentence at a time/);
      const window = page.getByRole('dialog', { name: 'One sentence at a time' });
      await window.getByText('We walk the same street').waitFor();
      await press('Next', window); await press('Next', window);
      await window.getByText('They look, and the mind').waitFor();
      await press('Close one sentence at a time', window);
      await expectMark(page, 'kit-guide', /^They look, and the mind/);
    });
    await step('a highlight makes a flashcard; undo takes both away, redo brings them back', async () => {
      const kept = async () => [(await table(page, 'highlights')).length, (await table(page, 'cards')).length];
      await select(page, 'What it has met a hundred times it no longer shows us');
      await page.locator('.kit-toolbar [data-act="more"]').click();
      await press(/^Highlight New knowledge/);
      await until(async () => assert.deepEqual(await kept(), [1, 1]));
      await expectMark(page, 'kit-blue', /^What it has met a hundred times/);
      // What the colour did has its say, and the way back stays beside it.
      await page.locator('.kit-toast button', { hasText: 'Undo' }).waitFor();
      await page.keyboard.press('Control+z');
      await until(async () => assert.deepEqual(await kept(), [0, 0]));
      assert.equal((await marks(page))['kit-blue'], undefined);
      await page.keyboard.press('Control+Shift+z');
      await until(async () => assert.deepEqual(await kept(), [1, 1]));
    });
    await step('Home leads to the flashcards on a phone, also while none is due', async () => {
      await go('#/');
      // A post’s button stands beside its heart there, not in the corner where the AI button floats.
      await page.locator('.feed-body footer .feed-link').first().waitFor();
      await page.getByRole('link', { name: /^Flashcards.*next one tomorrow/ }).click();
      await page.getByRole('heading', { name: 'Nothing to do today' }).waitFor();
      await go(`#/read/${item}`);
    });
    await step('the place is kept, on a phone and on a wide window', async () => {
      for (const size of [PHONE, DESK, PHONE]) {
        await page.setViewportSize(size);
        await bringTo(page, 'Drawing helps as well', 120);
        await page.reload();
        await page.locator('article p').first().waitFor();
        await until(async () => assert.ok(Math.abs(await topOf(page, 'Drawing helps as well') - 120) < 60, `the paragraph is at ${await topOf(page, 'Drawing helps as well')} px instead of 120 (${size.width} px wide)`));
      }
    });
    await step('a phone turned on its side keeps its look and the place, and Tab takes nobody away', async () => {
      await bringTo(page, 'Drawing helps as well', 120);
      const saved = async () => (await table(page, 'positions'))[0].offset;
      await page.waitForTimeout(600);
      const was = await saved();
      for (const size of [{ width: PHONE.height, height: PHONE.width }, PHONE]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(1500);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.look), 'pocket');
        await until(async () => assert.ok((await topOf(page, 'Drawing helps as well')) < size.height, 'the words are still in sight'));
      }
      for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
      await page.waitForTimeout(600);
      assert.equal(await saved(), was);
      // One Tab, then the page moves with no key or touch (a guide, a screen reader): that is saved again.
      // Start on the fixed toolbar so the next Tab doesn't land at the bottom with no space to scroll.
      await page.locator('.top a.ibtn').focus();
      await bringTo(page, 'Drawing helps as well', 120);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(600);
      await page.evaluate(() => scrollBy(0, 300));
      await until(async () => assert.ok(await saved() > was, 'the place moves with the page'));
    });
    await step('highlights stay on their words in every typeface, size and look', async () => {
      const between = (id, color, from, to) => page.evaluate(({ id, color, from, to, item }) => {
        const text = document.querySelector('article').textContent, start = text.indexOf(from), end = text.indexOf(to, start) + to.length;
        return { id, docId: item, color, note: '', start, end, text: text.slice(start, end), prefix: text.slice(start - 32, start), suffix: text.slice(end, end + 32), section: '', created: 1, updatedAt: 1, deleted: false };
      }, { id, color, from, to, item });
      // Across bold words, across items of a list, and from one paragraph into the next.
      const rows = [await between('a', 'yellow', 'The mind saves', 'wherever it can'), await between('b', 'mint', 'a face you', 'first page'), await between('c', 'coral', 'had taken in', 'rarest')];
      await table(page, 'highlights', rows);
      const mine = (await table(page, 'highlights')).map((h) => h.text), [settings] = await table(page, 'settings');
      const look = (change) => ({ ...settings, ...change, comfort: { ...settings.comfort, ...change.comfort }, updatedAt: Date.now() });
      const looks = [
        ...['pocket', 'studio'].flatMap((look) => ['spectral', 'sourceserif', 'literata', 'fraunces', 'sans', 'atkinson', 'lexend', 'dyslexic'].map((name) => [`${name}, ${look}`, { look, font: { pocket: name, studio: name } }])),
        ['smallest', { size: 15, width: 'wide', leading: 'tight' }], ['largest', { size: 36, width: 'narrow', leading: 'loose' }],
        ['much room between letters and words', { comfort: { letter: 0.12, word: 0.4, para: 'loose' } }], ['even edges, dark', { justify: true, mode: 'dark' }],
        ['largest on a phone', { size: 36, font: { pocket: 'dyslexic', studio: 'dyslexic' } }, PHONE], ['a tablet', {}, { width: 820, height: 1180 }],
      ];
      for (const [name, change, size = DESK] of looks) {
        await table(page, 'settings', [look(change)]);
        await page.setViewportSize(size);
        await page.reload();
        await page.locator('article p').first().waitFor();
        await until(async () => {
          const seen = await page.evaluate(() => {
            const box = document.querySelector('article').getBoundingClientRect(), within = (r) => [...r.getClientRects()].every((k) => k.width < 2 || (k.left >= box.left - 40 && k.right <= box.right + 40));
            return { marks: [...CSS.highlights.values()].flatMap((list) => [...list]).filter(within).map(String), wider: document.documentElement.scrollWidth - innerWidth };
          });
          const bare = (words) => words.replace(/\s+/g, '');
          for (const words of mine) assert.ok(seen.marks.some((m) => bare(m) === bare(words)), `“${words.slice(0, 40)}…” isn’t marked (${name})`);
          assert.ok(seen.wider <= 0, `the page is ${seen.wider} px wider than the window (${name})`);
        });
      }
      await table(page, 'settings', [{ ...settings, updatedAt: Date.now() }]);
      await page.setViewportSize(PHONE);
      return `${looks.length} looks`;
    });
    await step('a larger text is still there after loading again', async () => {
      const size = () => page.locator('article p').first().evaluate((p) => parseFloat(getComputedStyle(p).fontSize));
      await page.reload();
      await page.locator('article p').first().waitFor();
      const before = await size();
      await page.keyboard.press('t');
      await press('Larger');
      await until(async () => assert.ok(await size() > before, 'the text is larger'));
      await page.keyboard.press('Escape');
      const larger = await size();
      await page.reload();
      await page.locator('article p').first().waitFor();
      await until(async () => assert.equal(await size(), larger));
    });
    await step('the keyboard is seen on the reader’s buttons', async () => {
      await go(`#/read/${item}`);
      await page.locator('article p').first().waitFor();
      const seen = [];
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Tab');
        seen.push(await page.evaluate(() => { const e = document.activeElement; return [e.getAttribute('aria-label') ?? e.textContent, getComputedStyle(e).outlineStyle]; }));
      }
      assert.deepEqual(seen.filter(([, ring]) => ring === 'none'), []);
    });
    await step('listening marks the word being said', async () => {
      // (Without a voice, as here, the words are marked one by one at a steady pace.)
      await press('Listen');
      await expectMark(page, 'kit-word', /\S/);
      await press(/^Pause$/);
    });
    await step('a recording of one’s own is added, read with, and removed', async () => {
      await go(`#/item/${item}`);
      await page.getByText('Recording', { exact: true }).click();
      await page.locator('.ab-panel input[type=file]').setInputFiles({ name: 'habit.wav', mimeType: 'audio/wav', buffer: spokenLike(40) });
      await page.getByRole('button', { name: 'Remove the recording' }).waitFor();
      await page.evaluate(axe);
      assert.deepEqual(await faults(page), []);
      await go(`#/read/${item}`);
      await press('Listen');
      // Where its sentences are has been worked out from the pauses, and kept.
      for (let i = 0; i < 50 && !(await table(page, 'kept')).some((k) => k.kind === 'audio' && k.key.startsWith('part:')); i++) await page.waitForTimeout(100);
      assert.ok((await table(page, 'kept')).some((k) => k.kind === 'audio' && k.key.startsWith('part:') && k.data.spans.length > 3));
      await press('Stop listening');
      await go(`#/item/${item}`);
      await page.getByText('Recording', { exact: true }).click();
      page.once('dialog', (d) => void d.accept());
      await press('Remove the recording');
      await page.getByRole('button', { name: 'Add a recording' }).waitFor();
    });
    await step('without AI, two people talking gives way to reading it aloud', async () => {
      await go(`#/read/${item}?do=podcast`);
      await page.getByRole('button', { name: 'Listen to it read aloud' }).waitFor();
      await page.keyboard.press('Escape');
    });
    await step('something is opened beside the text, and what is marked there is kept with it', async () => {
      await page.setViewportSize(DESK);
      await go(`#/read/${item}`);
      await page.locator('.s-more > button, .p-more > button').click();
      await page.getByRole('menuitem', { name: /^Open (beside|and come back)…$/ }).click();
      await page.getByRole('button', { name: 'My note on this' }).click();
      await page.locator('.bs .ProseMirror').waitFor();
      await go(`#/read/${item}?beside=i%3A${item}`);
      const words = page.locator('.bs .article-body p').first();
      await words.waitFor();
      assert.equal(await page.locator('.bs .article-body h2').first().evaluate((e) => getComputedStyle(e).fontWeight), '600', 'a heading beside looks like one');
      // A selection dragged from one side over the line or into the other keeps to its own side.
      const start = await words.boundingBox(), line = await page.locator('.bs-divider').boundingBox();
      for (const x of [line.x + line.width / 2, start.x - 300]) {
        await page.mouse.move(start.x + 60, start.y + 10);
        await page.mouse.down();
        await page.mouse.move(x, start.y + 200, { steps: 12 });
        await page.mouse.up();
        const picked = await page.evaluate(() => getSelection().toString().length);
        assert.ok(picked < 1500, `${picked} letters are selected`);
        await page.evaluate(() => getSelection().removeAllRanges());
      }
      // The side panel takes its own room and covers none of the text beside.
      await press(/Side panel/);
      await page.locator('.rp-host:not([inert])').waitFor();
      await until(async () => assert.ok(await page.evaluate(() => { const side = document.querySelector('.bs').getBoundingClientRect(), panel = document.querySelector('.rp-host').getBoundingClientRect(); return side.right <= panel.left + 1 || side.bottom <= panel.top + 1; }), 'the panel lies beside the two texts'));
      await press('Close panel');
      // A click near the right edge of the left text turns its page.
      await page.evaluate(() => localStorage.setItem('paperdesk:turn', 'pages'));
      await page.reload();
      await words.waitFor();
      const foot = page.locator('.turn-foot p');
      await foot.waitFor();
      await page.waitForTimeout(1500); // back to where one stopped
      await page.keyboard.press('Home');
      await page.waitForTimeout(800);
      const first = await foot.innerText();
      await page.mouse.click((await page.locator('.bs').boundingBox()).x - 12, DESK.height / 2);
      await until(async () => assert.notEqual(await foot.innerText(), first));
      await page.evaluate(() => localStorage.removeItem('paperdesk:turn'));
      await page.reload();
      await words.waitFor();
      const had = (await table(page, 'highlights')).map((h) => h.id), before = had.length;
      await words.selectText();
      await page.locator('.bs-swatch').first().click();
      for (let i = 0; i < 50 && (await table(page, 'highlights')).length === before; i++) await page.waitForTimeout(100);
      const made = (await table(page, 'highlights')).find((h) => !had.includes(h.id));
      assert.equal((await table(page, 'highlights')).length, before + 1);
      assert.equal(made.docId, item);
      // Undo takes away what was marked on the side, not what was marked before it.
      await table(page, 'highlights', [{ ...made, id: 'before', text: 'before', updatedAt: Date.now() }]);
      await press('Undo');
      await until(async () => assert.deepEqual((await table(page, 'highlights')).filter((h) => h.id === 'before' || h.id === made.id).map((h) => h.id), ['before']));
      await table(page, 'highlights', [{ ...made, id: 'before', deleted: true, updatedAt: Date.now() }]);
      await page.locator('.bs-head').getByRole('button', { name: 'Close' }).click();
      await page.locator('.bs').waitFor({ state: 'detached' });
      // The same address on a phone shows one text, with the other a press away.
      await page.setViewportSize(PHONE);
      await go(`#/read/${item}?beside=n%3A`);
      await page.getByRole('button', { name: 'Open it' }).waitFor();
      await page.getByRole('button', { name: 'Dismiss' }).click();
      await table(page, 'highlights', [{ ...made, deleted: true, updatedAt: Date.now() }]);
    });
    await step('a search finds words in a text, and a note is written', async () => {
      await go('#/explore?q=beetle');
      await page.locator('a[data-hit]').filter({ hasText: 'Every beetle stops the walk' }).first().waitFor();
      await go('#/notes?new=1');
      await page.getByRole('textbox', { name: 'Note' }).pressSequentially('Ask what is different.');
      await until(async () => assert.equal((await table(page, 'notes'))[0]?.text, 'Ask what is different.'));
      // With a tag on the note, a finger on the words still reaches the words, not the button that takes the tag off.
      await page.locator('.note-tag-new').click();
      await page.locator('.note-tag-add input').fill('walks');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Remove the tag walks' }).waitFor();
      await page.getByRole('textbox', { name: 'Note' }).getByText('Ask what is different.').tap({ timeout: 5000 });
      assert.deepEqual((await table(page, 'notes'))[0].tags, ['walks']);
    });
    await step('a question to the library finds where one read about it, without AI', async () => {
      await go('#/explore?ask=What+have+I+read+about+the+beetle%3F');
      await press(/^(Find the passages|Only find the passages)$/);
      const passage = page.locator('.ask-items a.xp-passage').filter({ hasText: /beetle/i }).first();
      await passage.waitFor();
      assert.match(await passage.getAttribute('href'), new RegExp(`^#/read/${item}[?](at|h)=`));
    });
    await step('everything goes into one file, and an empty browser has it all back', async () => {
      await go('#/settings?section=backup');
      const [file] = await Promise.all([page.waitForEvent('download'), press('Export everything (JSON)')]), backup = await readFile(await file.path(), 'utf8');
      const other = await visit({ viewport: DESK, serviceWorkers: 'block' }); // (so that the next step can hold a file back)
      await other.context.clock.install({ time: Date.now() + 26 * 3_600_000 }); // the next day
      await other.go('#/settings?section=backup');
      await other.page.locator('input[type=file]').first().setInputFiles({ name: 'paperdesk.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
      for (const name of ['docs', 'highlights', 'cards', 'positions']) {
        const kept = await table(page, name);
        await until(async () => assert.deepEqual((await table(other.page, name)).map((r) => r.id ?? r.docId).sort(), kept.map((r) => r.id ?? r.docId).sort(), name));
      }
      const words = async (page) => (await table(page, 'notes')).map((n) => n.text).sort(), size = async (page) => (await table(page, 'settings'))[0]?.size;
      await until(async () => assert.deepEqual(await words(other.page), await words(page), 'notes'));
      await until(async () => assert.equal(await size(other.page), await size(page), 'settings'));
      await other.go(`#/read/${item}`);
      await expectMark(other.page, 'kit-blue', /^What it has met a hundred times/);
      phone.other = other;
    });
    await step('the notepad holds the cursor until its editor has come, and keeps every letter typed from then on', async () => {
      const { page, press } = phone.other;
      await page.route(/\/assets\/NotesEditor-/, async (route) => { await new Promise((done) => setTimeout(done, 3000)); await route.continue(); });
      await page.reload(); // (the editor may have come already)
      await press(/^Side panel$/);
      await page.getByPlaceholder('Opening your notepad…').click();
      await page.keyboard.type('tof'); // keys that work the page, outside the notepad
      await page.getByRole('textbox', { name: 'Note', exact: true }).waitFor();
      await page.keyboard.type('Look closer', { delay: 20 });
      await until(async () => assert.ok((await table(page, 'notes')).some((n) => n.text === 'Look closer'), 'the words are kept'));
      await page.locator('.rp').getByRole('button', { name: /^Close/ }).click();
    });
    await step('something removed by mistake comes back with Undo', async () => {
      const { page, go, press } = phone.other;
      await go(`#/item/${item}?tab=edit`);
      page.once('dialog', (asked) => asked.accept());
      await press('Remove from library');
      await press('Undo');
      await until(async () => assert.equal((await table(page, 'docs')).find((d) => d.id === item).deleted, false));
    });
    await step('the flashcard is asked the next day', async () => {
      const { page, go, press } = phone.other;
      await go('#/practice');
      await page.getByRole('heading', { name: '1 flashcard today' }).waitFor();
      await press('Start');
      await press('Show the answer');
      await page.waitForTimeout(600); // a double tap on “Show the answer” is not an answer yet
      await press(/^Good/);
      await page.getByRole('heading', { name: /^Done\./ }).waitFor();
      const [card] = await table(page, 'cards');
      assert.equal(card.reviews, 1);
      assert.ok(card.due > await page.evaluate(() => Date.now()) + 12 * 3_600_000, 'a card answered “Good” waits until another day');
      await go('#/');
      await go('#/practice');
      await page.locator('main h1').first().waitFor();
      assert.equal(await page.getByRole('heading', { name: '1 flashcard today' }).count(), 0);
    });
    await step('it can be explained back in one’s own words, without AI', async () => {
      const { page, go, press } = phone.other;
      await go(`#/read/${item}`);
      await page.locator('article p').first().waitFor();
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(600);
      await press('Reading help');
      await press(/I’m bored/);
      await press(/Explain it back/);
      await page.getByRole('textbox', { name: 'Your explanation' }).fill('It was about reading and keeping your place.');
      await press('Close explain it back'); // closed half-way: the words are there on coming back
      await press('Reading help');
      await press(/I’m bored/);
      await press(/Explain it back/);
      assert.equal(await page.getByRole('textbox', { name: 'Your explanation' }).inputValue(), 'It was about reading and keeping your place.');
      await press('How did I do?');
      await page.getByRole('heading', { name: 'Was this in what you said?' }).waitFor();
      await until(async () => assert.ok((await table(page, 'kept')).some((k) => k.kind === 'recall-note' && k.data.text.startsWith('It was about'))));
      await press('Close explain it back');
    });
    await step('something marked as worth doing becomes an action, with its way back to the words', async () => {
      await go(`#/read/${item}`);
      await openActSheet(page, press);
      const sheet = page.getByRole('dialog', { name: 'What can I do with this?' });
      await press('Make this an action', sheet);
      await sheet.getByRole('textbox', { name: 'What will you do?' }).fill('Look again at a face I know');
      await page.keyboard.press('Escape'); // words of one's own are asked about first, and the answer here is no
      assert.equal(await sheet.getByRole('textbox', { name: 'What will you do?' }).inputValue(), 'Look again at a face I know');
      await press('Add', sheet);
      await sheet.getByText('In your actions').waitFor();
      await go('#/actions');
      await page.getByRole('checkbox', { name: 'Look again at a face I know' }).check();
      await until(async () => assert.equal((await table(page, 'tasks'))[0]?.done, true));
      assert.match(await page.locator('a.act-from').first().getAttribute('href'), new RegExp(`#/read/${item}\\?h=`));
    });
    await step('it says what it is about before reading, and its main points after, without AI', async () => {
      await go(`#/read/${item}?do=overview`);
      const before = page.getByRole('dialog', { name: 'What is this about?' });
      await before.getByRole('heading', { name: 'How it begins' }).waitFor();
      await press(/^(Start|Continue) reading$/, before);
      await page.keyboard.press('p');
      const after = page.getByRole('dialog', { name: 'Main points' });
      await press('Everything so far', after);
      await page.getByRole('dialog', { name: 'The story so far' }).waitFor();
      await page.keyboard.press('Escape');
    });
    await step('a Hindi PDF comes in with its words whole, and the file itself can be opened', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true }), words = 'नदी के किनारे हर दिन धूप में नाव और चिट्ठी।';
      const printer = await context.newPage();
      const long = 'Slowly the barge came down the river with its load of salt and timber, and everyone on the bank stopped to watch it pass under the old stone bridge before going back to work.';
      await printer.setContent(`<meta charset="utf-8"><p>${words}</p><p>${long}</p>`);
      const pdf = await printer.pdf();
      await printer.close();
      await go('#/add?tab=pdf');
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'river.pdf', mimeType: 'application/pdf', buffer: pdf });
      await press('Save & read');
      await page.waitForURL(/#\/read\//);
      assert.equal((await page.locator('article p').first().innerText()).trim(), words);
      await press('More');
      // The menu has one way to the original; the file itself is opened from there.
      assert.equal(await page.getByRole('menuitem', { name: 'Open the original file' }).count(), 0);
      await page.getByRole('menuitem', { name: 'Original pages' }).click();
      await page.locator('.pg-text span').first().waitFor();
      await page.locator('.pg-bar summary', { hasText: 'More' }).click();
      await page.getByRole('button', { name: 'Open the original file' }).waitFor();
      await page.locator('.pg-bar summary', { hasText: 'More' }).click();
      // More than a line or two, selected on the page: all of it is highlighted, and that can be taken back.
      await page.evaluate(() => {
        const spans = [...document.querySelectorAll('.pg-text span')].filter((s) => s.firstChild?.nodeType === 3), from = spans.find((s) => s.textContent.startsWith('Slowly')), last = spans.at(-1).firstChild;
        getSelection().setBaseAndExtent(from.firstChild, 0, last, last.length);
        document.querySelector('.pg-room').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      });
      await page.locator('.pg-pick').getByRole('button', { name: 'Highlight' }).click();
      await until(async () => assert.equal((await table(page, 'highlights'))[0]?.text.replace(/\s+/g, ' '), long.slice(0, -1))); // up to the last word
      await press('Undo');
      await until(async () => assert.equal((await table(page, 'highlights')).length, 0));
      await press('Text', page.locator('.pg-full'));
      await context.close();
    });
    await step('pages are turned, and a footnote opens where one is', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true });
      await page.addInitScript(axe);
      const note = 'Counted by hand, one autumn.', paragraphs = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i + 1}. ${'The orchard is walked slowly, and every apple is looked at. '.repeat(3)}${i ? '' : '<sup><a href="#n1">1</a></sup>'}</p>`);
      await go('#/add?tab=pdf');
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'orchard.html', mimeType: 'text/html', buffer: Buffer.from(`<title>Orchard</title><article><h1>Orchard</h1>${paragraphs.join('')}<ol><li id="n1">${note}</li></ol></article>`) });
      await press('Save & read');
      await page.getByRole('link', { name: 'Note 1' }).click();
      const sheet = page.getByRole('dialog', { name: 'Note 1' });
      assert.equal((await sheet.locator('.fn-words').innerText()).trim(), note);
      assert.deepEqual(await faults(page), []);
      await press('Back', sheet);
      await page.evaluate(() => localStorage.setItem('paperdesk:turn', 'pages'));
      await page.reload();
      const foot = page.locator('.turn-foot p');
      await foot.waitFor();
      const first = await foot.innerText();
      await page.mouse.click(PHONE.width - 12, PHONE.height / 2);
      await until(async () => assert.notEqual(await foot.innerText(), first));
      await page.mouse.click(12, PHONE.height / 2);
      await until(async () => assert.equal(await foot.innerText(), first));
      assert.deepEqual(await faults(page), []);
      // The player takes room at the foot: the page number stays above it.
      await press('Listen');
      await page.locator('.rd-pocket .ln-phone').waitFor();
      await until(async () => assert.ok((await foot.boundingBox()).y + (await foot.boundingBox()).height <= (await page.locator('.rd-pocket .dock').boundingBox()).y, 'the page number is behind the player'));
      await context.close();
    });
    await step('turned pages keep up with jumps, and a drag or End stays with the words', async () => {
      const { context, page, go, press } = await visit({ viewport: DESK });
      const words = (n) => `Paragraph ${n}. ${'The orchard is walked slowly, and every apple is looked at. '.repeat(4)}`;
      const part = (from) => Array.from({ length: 12 }, (_, i) => `<p>${words(from + i)}${from + i === 1 ? '<sup><a href="#n1">1</a></sup>' : ''}</p>`).join('');
      await page.addInitScript(() => localStorage.setItem('paperdesk:turn', 'pages'));
      await go('#/add?tab=pdf');
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'walk.html', mimeType: 'text/html', buffer: Buffer.from(`<title>The walk</title><article><h1>The walk</h1><h2>Spring</h2>${part(1)}<h2>Summer</h2>${part(13)}<h2>Autumn</h2>${part(25)}<h2>Notes</h2><ol><li id="n1">Counted by hand, one autumn.</li></ol></article>`) });
      await press('Save & read');
      const foot = page.locator('.turn-foot p');
      await foot.waitFor();
      /** Is it on the page, between the two covers, once everything has come to rest? */
      const onPage = async (selector, text) => {
        await page.waitForTimeout(800);
        const at = await page.evaluate(({ selector, text }) => {
          const e = [...document.querySelectorAll(selector)].find((x) => x.textContent.startsWith(text)), b = e.getBoundingClientRect(), foot = document.querySelector('.turn-foot').getBoundingClientRect().top;
          return [Math.round(b.top), Math.round(foot)];
        }, { selector, text });
        assert.ok(at[0] >= 0 && at[0] < at[1], `“${text}” is at ${at[0]} px, the page ends at ${at[1]} px`);
      };
      await onPage('.rd h1', 'The walk'); // opening something new begins at its title
      await page.keyboard.press('Shift+J');
      await onPage('article h2', 'Summer');
      await press(/^Contents/);
      await page.getByRole('button', { name: /^Autumn/ }).first().click();
      await page.keyboard.press('Escape');
      await onPage('article h2', 'Autumn');
      await page.keyboard.press('Home');
      await onPage('.rd h1', 'The walk');
      await page.getByRole('link', { name: 'Note 1' }).click();
      await press('Go there', page.getByRole('dialog', { name: 'Note 1' }));
      await onPage('article li', 'Counted by hand');
      await page.keyboard.press('End');
      await onPage('article li', 'Counted by hand');
      assert.ok((await table(page, 'positions'))[0].progress < 1.001);
      await page.keyboard.press('Home');
      await onPage('.rd h1', 'The walk');
      // A selection dragged down onto the page number ends with the page, not with the book.
      const from = await page.locator('article p').first().boundingBox(), end = await foot.boundingBox();
      await page.mouse.move(from.x + 40, from.y + 10);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 12 });
      await page.mouse.up();
      const picked = await page.evaluate(() => getSelection().toString().length);
      assert.ok(picked < 4000, `${picked} letters are selected`);
      await page.evaluate(() => getSelection().removeAllRanges());
      // The button that leaves focus covers no words.
      await page.keyboard.press('f');
      await page.locator('.focus-exit').waitFor();
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(800);
      assert.ok(await page.evaluate(() => document.querySelector('.turn-top').getBoundingClientRect().bottom >= document.querySelector('.focus-exit').getBoundingClientRect().bottom), 'the page begins under “Exit focus”');
      await page.keyboard.press('f');
      // The mark of dynamic highlighting goes over to the new page.
      await page.keyboard.press('Home');
      await page.waitForTimeout(800);
      await page.keyboard.press('g');
      await until(async () => assert.ok((await marks(page))['kit-guide']));
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await until(async () => assert.ok(await page.evaluate(() => { const b = [...CSS.highlights.get('kit-guide')][0].getBoundingClientRect(); return b.top >= 0 && b.bottom <= document.querySelector('.turn-foot').getBoundingClientRect().top; }), 'the marked words are on the page'));
      await context.close();
    });
    await step('a book of 250,000 words doesn’t hold up a slow phone', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true });
      await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await go('#/add?tab=pdf');
      const timed = async (run) => { const from = Date.now(); await run(); return Date.now() - from; };
      /** The longest time the page didn't answer while something was done. */
      const blocked = async (run) => {
        await page.evaluate(() => { window.blocks = [0]; window.watcher = new PerformanceObserver((list) => list.getEntries().forEach((e) => window.blocks.push(e.duration))); window.watcher.observe({ entryTypes: ['longtask'] }); });
        await run();
        await page.waitForTimeout(300);
        return page.evaluate(() => { window.watcher.disconnect(); return Math.round(Math.max(...window.blocks)); });
      };
      const book = longBook(), count = (text) => text.trim().split(/\s+/).length;
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'long.txt', mimeType: 'text/plain', buffer: Buffer.from(book) });
      const brought = await timed(async () => {
        await page.getByRole('button', { name: 'Save & read' }).click({ timeout: 60_000 });
        await page.waitForURL(/#\/read\//);
        await page.locator('article p').first().waitFor({ timeout: 60_000 });
      });
      await page.waitForTimeout(2000);
      const scrolling = await blocked(() => page.evaluate(async () => { for (let i = 0; i < 60; i++) { scrollBy(0, 400); await new Promise(requestAnimationFrame); } }));
      // A finger that comes down on the top bar while it slides away: the bar stays where it is, and the menu opens.
      const barTop = () => page.evaluate(() => Math.round(document.querySelector('.rd .top').getBoundingClientRect().top));
      await page.evaluate(() => scrollBy(0, -400));
      await until(async () => assert.equal(await barTop(), 0));
      await page.evaluate(() => scrollBy(0, 400));
      await until(async () => assert.ok(await page.evaluate(() => { const slide = document.querySelector('.rd .top').getAnimations()[0]; if (!slide) return false; slide.pause(); slide.currentTime = 100; return true; })));
      const under = await barTop(), button = await page.locator('.rd .top [aria-label="More"]').boundingBox();
      await page.mouse.move(button.x + button.width / 2, button.y + button.height - 2);
      await page.mouse.down();
      assert.equal(await barTop(), under, 'the bar moved under the finger');
      await page.mouse.up();
      await page.getByRole('menuitem', { name: 'Contents' }).waitFor();
      await page.keyboard.press('Escape');
      let jumped = 0;
      // Scrolling up a little brings the bar back.
      await page.evaluate(() => scrollBy(0, -40));
      await until(async () => assert.equal(await barTop(), 0));
      const jumping = await blocked(async () => {
        await press('More');
        await page.getByRole('menuitem', { name: 'Contents' }).click();
        jumped = await timed(async () => { await page.getByRole('button', { name: /^Chapter 40\b/ }).click(); await until(async () => assert.ok(await page.evaluate(() => { const h = [...document.querySelectorAll('article h2')].find((x) => x.textContent === 'Chapter 40'); return h && Math.abs(h.getBoundingClientRect().top) < 400; }), 'chapter 40 is there')); });
      });
      const words = await page.evaluate(() => [...document.querySelectorAll('article h2, article p')].reduce((n, el) => n + el.textContent.trim().split(/\s+/).length, 0));
      assert.equal(words, count(book), 'every word of the file is there');
      // Generous limits: this has to pass on a busy computer as well.
      assert.ok(brought < 40_000, `${brought} ms until it could be read`);
      assert.ok(scrolling < 700, `${scrolling} ms without an answer while scrolling`);
      assert.ok(jumping < 1500 && jumped < 5000, `${jumped} ms to chapter 40, ${jumping} ms of them without an answer`);
      await context.close();
      return `ready after ${(brought / 1000).toFixed(1)} s, never without an answer for more than ${Math.max(scrolling, jumping)} ms`;
    });
    await step('what was read is under Insights, and a day takes a note', async () => {
      const start = Date.now() - 3_600_000; // ten minutes of reading, which the steps above were too quick to add up to
      await table(page, 'sessions', [{ id: 'e2e', kind: 'read', docId: item, start, end: start + 600_000, ms: 600_000, words: 900, from: 0, to: 0, modes: [], mood: '', goalMinutes: 0, asked: 0, right: 0, understood: 4, updatedAt: start, deleted: false }]);
      await go('#/insights');
      await page.reload();
      await page.getByRole('heading', { name: 'The year' }).waitFor();
      await page.getByRole('link', { name: 'Open this day' }).click();
      await page.getByRole('textbox', { name: 'Anything to remember about today?' }).fill('Read by the window.');
      await page.getByText('Saved to your notes').waitFor();
      assert.match((await table(page, 'notes')).find((n) => n.id.startsWith('day:'))?.text ?? '', /\nRead by the window\.$/);
    });
    await step('what is asked of the AI is answered where one can see it', async () => {
      const answer = 'Read a little at a time, and stop to say what you have read. '.repeat(8) + 'That is the way [p1].\n\n1. One\n- a\n2. Two\n\n| a | b |\n|---|---|\n| c | d |', counts = { used: 0, limit: 80 };
      // On a phone, and in a low window, where the panel lies below the text.
      const place = await table(phone.other.page, 'positions');
      for (const { page, go, press } of [phone, phone.other]) {
        await page.route('**/api/ai/usage', (r) => r.fulfill({ json: { available: true, day: '2026-01-01', quick: counts, deeper: counts, web: counts } }));
        await page.route('**/api/ai', (r) => r.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ t: answer })}\n\ndata: ${JSON.stringify({ done: true, sources: [], model: 'Test' })}\n\n` }));
        const wide = page !== phone.page;
        if (wide) await page.setViewportSize({ width: 900, height: 600 });
        await go(`#/read/${item}`);
        if (wide) { await page.reload(); await page.locator('article p').first().waitFor(); await page.keyboard.press('\\'); await page.getByRole('tab', { name: 'Ask AI' }).click(); await page.locator('.rp-host.at-below').waitFor(); }
        else await press('Ask AI');
        for (const [turn, words] of ['What helps most?', 'And after that?'].entries()) {
          await page.getByRole('textbox', { name: 'Your question' }).fill(words);
          await page.keyboard.press('Enter');
          await page.locator('.rp-answer').nth(turn).waitFor();
          // The question just asked and the start of its answer, with nothing lying over them.
          await until(async () => assert.ok(await page.evaluate(() => [...document.querySelectorAll('.rp-turn:last-child :is(.rp-q, .rp-answer)')].every((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.left + 20, b.top + 8)); })), `${words} (${page.viewportSize().height} px high)`));
        }
        // The mark opens the passage it rests on, clear of the composer.
        await page.locator('.rp-turn:last-child .cite').click();
        await until(async () => assert.ok(await page.locator('.rp-turn:last-child .cite-from .cite-go').first().evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }), 'the passage behind a mark can be seen'));
        // Dash lines stand further in than the number above them, and a table has no empty strip in its cells.
        assert.deepEqual(await page.evaluate(() => [parseFloat(getComputedStyle(document.querySelector('.rp-answer ol + ul')).marginInlineStart) > 0, getComputedStyle(document.querySelector('.rp-answer td p')).marginBottom]), [true, '0px']);
        // In the low window, words picked after that are brought into view with what can be asked about them.
        if (wide) {
          await select(page, 'a hundred times');
          await page.locator('.kit-toolbar [data-act="more"]').click();
          await press('Ask AI');
          await until(async () => assert.ok(await page.getByRole('button', { name: 'Explain this passage' }).evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }), 'the picked words can be asked about'));
        }
        await page.unroute('**/api/ai'); await page.unroute('**/api/ai/usage');
        await press('Close panel');
        if (wide) await page.setViewportSize(DESK);
      }
      await table(phone.other.page, 'positions', place); // the wide window reads on from where it was
    });
    await step('everything marked is in one place, leads back to its words, and comes back a few at a time', async () => {
      const [mine] = await table(page, 'highlights'), created = Date.now() - 3 * 86_400_000;
      await table(page, 'highlights', [{ ...mine, created, updatedAt: Date.now() }]);
      await go('#/notes?view=highlights');
      await page.reload();
      const link = page.locator('.hl-src a').first();
      assert.match(await link.getAttribute('href'), new RegExp(`#/read/${item}\\?h=`));
      await press('Export what is shown');
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /CSV/ }).click()]);
      assert.match(await readFile(await file.path(), 'utf8'), /Highlight,Note,Item/);
      await press(/from your reading/);
      await press('Keep showing');
      await until(async () => assert.equal((await table(page, 'kept')).filter((k) => k.kind === 'daily').length, 1));
      // The dialogs for ticked highlights lie over the bar at the foot, on a phone too: each of their controls can be pressed.
      await page.keyboard.press('Escape');
      await page.locator('.hl-pick input').first().check();
      for (const name of ['Add a tag', 'Change what they are']) {
        await press('More for the selected highlights');
        await page.getByRole('menuitem', { name }).click();
        const covered = await page.locator('.dlg').evaluate((dlg) => [...dlg.querySelectorAll('button:not(:disabled), input')].filter((e) => { e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }).map((e) => e.textContent || e.getAttribute('aria-label')));
        assert.deepEqual(covered, [], name);
        await page.keyboard.press('Escape');
      }
      await press('Clear the selection');
    });
    await step('an item and what was marked in it go along as a file', async () => {
      await go(`#/item/${item}`);
      await press('Take it with you');
      await press('Obsidian');
      await page.locator('.take-preview').waitFor();
      const [file] = await Promise.all([page.waitForEvent('download'), press('Save file')]);
      assert.match(await readFile(await file.path(), 'utf8'), /^---\ntitle: /);
      await page.keyboard.press('Escape');
    });
    await step('highlights from a Kindle file come in, once', async () => {
      const clippings = 'Walden (Henry David Thoreau)\r\n- Your Highlight on Location 12-13 | Added on Tuesday, March 5, 2024 9:00:00 AM\r\n\r\nI went to the woods because I wished to live deliberately.\r\n==========\r\n';
      const bring = async () => {
        await go('#/inbox');
        await go('#/bring');
        await page.locator('main input[type=file]').setInputFiles({ name: 'My Clippings.txt', mimeType: 'text/plain', buffer: Buffer.from(clippings) });
        await page.getByRole('heading', { name: 'Here is what was found' }).waitFor();
      };
      await bring();
      await press('Save 1 book');
      await page.getByRole('heading', { name: 'Done' }).waitFor();
      await bring();
      await page.getByText('Already here').waitFor();
      assert.equal((await table(page, 'highlights')).filter((h) => h.text.startsWith('I went to the woods')).length, 1);
      // Undo takes back the import and nothing else.
      await go('#/inbox');
      await go('#/bring');
      await press('Undo your last import');
      await until(async () => assert.equal((await table(page, 'highlights')).filter((h) => !h.deleted && h.text.startsWith('I went to the woods')).length, 0));
    });
    await step('saved links come in without their text, and the import can be taken back', async () => {
      const marks = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p><DT><A HREF="https://example.org/tides">Why the tides come twice a day</A></DL>';
      await go('#/bring?page=lists');
      await page.locator('input[aria-label="Choose files of saved links"]').setInputFiles({ name: 'bookmarks.html', mimeType: 'text/html', buffer: Buffer.from(marks) });
      await press('Bring them in');
      await page.getByRole('button', { name: 'Undo this import' }).waitFor();
      assert.equal((await table(page, 'docs')).filter((d) => !d.deleted && d.extractor === 'later').length, 1);
      // On a phone the first item of the library is still in sight under everything above it. (In a second tab: Undo stays on this one.)
      const tab = watch(await page.context().newPage(), problems);
      await tab.setViewportSize(PHONE);
      await tab.goto(`${base}/#/library`);
      await tab.locator('.later-bar').waitFor();
      await until(async () => assert.ok(await tab.evaluate(() => document.querySelector('#library-list .item h3').getBoundingClientRect().bottom < document.querySelector('nav.nav').getBoundingClientRect().top), 'the first item is in sight'));
      await tab.close();
      await press('Undo this import');
      await until(async () => assert.equal((await table(page, 'docs')).filter((d) => !d.deleted && d.extractor === 'later').length, 0));
    });
    await step('on a small phone, a mood’s bars leave three quarters to the text, and the first switch and the letters are in sight', async () => {
      await page.setViewportSize({ width: 390, height: 664 });
      await go('#/');
      await go(`#/read/${item}?preset=busy`);
      await page.getByRole('button', { name: /^Short session/ }).waitFor();
      const top = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.rx-bar, .wy-pill > span, .rx-offer, .tabbar')].map((e) => e.getBoundingClientRect()).filter((b) => b.height).map((b) => b.top)));
      assert.ok(664 - top <= 166, `the bars cover ${Math.round(664 - top)} px of 664`);
      const inSight = async (what) => { await page.waitForTimeout(500); const box = await what.boundingBox(); assert.ok(box && box.y >= 0 && box.y + box.height <= 664, `at ${Math.round(box?.y)} px of 664`); };
      // Also with wide letters, as some computers and phones have them.
      const wide = await page.addStyleTag({ content: "*{font-family:'DejaVu Sans',Verdana,sans-serif!important}" });
      await press('Ways to read');
      await inSight(page.getByRole('dialog', { name: 'Ways to read' }).getByText('Dynamic highlighting', { exact: true }));
      await page.keyboard.press('Escape');
      await press('Reading settings');
      await inSight(page.getByRole('group', { name: 'Font size' }));
      await page.keyboard.press('Escape');
      await wide.evaluate((el) => el.remove());
      await page.setViewportSize(PHONE);
    });
    await step('an idea on the map leads to what belongs to it, and on to the words', async () => {
      await go(`#/item/${item}?tab=edit`);
      await page.getByRole('textbox', { name: 'Tags' }).fill('attention');
      await press('Save changes');
      await go('#/map');
      await page.getByRole('link', { name: /^attention/ }).click();
      await page.getByRole('heading', { name: 'attention', level: 1 }).waitFor();
      await page.locator('.map-list').getByRole('link').first().waitFor();
      await press('Picture');
      await page.locator('.map-picture a.is-item').first().waitFor();
      await press('List');
    });
    await step('a translation stands beside the words and moves none of them (the AI is a stand-in)', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true });
      await standInAi(page);
      await go('#/');
      await table(page, 'docs', [{ id: 'beside', kind: 'article', title: 'Two lines', author: '', siteName: '', url: '', sourceKey: '', html: '<p>The first line stays where it is.</p><p>So does the second.</p>', text: 'The first line stays where it is.\n\nSo does the second.', words: 11, leadImage: '', published: '', summary: '', genre: 'General', tags: [], userSet: {}, previewOnly: false, folderId: '', extractor: 'test', addedAt: Date.now(), openedAt: 0, progress: 0, done: false, updatedAt: Date.now(), deleted: false }]);
      await page.reload();
      await go('#/read/beside');
      const words = () => page.locator('article').evaluate((el) => el.textContent);
      const before = await words();
      await press('Ways to read');
      await press(/^Show a translation/);
      await press('Show it');
      await page.locator('rd-beside').first().waitFor();
      assert.equal(await page.locator('rd-beside').count(), 2);
      assert.equal(await words(), before);
      await press(/^Switch off/);
      assert.equal(await page.locator('rd-beside').count(), 0);
      await context.close();
    });
    await step('on a phone, upright or on its side, what is heard leaves most of the screen to the text (the AI is a stand-in)', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true });
      await standInAi(page);
      await page.addInitScript(axe);
      await go('#/');
      const lines = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1} is about attention, and why it wanders when one is tired.`);
      await table(page, 'docs', [{ id: 'heard', kind: 'article', title: 'Heard', author: '', siteName: '', url: '', sourceKey: '', html: lines.map((l) => `<p>${l}</p>`).join(''), text: lines.join('\n\n'), words: 168, leadImage: '', published: '', summary: '', genre: 'General', tags: [], userSet: {}, previewOnly: false, folderId: '', extractor: 'test', addedAt: Date.now(), openedAt: 0, progress: 0, done: false, updatedAt: Date.now(), deleted: false }]);
      await page.reload();
      await go('#/read/heard');
      await press('Ways to read');
      await press(/^Show a translation/);
      await press('Show it');
      await page.locator('rd-beside').first().waitFor();
      await go('#/read/heard?do=podcast');
      await press('Make it');
      await page.getByText('Written by AI from').waitFor();
      await press('Play');
      await page.keyboard.press('Escape');
      const sizes = [PHONE, { width: 360, height: 740 }, { width: PHONE.height, height: PHONE.width }];
      /** At each size: how much of the foot of the screen the bars take, and whether each can be pressed. */
      const fits = async (what, most) => {
        for (const size of sizes) {
          await page.setViewportSize(size);
          await page.waitForTimeout(500);
          const top = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.pc-bar, .rx-bar, .ln-phone, .tabbar')].map((e) => e.getBoundingClientRect()).filter((b) => b.height).map((b) => b.top)));
          const covered = Math.round(size.height - top), limit = most[size.height < 500 ? 1 : 0];
          assert.ok(covered <= limit, `${what} at ${size.width} × ${size.height}: the bars cover ${covered} px`);
          assert.deepEqual(await faults(page), [], `${what} at ${size.width} × ${size.height}`);
        }
        await page.setViewportSize(PHONE);
      };
      const wide = async (selector) => (await page.locator(selector).boundingBox()).width;
      // Two people talking: the translation is one small button beside them.
      assert.ok(await wide('.lg-bar') <= 48, 'the translation bar is small');
      await fits('a conversation playing', [200, 120]);
      // Paused, the conversation folds to one row.
      await page.locator('.pc-play').click();
      assert.ok((await page.locator('.pc-bar').boundingBox()).height <= 50, 'a paused conversation is one line');
      await fits('a conversation paused', [130, 120]);
      // The reading voice on top of that.
      await press('Listen');
      await page.locator('.ln-phone').waitFor();
      await fits('reading aloud with a paused conversation', [200, 120]);
      // What the small button stands for is still there to be had.
      await press(/translation$/);
      await press('Switch it off');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('rd-beside').count(), 0);
      await context.close();
    });
    await step('a saved letter comes in like any file, and its pictures wait to be allowed', async () => {
      await go('#/add?tab=file');
      const letter = 'From: The Weekly <news@a.example>\r\nList-Id: <weekly.a.example>\r\nSubject: The tide tables\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<h1>The tide tables</h1><p>' + 'The sea rises and falls twice a day. '.repeat(20) + '</p><img src="https://a.example/chart.png" alt="A chart" width="400" height="200">';
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'week.eml', mimeType: 'message/rfc822', buffer: Buffer.from(letter) });
      await page.locator('.result').waitFor();
      await press('Save & read');
      await page.getByText('Pictures tell the sender that you opened it.').waitFor();
      assert.equal(await page.locator('article img[src]').count(), 0, 'no picture before being asked');
    });
    await step('a followed blog is read without filling the library, until it is saved (the feed is a stand-in)', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true });
      const text = '<rss version="2.0"><channel><title>A blog</title><link>https://blog.example/</link><item><title>On reading slowly</title><link>https://blog.example/slowly</link><description>Some words about reading slowly, and why it helps.</description></item></channel></rss>';
      await page.route(/\/api\/feed\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 200, url: 'https://blog.example/feed', moved: false, etag: '', modified: '', maxAge: 0, retryAfter: 0, type: 'application/rss+xml', text }) }));
      await go('#/following');
      await page.getByRole('textbox', { name: /address/i }).fill('blog.example/feed');
      await press('Follow');
      await press(/^Read/);
      await page.locator('article').getByText('why it helps').waitFor();
      assert.equal((await table(page, 'docs')).filter((d) => d.title === 'On reading slowly').length, 0);
      await press('Save', page.locator('.rx-offer, .rx-notice').first());
      await until(async () => assert.equal((await table(page, 'docs')).filter((d) => d.title === 'On reading slowly').length, 1));
      await context.close();
    });
    await step('the browser’s larger text reaches the buttons and lists, and a small phone stays whole', async () => {
      const { context, page, go, press } = await visit({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
      const size = () => page.getByRole('button', { name: 'Save & read' }).evaluate((b) => parseFloat(getComputedStyle(b).fontSize));
      const paste = async () => { await go('#/add?tab=paste'); await page.getByRole('textbox').last().fill('A few words to read. '.repeat(30)); await press(/^(Preview|Clean|Continue)/); };
      const cdp = await context.newCDPSession(page);
      await cdp.send('Page.enable');
      await paste();
      const usual = await size();
      await cdp.send('Page.setFontSizes', { fontSizes: { standard: 24, fixed: 24 } });
      await page.reload();
      await paste();
      assert.ok(Math.abs((await size()) - usual * 1.5) < 0.5, `${usual} px became ${await size()} px`);
      for (const hash of ['#/', '#/inbox', '#/settings', '#/notes']) {
        await go(hash);
        await page.waitForTimeout(300);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${hash} is wider than the window`);
      }
      await context.close();
    });
    await step('a formula in a saved page is drawn, and a highlight behind it stays on its words', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true });
      const half = '<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>', words = 'Half of anything is a fair place to start, and there is no hurry about the rest. '.repeat(8);
      await go('#/add?tab=file');
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'halves.html', mimeType: 'text/html', buffer: Buffer.from(`<html><head><title>Halves</title></head><body><article><h1>Halves</h1><p>Take ${half} of it, then rest a while.</p><p>${words}</p></article></body></html>`) });
      await page.locator('.result').waitFor();
      await press('Save & read');
      await page.waitForURL(/#\/read\//);
      await page.locator('.article-body math mfrac').waitFor();
      const [top, under] = await page.evaluate(() => [...document.querySelectorAll('article mfrac > mn')].map((e) => e.getBoundingClientRect().top));
      assert.ok(under > top + 5, `one number stands over the other: ${top} and ${under}`);
      await select(page, 'then rest a while');
      await page.locator('.kit-toolbar [data-act="more"]').click();
      await press(/^Highlight Important/);
      await until(async () => assert.equal((await table(page, 'highlights')).length, 1));
      await page.reload();
      await expectMark(page, 'kit-yellow', /^then rest a while$/);
      await page.evaluate(() => { const p = document.querySelector('.article-body p'), end = p.lastChild; getSelection().setBaseAndExtent(p.firstChild, 0, end, end.length); });
      await page.locator('.kit-toolbar [data-act="more"]').click();
      await press(/^Highlight Important/);
      await until(async () => assert.ok((await table(page, 'highlights')).some((h) => h.words === 'Take 1/2 of it, then rest a while.')));
      await context.close();
    });
    await step('a word’s meaning is asked for once, kept, opened again and listed in My Words', async () => {
      const { context, page, go, press } = await visit({ viewport: PHONE, hasTouch: true, isMobile: true });
      const meaning = 'A natural skill at doing something.';
      let asked = 0;
      await page.route('**/api/ai', (r) => { asked++; return r.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ t: meaning })}\n\ndata: ${JSON.stringify({ done: true, sources: [], model: 'Stand-in' })}\n\n` }); });
      await go('#/add?tab=file');
      await page.locator('main input[type=file]').first().setInputFiles({ name: 'noticing.md', mimeType: 'text/markdown', buffer: Buffer.from(HABIT) });
      await page.locator('.result').waitFor();
      await press('Save & read');
      await page.waitForURL(/#\/read\//);
      await page.locator('article p').first().waitFor();
      await select(page, 'talent');
      await page.locator('.kit-toolbar [data-act="meaning"]').click();
      await page.getByText('Saved to My Words').waitFor();
      await page.locator('.kit-pop').getByText('Written by AI. It can be wrong.').waitFor();
      await until(async () => assert.deepEqual((await table(page, 'highlights')).map((h) => [h.text, h.lookup?.meaning]), [['talent', meaning]]));
      await page.reload();
      await expectMark(page, 'kit-meaning', /^talent$/);
      const word = await page.evaluate(() => { const r = [...CSS.highlights.get('kit-meaning')][0]; r.startContainer.parentElement.scrollIntoView({ block: 'center' }); const b = r.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
      await page.touchscreen.tap(...word);
      await page.locator('.kit-pop').getByText(meaning).waitFor();
      assert.equal(asked, 1, 'a saved word is not asked for again');
      await go('#/notes?view=words');
      await page.locator('.word-row').getByText(meaning).waitFor();
      await page.locator('.word-row a').click();
      await page.waitForURL(/#\/read\//);
      await expectMark(page, 'kit-meaning', /^talent$/);
      await context.close();
    });
    await step('at the largest browser text nothing is cut off, covered or wider than it should be', async () => {
      const long = `<math><mrow>${'<mi>a</mi><mo>+</mo>'.repeat(40)}<mi>b</mi></mrow></math>`;
      const large = async (context, page) => { const cdp = await context.newCDPSession(page); await cdp.send('Page.enable'); await cdp.send('Page.setFontSizes', { fontSizes: { standard: 24, fixed: 24 } }); };
      const add = async ({ page, go, press }) => {
        await go('#/add?tab=file');
        await page.locator('main input[type=file]').first().setInputFiles({ name: 'long.html', mimeType: 'text/html', buffer: Buffer.from(`<html><head><title>A long formula</title></head><body><article><h1>A long formula</h1><p>Then ${long} follows.</p><p>${'Plain words go on for a while here. '.repeat(20)}</p></article></body></html>`) });
        await page.locator('.result').waitFor();
        await press('Save & read');
        await page.waitForURL(/#\/read\//);
        await page.locator('.article-body math').waitFor();
      };
      const small = await visit({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
      await large(small.context, small.page);
      await add(small);
      assert.ok(await small.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'a long formula widens the page');
      assert.ok(await small.page.evaluate(() => { const m = document.querySelector('.article-body math'); return m.scrollWidth > m.clientWidth; }), 'the formula can be moved sideways');
      await select(small.page, 'words go on');
      await small.page.locator('.kit-toolbar [data-act="more"]').click();
      assert.deepEqual(await small.page.evaluate(() => { const edge = document.querySelector('.kit-toolbar').getBoundingClientRect().right; return [...document.querySelectorAll('.kit-toolbar button')].filter((b) => b.offsetParent && b.getBoundingClientRect().right > edge + 1).map((b) => b.textContent); }), [], 'words leave the selection toolbar');
      // No word of a button or a colour is broken in two.
      assert.deepEqual(await small.page.evaluate(() => [...document.querySelectorAll('.kit-toolbar .kit-label, .kit-toolbar .kit-swatch')].filter((e) => e.offsetParent).flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3).flatMap((n) => [...n.data.matchAll(/\S+/g)].filter((m) => { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); return r.getClientRects().length > 1; }).map((m) => m[0])))), [], 'a word of the selection toolbar is broken');
      assert.ok(await small.page.evaluate(() => { const b = [...document.querySelectorAll('.kit-toolbar .kit-main .kit-label')].map((l) => l.getBoundingClientRect()); return b.every((x, i) => b.every((y, j) => i === j || x.right + 4 <= y.left || y.right + 4 <= x.left || x.bottom <= y.top || y.bottom <= x.top)); }), 'the words of the main buttons run into each other');
      // With the player at the foot.
      await small.page.goto(`${small.page.url().split('?')[0]}?do=listen`);
      await small.page.reload();
      await small.page.setViewportSize({ width: 360, height: 640 });
      await small.page.locator('.ln-x').waitFor();
      await small.page.locator('.p-more').click();
      await small.page.locator('.rd-menu [role=menuitem]').last().waitFor();
      await small.page.waitForTimeout(800); // the player slides in
      assert.deepEqual(await small.page.evaluate(() => [...document.querySelectorAll('.rd-menu [role=menuitem]')].filter((i) => { i.scrollIntoView({ block: 'nearest' }); const r = i.getBoundingClientRect(), over = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !i.contains(over) && !over?.closest('.kit-toast'); }).map((i) => i.textContent)), [], 'the menu lies under a bar');
      await small.context.close();
      const wide = await visit({ viewport: { width: 1280, height: 720 } });
      await large(wide.context, wide.page);
      await add(wide);
      const tabs = wide.page.locator('.rp-tabs [role=tab]');
      await tabs.first().waitFor({ state: 'attached' });
      if (!(await wide.page.evaluate(() => document.querySelector('.rp-tabs [role=tab]').getBoundingClientRect().left < innerWidth))) await wide.page.keyboard.press('\\');
      await until(async () => assert.ok(await wide.page.evaluate(() => [...document.querySelectorAll('.rp-tabs [role=tab]')].every((t) => { const r = t.getBoundingClientRect(); return t.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })), 'a tab of the side panel is cut off'));
      await wide.go('#/');
      await wide.page.getByRole('button', { name: 'Reading modes' }).click();
      await wide.page.locator('.today-moods').waitFor();
      assert.deepEqual(await wide.page.evaluate(() => [...document.querySelectorAll('.today-moods a')].filter((a) => { const r = document.createRange(); r.selectNodeContents(a); return r.getBoundingClientRect().right > a.getBoundingClientRect().right + 1; }).map((a) => a.textContent)), []);
      await wide.page.getByRole('button', { name: 'Fold the sidebar' }).click();
      await wide.page.getByRole('button', { name: 'Show the sidebar' }).click();
      await wide.page.locator('.nav-card').waitFor();
      assert.ok(await wide.page.evaluate(() => { const c = document.querySelector('.nav-card'); return c.scrollWidth <= c.clientWidth + 1; }), 'the sidebar’s words leave it');
      await wide.context.close();
    });
    await step('every screen can be used with a screen reader and with a thumb, light and dark', async () => {
      const read = `#/read/${item}`, settings = ['appearance', 'reading', 'ai', 'backup', 'capture', 'devices'].map((name) => `#/settings?section=${name}`);
      const screens = ['#/', '#/inbox', '#/add', '#/add?tab=pdf', '#/explore?q=street', '#/explore?ask=street', `#/explore?compare=${item}`, '#/practice', '#/practice?view=all', '#/notes', '#/notes?view=highlights', '#/actions', '#/insights', '#/insights?day=2026-01-05', ...settings, `#/item/${item}`, '#/map', '#/map?c=attention', '#/bring', '#/letters', '#/following', '#/books', '#/bring?page=lists', '#/recovery', '#/setup', `${read}?do=overview`, `${read}?do=podcast`, `${read}?beside=i%3A${item}`, `${read}?beside=n%3A`, read];
      const over = { w: 'Ways to read', r: 'Reading help', c: 'Contents', t: 'Reading settings', o: 'One sentence at a time', q: 'Quick check', p: 'Main points', '?': 'Keyboard shortcuts', '\\': 'Side panel', l: 'Listening' };
      const wrong = new Map();
      let looked = 0;
      const look = async (page, name) => { looked++; for (const fault of await faults(page)) wrong.set(fault, [...(wrong.get(fault) ?? []), name]); };
      await Promise.all([[phone, 'phone', 'light'], [phone.other, 'wide window', 'dark']].map(async ([{ page, go }, size, mode]) => {
        await page.addInitScript(axe);
        await go('#/');
        const [mine] = await table(page, 'settings');
        await table(page, 'settings', [{ ...mine, mode, modes: { ...mine.modes, spotlight: false }, updatedAt: Date.now() }]); // the spotlight makes the rest pale on purpose
        await page.reload();
        for (const hash of screens) { await go(hash); await page.waitForTimeout(500); await look(page, `${hash.replace(item, '…')} (${size})`); }
        for (const [key, name] of Object.entries(over)) { await page.keyboard.press(key); await page.waitForTimeout(500); await look(page, `${name} (${size})`); await page.keyboard.press('Escape'); await page.waitForTimeout(350); }
        // Explaining it back has no key: by way of reading help.
        await page.keyboard.press('r');
        for (const name of [/I’m bored/, /Explain it back/]) await page.getByRole('button', { name }).click();
        await page.waitForTimeout(500);
        await look(page, `Explain it back (${size})`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(350);
        // Nor has choosing what to open beside.
        await page.locator('.s-more > button, .p-more > button').first().click();
        await page.getByRole('menuitem', { name: /^Open (beside|and come back)…$/ }).click();
        await page.getByRole('dialog').waitFor();
        await page.waitForTimeout(300);
        await look(page, `Open beside (${size})`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(350);
        // A translation and who is who have no key either.
        for (const [key, names, name] of [['w', [/^Show a translation/], 'Translation'], ['r', [/I forgot/, /Who is who/], 'Who is who']]) {
          await page.keyboard.press(key);
          for (const n of names) await page.getByRole('button', { name: n }).first().click();
          await page.waitForTimeout(700);
          await look(page, `${name} (${size})`);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(350);
        }
        // Over the list of highlights: a passage as a picture.
        await go('#/notes?view=highlights');
        await page.getByRole('button', { name: /^More for/ }).first().click();
        await page.getByRole('menuitem', { name: 'Share as a picture' }).click();
        await page.waitForTimeout(500);
        await look(page, `Share as a picture (${size})`);
        await page.keyboard.press('Escape');
        // Taking it elsewhere.
        await go(`#/item/${item}`);
        await page.getByRole('button', { name: 'Take it with you' }).click();
        await page.locator('.take-preview').waitFor();
        await look(page, `Take it with you (${size})`);
        await page.keyboard.press('Escape');
        // The question before something is deleted for good.
        await table(page, 'notes', [{ id: `binned-${size === 'phone' ? 1 : 2}`, title: 'An old list', text: 'x', doc: { type: 'doc', content: [] }, pinned: false, docId: '', tags: [], quotes: [], created: Date.now(), updatedAt: Date.now(), deleted: true }]);
        await go('#/recovery');
        await page.reload();
        await page.getByRole('button', { name: 'Empty Trash…' }).click();
        await page.getByText('This can’t be undone.').waitFor();
        await look(page, `Delete for good (${size})`);
        await page.getByRole('button', { name: 'Cancel' }).click();
        // A highlighted sentence, faded above the one being read.
        const [marked] = await table(page, 'highlights');
        await go(`${read}?h=${marked.id}`);
        await page.waitForTimeout(800);
        await page.keyboard.press('o');
        await page.getByRole('dialog', { name: 'One sentence at a time' }).waitFor();
        for (let i = 0; i < 6 && !(await page.locator('.fw-before mark').count()); i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300); }
        assert.ok(await page.locator('.fw-before mark').count(), 'a highlighted sentence stands above the one being read');
        await page.waitForTimeout(500);
        await look(page, `a highlighted sentence, faded (${size})`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(350);
        await go(read);
        if (size === 'phone') { // the wide window starts afresh from the backup, with the same highlights
          await openActSheet(page, (name, from = page) => from.getByRole('button', { name }).first().click());
          await page.waitForTimeout(500);
          await look(page, `What can I do with this? (${size})`);
        }
      }));
      assert.deepEqual([...wrong].map(([fault, names]) => `${fault} · ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`), []);
      return `${looked} looked at`;
    });
    assert.deepEqual(problems, [], 'no errors in the browser');
    console.log('All of it passed.');
  } finally {
    await browser?.close();
    await stop();
  }
}
await check();
