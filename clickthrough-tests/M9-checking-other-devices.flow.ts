import { flow, rows, select, underlined, tapSaved, everything } from './helpers/harness.ts';
import { addSample, openReader, meaning, savedWords, setPressed, savedPressed, MEANING, SENTENCE } from './helpers/app.ts';
const BASE = process.env.CT_BASE_URL!.replace(/\/$/, '');
await flow('M9 Meaning waits while other devices are unheard', async (f) => {
  const { page } = await f.reader();
  const { id } = await addSample(page, `m9${Date.now()}`);
  // Sync has no server on this localhost: its refusal is part of the journey.
  f.allow((p) => p.startsWith('POST /api/sync 503') || p.startsWith('console error: Failed to load resource: the server responded with a status of 503'), 'sync is on and no sync server is configured');
  await page.evaluate(async (id: string) => {
    const db: IDBDatabase = await new Promise((done, failed) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
    await new Promise<void>((done, failed) => {
      const tx = db.transaction('docs', 'readwrite'), store = tx.objectStore('docs'), get = store.get(id);
      get.onsuccess = () => { const row = get.result; delete row.noAi; store.put(row); };
      tx.oncomplete = () => done(); tx.onerror = () => failed(tx.error);
    });
    db.close();
  }, id);
  await f.see('the stored item says nothing of the lock', false, async () => 'noAi' in (await rows(page, 'docs')).find((d: any) => d.id === id));
  await page.goto(`${BASE}/#/settings?section=devices`);
  await page.getByRole('button', { name: 'Turn on sync' }).click();
  await f.see('sync is on', true, () => page.getByRole('button', { name: 'Turn off sync' }).isVisible());
  await openReader(page, id);
  await page.reload();
  await page.locator('article p', { hasText: 'laconic' }).waitFor();
  const card = await meaning(page, 'laconic');
  await f.see('the card says it is checking', true, () => card.getByText('Checking with your other devices…').isVisible());
  await f.see('it offers Try again and Look up', [true, true], async () => [await card.getByRole('button', { name: 'Try again' }).isVisible(), await card.getByRole('button', { name: 'Look up' }).isVisible()]);
  await f.see('no meaning and no Saved to My Words', [0, 0], async () => [await card.getByText(MEANING).count(), await card.getByText('Saved to My Words').count()]);
  await f.see('no saved word', 0, async () => (await savedWords(page)).length);
  await f.see('the AI service got no request', 0, async () => (await f.aiRequests()).length);
});
