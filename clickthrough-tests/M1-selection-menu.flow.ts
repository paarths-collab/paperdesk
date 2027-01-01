import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
await flow('M1 the selection menu offers Meaning, Highlight, Note and More', async (f) => {
  const { page } = await f.reader();
  await addSample(page, `m1${Date.now()}`);
  await select(page, 'a laconic grace');
  const bar = page.getByRole('toolbar', { name: 'Selection actions' });
  await bar.getByRole('button', { name: 'Meaning' }).waitFor();
  const shown = async () => (await bar.locator('button:visible').allInnerTexts()).map((t: string) => t.trim());
  await f.see('the toolbar shows Meaning, Highlight, Note, More in that order', ['Meaning', 'Highlight', 'Note', 'More'], shown);
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  const more = bar.getByRole('group', { name: 'More actions' });
  await more.waitFor();
  f.note('buttons under More', await more.locator('button:visible').evaluateAll((b: HTMLElement[]) => b.map((x) => x.innerText.trim() || x.getAttribute('aria-label'))));
  await f.see('Colours are headed and have swatches', [true, true], async () => [await more.getByText('Colours', { exact: true }).isVisible(), (await more.locator('.kit-swatch:visible').count()) > 0]);
  for (const name of ['Explain', 'Flashcard', 'Action', 'Look up', 'Translate', 'Ask AI', 'To notepad', 'Search', 'Listen', 'Copy']) {
    await f.check(`More has ${name}`, 1, () => more.locator('button:visible:not(.kit-swatch)').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).count(), 5000);
  }
  await f.see('no highlight, word or card is stored', [0, 0], async () => [(await rows(page, 'highlights')).length, (await rows(page, 'cards')).length]);
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
