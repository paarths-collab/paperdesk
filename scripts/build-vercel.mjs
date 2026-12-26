import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isIP } from 'node:net';

/** Sent with every response. script-src 'self' needs index.html to have no inline script (see public/boot.js). */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'", // the typefaces come with the app (src/fonts.css)
  "img-src 'self' data: blob: https:", // pictures in articles, at their own addresses
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "media-src 'self' blob:", // saved voice recordings play from blob: URLs
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

/** The two pages for choosing files (public/pick) have rules of their own, so that the app's page never allows another
 *  site's script. Dropbox's chooser must know which site asks, so that page sends its address (and no path). */
const PICK = "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const PICK_HEADERS = {
  '/pick/dropbox.html': { 'Content-Security-Policy': `${PICK}; script-src 'self' https://www.dropbox.com/static/api/2/dropins.js; connect-src 'self' https://dl.dropboxusercontent.com`, 'Referrer-Policy': 'strict-origin-when-cross-origin' },
  '/pick/google.html': { 'Content-Security-Policy': `${PICK}; script-src 'self'; connect-src 'self' https://www.googleapis.com` },
};
/** For the two workers that start WebAssembly (reading pictures of pages, and pdf.js's decoders). A worker goes by the
 *  policy it is sent with, so the pages themselves stay as strict as they are. */
export const WORKER_SECURITY_POLICY = CONTENT_SECURITY_POLICY.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'");
export const WASM_WORKERS = /^\/(ocr\/worker\.min\.js|assets\/pdf\.worker\.min-[\w-]+\.mjs)$/;

export function frontendConfig(origin) {
  let url;
  try { url = new URL(origin); } catch { throw new Error('Set RAILWAY_API_ORIGIN to your Railway HTTPS domain before building Vercel.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || (isIP(url.hostname) || /^(localhost|\[)/.test(url.hostname) || /\.(local|internal)$/.test(url.hostname))) throw new Error('RAILWAY_API_ORIGIN must be a public HTTPS origin without credentials, path, query or fragment.');
  const security = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  };
  // Headers live here, not in vercel.json: Vercel uses this file as the whole routing config for the prebuilt output.
  return { version: 3, routes: [
    { src: '/(.*)', headers: security, continue: true },
    ...Object.entries(PICK_HEADERS).map(([path, headers]) => ({ src: path.replace('.', '\\.'), headers, continue: true })),
    { src: '/api', dest: `${url.origin}/api`, headers: { 'Cache-Control': 'no-store' } },
    { src: '/api/(.*)', dest: `${url.origin}/api/$1`, headers: { 'Cache-Control': 'no-store', 'x-vercel-enable-rewrite-caching': '0' } },
    { src: '/sw.js', headers: { 'Cache-Control': 'no-cache' }, continue: true },
    { src: WASM_WORKERS.source.slice(1, -1), headers: { 'Content-Security-Policy': WORKER_SECURITY_POLICY }, continue: true },
    { handle: 'filesystem' },
    // Single-page-app fallback for page routes only: a missing /assets/ file is a real 404, never index.html.
    { src: '^/(?!assets/).*$', dest: '/index.html' },
    // Only files that exist get the long cache, so a 404 is never cached for a year.
    { handle: 'hit' },
    { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
  ] };
}

export async function buildVercel(root, origin) {
  const config = frontendConfig(origin); // Validate before replacing any output.
  const output = resolve(root, '.vercel/output');
  // The CSP says script-src 'self': an inline script in the built page would be blocked in production.
  const page = await readFile(resolve(root, 'dist/index.html'), 'utf8');
  if (/<script(?![^>]*\ssrc\s*=)[^>]*>/i.test(page)) throw new Error("dist/index.html has an inline <script>; the Content-Security-Policy (script-src 'self') would block it. Move it to a file in public/.");
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  await cp(resolve(root, 'dist'), resolve(output, 'static'), { recursive: true });
  await writeFile(resolve(output, 'config.json'), JSON.stringify(config, null, 2) + '\n');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  await buildVercel(root, process.env.RAILWAY_API_ORIGIN);
  console.log('Prepared Vercel static frontend with Railway API routing. No server secrets are included.');
}
