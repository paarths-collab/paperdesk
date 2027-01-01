// Starts a copy of Paperdesk with its outgoing requests answered by made-up pages (batch B, Clickthrough checks only).
// Run with cwd = the copy. site.json there maps an address to {status, type, body, base64}; it is read on every request.
// Only 127.0.0.1 is really fetched; every other address is answered from site.json or fails. Nothing leaves the machine.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

await import(pathToFileURL(join(process.cwd(), 'scripts/local-server.mjs')).href);
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url ?? String(input);
  if (new URL(url).hostname === '127.0.0.1') return real(input, init);
  let site = {};
  try { site = JSON.parse(readFileSync(join(process.cwd(), 'site.json'), 'utf8')); } catch {}
  const page = site[url];
  console.log(`SITE ${init?.method ?? 'GET'} ${page ? page.status ?? 200 : url.endsWith('/robots.txt') ? 404 : 'unlisted'} ${url}`);
  if (!page) {
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    throw new TypeError('fetch failed');
  }
  if (page.delay) await new Promise((done) => setTimeout(done, page.delay));
  return new Response(page.base64 ? Buffer.from(page.base64, 'base64') : page.body ?? '', { status: page.status ?? 200, headers: { 'content-type': page.type ?? 'text/html; charset=utf-8' } });
};
