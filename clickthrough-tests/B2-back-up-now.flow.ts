import { flow } from './helpers/harness.ts';
import { go, newNote, downloads } from './helpers/batch-F.ts';
await flow('B2 Back up now in the sidebar downloads a backup and remembers when', async (f) => {
  const m = `b2x${Date.now()}`;
  const { page } = await f.reader();
  await newNote(page, `NOTE ${m}`);
  await go(page, '#/');
  const card = page.getByRole('region', { name: 'Backup' });
  await f.see("the sidebar says 'No backup yet.'", true, () => card.getByText('No backup yet.').isVisible());
  const files = await downloads(page, () => card.getByRole('button', { name: 'Back up now' }).click());
  f.note('downloaded', files.map((x) => x.name));
  await f.see('one JSON file downloads', [true], async () => files.map((x) => x.name.endsWith('.json')));
  await f.see("'Backup downloaded' is shown", true, () => page.getByText('Backup downloaded').isVisible());
  await f.see("the sidebar says 'Last backup just now.'", true, () => card.getByText('Last backup just now.').isVisible());
  await f.see('the file holds the note', true, async () => JSON.parse(files[0].bytes().toString('utf8')).notes.some((n: any) => String(n.text).includes(m)));
  await page.reload();
  await f.see('after a reload the last backup time is still shown', true, () => card.getByText(/^Last backup (just now|\d+ min ago)\./).isVisible());
});
