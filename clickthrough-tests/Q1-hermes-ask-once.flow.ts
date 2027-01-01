import { flow, rows } from './helpers/harness.ts';
import { startServer } from './helpers/servers.ts';
import { startHermes } from './helpers/batch-E-hermes.mjs';
import { addText, act, filler, standInEnv, watchOrigin } from './helpers/batch-E.ts';

await flow('Q1 asking Hermes once gives an editable flashcard to save', async (f) => {
  const hermes = await startHermes();
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    server = await startServer('q1', { ...standInEnv(), HERMES_BASE_URL: hermes.base, HERMES_API_KEY: 'dummy-hermes-key' });
    const url = server.url, problems: string[] = [];
    const { page } = await f.reader();
    watchOrigin(page, url, problems);
    await page.goto(`${url}/#/settings?section=learning`);
    await page.getByText('Hermes reading coach').first().click();
    const use = page.getByRole('button', { name: 'Use Hermes', exact: true });
    await use.click();
    await f.see('Use Hermes is on', 'true', () => use.getAttribute('aria-pressed'));
    const sentence = 'Beekeepers check the hive weight in October to judge the winter stores.';
    const m = `q1${Date.now()}`;
    await addText(page, m, [`# Apiary ${m}`, '## Autumn', sentence, filler(3, 'A')].join('\n\n'), url);
    await act(page, sentence, 'Hermes');
    const sheet = page.getByRole('dialog', { name: 'Ask Hermes' });
    await f.see("'Ask Hermes' shows the selected words and what will be sent", [true, true], async () => [await sheet.locator('blockquote').getByText(sentence).isVisible(), /Asking sends this preview to your Hermes server/.test(await sheet.innerText())]);
    f.note('sheet before asking', await sheet.innerText());
    await page.waitForTimeout(1500);
    await f.see('the stand-in has no request yet', 0, async () => hermes.requests.length);
    await sheet.getByRole('button', { name: 'Ask Hermes' }).click();
    const result = page.getByRole('dialog').filter({ hasText: 'A flashcard from Hermes' });
    await f.see("'A flashcard from Hermes'", true, () => result.getByText('A flashcard from Hermes').first().isVisible());
    const question = result.getByRole('textbox', { name: 'Question' }), answer = result.getByRole('textbox', { name: 'Answer' });
    await f.see('question and answer, editable', ['STAND-IN QUESTION about the passage?', 'STAND-IN ANSWER from the passage.', true, true], async () => [await question.inputValue(), await answer.inputValue(), await question.isEditable(), await answer.isEditable()]);
    await f.see('the why and the quote', [true, true], async () => [await result.getByText('STAND-IN WHY this helps.').isVisible(), (await result.innerText()).includes(sentence)]);
    f.note('result sheet', await result.innerText());
    await question.fill('EDITED: when do beekeepers weigh the hive?');
    await result.getByRole('button', { name: 'Save flashcard' }).click();
    await f.see("'Flashcard saved for tomorrow' with Undo", [true, true], async () => [await page.getByText('Flashcard saved for tomorrow').first().isVisible(), await page.getByRole('button', { name: 'Undo' }).last().isVisible()]);
    const cards = async () => {
      const found: string[] = [];
      for (const table of await page.evaluate(async () => { const db: IDBDatabase = await new Promise((done) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => done(r.result); }); const names = Array.from(db.objectStoreNames); db.close(); return names; })) {
        for (const row of await rows(page, table)) if (!row.deleted && JSON.stringify(row).includes('EDITED: when do beekeepers')) found.push(table);
      }
      return found;
    };
    await f.check('one stored card has the edited question', 1, async () => (await cards()).length);
    await page.reload();
    await page.locator('article p').first().waitFor();
    await f.see('the card survives reload', 1, async () => (await cards()).length);
    f.note('table holding the card', await cards());
    await page.goto(`${url}/#/notes?view=highlights`);
    await page.goto(`${url}/#/practice`);
    await page.waitForTimeout(1000);
    f.note('Practice page after reload', await page.locator('main').innerText());
    await f.see('exactly one Hermes request', 1, async () => hermes.requests.length);
    f.note('request', hermes.requests[0].input);
    await f.see('it holds the selected sentence', sentence, async () => hermes.requests[0].input.passage);
    await f.see('no failed requests on the test server', [], async () => problems);
  } finally {
    await server?.stop();
    await hermes.stop();
  }
});
