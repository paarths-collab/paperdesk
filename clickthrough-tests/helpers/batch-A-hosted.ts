// The hosted site for batch A: a disposable database, Paperdesk's own backend (scripts/backend-server.mjs, from a copy of
// the build) and a small HTTPS front on 127.0.0.1 that stands in for the hosting provider's static pages and /api routing.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer as httpServer, request as httpRequest } from 'node:http';
import { createServer as httpsServer, request as httpsRequest } from 'node:https';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { startServer, type Started } from './servers.ts';
import { rows, select, selectParagraph, type Flow } from './harness.ts';
import { sample } from './app.ts';

const AI = process.env.CT_AI_URL!.replace(/\/$/, '');
const ATTEMPT = process.env.ATTEMPT!;
const WRAPPER = join(import.meta.dirname, 'batch-A-server.mjs');
// This machine's shell sets a proxy that Chromium would otherwise send reader.test to.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k)));
export const LAUNCH = { env, args: ['--host-resolver-rules=MAP reader.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--no-proxy-server', '--ignore-certificate-errors'] };
export const newKey = () => randomBytes(32).toString('base64url');
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function until(what: string, read: () => Promise<unknown>, timeout = 30_000) {
  const end = Date.now() + timeout;
  for (;;) {
    let last: unknown;
    try { last = await read(); if (last) return last; } catch (e) { last = (e as Error).message; }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what} (last: ${JSON.stringify(last)})`);
    await wait(200);
  }
}

/** Pretend public sites, reached only by Paperdesk's own server. `asked` holds every request they got. */
export async function pretendSites(answer: (r: { method: string; url: string }) => { status?: number; type?: string; body?: string | Buffer } = () => ({})) {
  const asked: { at: number; method: string; url: string; headers: Record<string, any>; body: string }[] = [];
  const state = { answer };
  const server = httpServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      asked.push({ at: Date.now(), method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      const a = state.answer({ method: req.method!, url: req.url! });
      res.writeHead(a.status ?? 200, { 'content-type': a.type ?? 'text/plain' }).end(a.body ?? 'ok');
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { asked, state, address: `http://127.0.0.1:${(server.address() as any).port}` };
}

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8' };

export async function hosted(f: Flow, settings: Record<string, string> = {}) {
  const admin = readFileSync(resolve(ATTEMPT, '../../../private/pg-admin.url'), 'utf8').trim();
  const name = 'ct_a_' + randomBytes(8).toString('hex');
  const adminDb = new URL(admin); if (adminDb.pathname.length < 2) adminDb.pathname = '/postgres';
  const sqlAdmin = postgres(adminDb.href, { max: 1, onnotice: () => {} });
  await sqlAdmin.unsafe(`CREATE DATABASE ${name}`);
  const dbUrl = new URL(admin); dbUrl.pathname = '/' + name;
  const sql = postgres(dbUrl.href, { max: 2, onnotice: () => {} });

  const tls = join(ATTEMPT, 'tls'); mkdirSync(tls, { recursive: true });
  const keyFile = join(tls, 'key.pem'), certFile = join(tls, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '1', '-subj', '/CN=reader.test', '-addext', 'subjectAltName=DNS:reader.test,DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });
  const cert = readFileSync(certFile), tlsKey = readFileSync(keyFile);

  const pretend = await pretendSites();
  let password = newKey();
  const env = () => ({ CT_SCRIPT: 'scripts/backend-server.mjs', PRETEND_SITES: pretend.address, READER_ACCESS_KEY: password, NEON_DATABASE_URL: dbUrl.href, AI_BASE_URL: `${AI}/v1`, AI_FORM: 'chat', AI_MODEL_QUICK: 'stand-in-quick', AI_MODEL_DEEPER: 'stand-in-deeper', ...settings });
  let backend: Started = await startServer('hosted', env(), { script: WRAPPER, ready: '/api/health' });
  const dir = backend.dir, dist = join(dir, 'dist');
  const { CONTENT_SECURITY_POLICY } = await import(pathToFileURL(join(dir, 'scripts/build-vercel.mjs')).href);

  let frozen = false;
  const front = httpsServer({ key: tlsKey, cert }, (req, res) => {
    const path = new URL(req.url!, 'https://front').pathname;
    if (path === '/api' || path.startsWith('/api/')) {
      // While the test is cleaning up, calls are left unanswered so that no late error is made by the cleanup itself.
      if (frozen) return;
      const pass = httpRequest({ host: '127.0.0.1', port: backend.port, method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode!, r.headers); r.pipe(res); });
      pass.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(pass);
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    let file = resolve(dist, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)));
    let bytes: Buffer | undefined;
    try { if (file.startsWith(dist + sep)) bytes = readFileSync(file); } catch {}
    if (!bytes && !path.startsWith('/assets/')) { file = join(dist, 'index.html'); bytes = readFileSync(file); }
    if (!bytes) { res.writeHead(404); res.end('Not found'); return; }
    res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.end(req.method === 'HEAD' ? undefined : bytes);
  });
  await new Promise<void>((ok) => front.listen(0, '127.0.0.1', ok));
  const frontPort = (front.address() as any).port;
  const origin = `https://reader.test:${frontPort}`;

  /** A request from outside the browser, through the front. */
  function api(method: string, path: string, headers: Record<string, string> = {}, body?: string | Buffer) {
    return new Promise<{ status: number; body: string; headers: Record<string, any> }>((ok, fail) => {
      const r = httpsRequest({ host: '127.0.0.1', port: frontPort, method, path, ca: cert, servername: 'reader.test', headers: { host: `reader.test:${frontPort}`, ...headers, ...(body !== undefined && { 'content-length': String(Buffer.byteLength(body)) }) } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => ok({ status: res.statusCode!, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }));
      });
      r.on('error', fail);
      r.end(body);
    });
  }

  // What the hosted origin answered badly, per page. The harness itself only watches CT_BASE_URL's origin.
  const problems: { page: string; signedIn: boolean; what: string }[] = [];
  const state = new WeakMap<any, { label: string; signedIn: boolean }>();
  function watch(page: any, label: string) {
    const s = { label, signedIn: false }; state.set(page, s);
    const ours = (u: string) => u.startsWith(origin) || u.startsWith(`https://localhost:${frontPort}`);
    page.on('response', (r: any) => { if (ours(r.url()) && r.status() >= 400) problems.push({ page: s.label, signedIn: s.signedIn, what: `${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}` }); });
    // Paperdesk leaves the body of some /api/session answers unread, and its 15 s AbortSignal then ends the request
    // ("net::ERR_ABORTED") although it was answered. Only those are set aside.
    const answered = new WeakSet<object>();
    page.on('response', (r: any) => { if (ours(r.url())) answered.add(r.request()); });
    page.on('requestfailed', (r: any) => { if (ours(r.url()) && !(answered.has(r) && new URL(r.url()).pathname === '/api/session' && r.failure()?.errorText === 'net::ERR_ABORTED')) problems.push({ page: s.label, signedIn: s.signedIn, what: `${r.method()} ${new URL(r.url()).pathname} failed ${r.failure()?.errorText}` }); });
    return page;
  }

  async function profile(label: string) {
    const { context, page } = await f.reader({ ignoreHTTPSErrors: true });
    watch(page, label);
    return { context, page };
  }

  const passwordBox = (page: any) => page.getByLabel('Password', { exact: true });
  /** Fills in the sign-in screen and presses Sign in. Does not wait for the result. */
  async function submit(page: any, secret: string, opts: { remember?: boolean; sync?: boolean } = {}) {
    await passwordBox(page).fill(secret);
    await page.getByRole('checkbox', { name: /Remember this device/ }).setChecked(!!opts.remember);
    await page.getByRole('checkbox', { name: 'Keep this device in sync with my library' }).setChecked(opts.sync !== false);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  const opened = async (page: any) => { await page.locator('main.login').waitFor({ state: 'detached' }); if (state.has(page)) state.get(page)!.signedIn = true; };
  async function signIn(page: any, opts: { remember?: boolean; sync?: boolean } = {}) {
    await page.goto(origin + '/');
    await submit(page, password, opts);
    await opened(page);
  }

  const lastSync = (page: any): Promise<number> => page.evaluate(() => Number(localStorage.getItem('reader:last-sync')) || 0);
  const outbox = async (page: any) => (await rows(page, 'outbox')).length;
  /** Waits for a sync that finished after now with nothing left to send. */
  async function synced(page: any, timeout = 45_000) {
    const from = Date.now();
    await until('a finished sync', async () => (await lastSync(page)) > from && (await outbox(page)) === 0, timeout);
  }

  async function addItem(page: any, marker: string) {
    const { title, text } = sample(marker);
    await page.goto(`${origin}/#/add?tab=file`);
    await page.locator('main input[type=file]').first().setInputFiles({ name: `sample-${marker}.md`, mimeType: 'text/markdown', buffer: Buffer.from(text) });
    await page.locator('.result').waitFor();
    await page.getByRole('button', { name: 'Save & read' }).first().click();
    await page.waitForURL(/#\/read\//);
    await page.locator('article p', { hasText: 'laconic' }).waitFor();
    return { id: decodeURIComponent(page.url().split('#/read/')[1].split(/[?/]/)[0]), title };
  }
  async function openReader(page: any, id: string) {
    await page.goto(`${origin}/#/read/${encodeURIComponent(id)}`);
    await page.locator('article p', { hasText: 'laconic' }).waitFor();
  }
  async function highlight(page: any, words: string) {
    await select(page, words);
    await page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: /^Highlight/ }).click();
  }
  async function newNote(page: any, text: string) {
    await page.goto(`${origin}/#/notes`);
    await page.getByRole('button', { name: 'New note' }).first().click();
    const box = page.getByRole('textbox', { name: 'Note', exact: true });
    await box.click();
    await page.keyboard.insertText(text);
    await until('the note to be saved', async () => (await liveNotes(page, text)) === 1, 15_000);
  }
  const liveNotes = async (page: any, text: string) => (await rows(page, 'notes')).filter((n: any) => !n.deleted && n.text?.includes(text)).length;
  const docRow = async (page: any, id: string) => (await rows(page, 'docs')).find((d: any) => d.id === id);

  /** Lists what the hosted origin answered badly, except what `allowed` explains. A signed-out page asking for its session is expected to get 401. */
  async function verdict(allowed: (p: { page: string; signedIn: boolean; what: string }) => boolean = () => false) {
    f.note('bad answers from the hosted origin', problems.map((p) => `${p.page}${p.signedIn ? '' : ' (signed out)'}: ${p.what}`));
    await f.check('no unexpected errors from the hosted origin', [], async () => problems.filter((p) => !(!p.signedIn && p.what === 'GET /api/session 401') && !allowed(p)).map((p) => `${p.page}: ${p.what}`), 500);
  }
  // A signed-out start asks for the session and is told 401; the browser also writes that to its console, without the path.
  f.allow((p) => /^console error: Failed to load resource: the server responded with a status of 401/.test(p), 'signed-out session question; every 401 is checked by path in the hosted-origin list');
  f.note('setup', 'Hosted backend from a copy of the build with a throwaway database; the HTTPS front at reader.test is a test stand-in for the hosting provider\'s static pages and /api routing. The backend can reach no outside site.');

  return {
    origin, frontPort, certFile, sql, api, pretend, problems, profile, watch, submit, opened, signIn, passwordBox, lastSync, outbox, synced, addItem, openReader, highlight, newNote, liveNotes, docRow, verdict,
    get password() { return password; },
    get backend() { return backend; },
    dir,
    /** The same database and build under another password, as after a rotation. */
    async rotate() {
      await backend.stop();
      password = newKey();
      backend = await startServer('hosted-rotated', env(), { script: WRAPPER, ready: '/api/health', dir });
    },
    async close() {
      frozen = true;
      try { await backend.stop(); } finally {
        rmSync(keyFile, { force: true });
        await sql.end({ timeout: 2 }).catch(() => {});
        await sqlAdmin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
        await sqlAdmin.end({ timeout: 2 }).catch(() => {});
      }
    },
  };
}
export type Hosted = Awaited<ReturnType<typeof hosted>>;
export { selectParagraph };
