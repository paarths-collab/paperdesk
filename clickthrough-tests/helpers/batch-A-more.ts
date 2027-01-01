// More shared steps for batch A's hosted journeys.
import { rows } from './harness.ts';
import type { Hosted } from './batch-A-hosted.ts';

export const syncLine = (page: any) => page.locator('#devices').getByRole('status').first();
export async function openSync(h: Hosted, page: any) {
  await page.goto(`${h.origin}/#/settings?section=devices`);
  await syncLine(page).waitFor();
}
export async function editItem(h: Hosted, page: any, id: string, changes: { title?: string; author?: string }) {
  await page.goto(`${h.origin}/#/item/${encodeURIComponent(id)}?tab=edit`);
  await page.locator('#e-title').waitFor();
  if (changes.title !== undefined) await page.locator('#e-title').fill(changes.title);
  if (changes.author !== undefined) await page.locator('#e-author').fill(changes.author);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForURL((u: URL) => !u.hash.includes('tab=edit'));
}
export const titleAuthor = async (h: Hosted, page: any, id: string) => { const d: any = await h.docRow(page, id); return d ? [d.title, d.author] : null; };
export const liveDocs = async (page: any, id: string) => (await rows(page, 'docs')).filter((d: any) => d.id === id && !d.deleted).length;
/** Waits until the service worker is ready, so that the app's files are there without a connection. */
export const workerReady = (page: any) => page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((d) => setTimeout(() => d(false), 15_000))]));
export const OFFLINE = /ERR_INTERNET_DISCONNECTED/;
