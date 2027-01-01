// One synthetic newsletter, signed the way services/mail-worker signs what it passes on to /api/mail/in.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { Hosted } from './batch-A-hosted.ts';

export const MAIL_DOMAIN = 'mail.example.com';
export const mailSettings = () => ({ secret: randomBytes(32).toString('hex') });

export function letter(to: string, subject: string, words: string, extra: string[] = []) {
  return Buffer.from([
    'Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=news.example.com',
    'From: Synthetic Weekly <news@news.example.com>',
    `To: <${to}>`,
    `Subject: ${subject}`,
    `Message-ID: <${randomBytes(8).toString('hex')}@news.example.com>`,
    'Date: Fri, 01 Jan 2027 06:00:00 +0000',
    ...extra,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    '',
    `<html><body><h1>${subject}</h1><p>${words}</p><p>The garden report continues with a second paragraph of ordinary synthetic text about soil, rain and seedlings, long enough to be read as a short letter.</p></body></html>`,
    '',
  ].join('\r\n'));
}

export function post(h: Hosted, secret: string, to: string, body: Buffer) {
  const time = String(Math.floor(Date.now() / 1000));
  const envelope = Buffer.from(JSON.stringify({ to, from: 'news@news.example.com' })).toString('base64url');
  const signature = 'v1=' + createHmac('sha256', secret).update(`v1.${time}.${envelope}.${createHash('sha256').update(body).digest('hex')}`).digest('hex');
  return h.api('POST', '/api/mail/in', { 'content-type': 'message/rfc822', 'x-inbound-timestamp': time, 'x-inbound-envelope': envelope, 'x-inbound-signature': signature }, body);
}

/** Settings → Capture → Newsletters by email: makes one address and returns it. */
export async function makeAddress(h: Hosted, page: any, label: string) {
  await page.goto(`${h.origin}/#/settings?section=letters`);
  await page.getByLabel('Name for the new address').fill(label);
  await page.getByRole('button', { name: 'Make an address' }).click();
  const code = page.locator('#letters .addr-list code').first();
  await code.waitFor();
  return (await code.textContent()).trim() as string;
}

/** Opens Letters afresh and waits until it has looked into the letter box. */
export async function openLetters(h: Hosted, page: any) {
  await page.goto(`${h.origin}/#/letters`);
  const looked = page.waitForResponse((r: any) => new URL(r.url()).pathname === '/api/inbox', { timeout: 15_000 }).catch(() => null);
  await page.reload();
  await looked;
  await page.getByRole('heading', { name: 'Letters', level: 1 }).waitFor();
}
export const waitingOnServer = async (h: Hosted) => Number((await h.sql`SELECT count(*) AS n FROM reader_inbox WHERE taken = 0`)[0].n);
