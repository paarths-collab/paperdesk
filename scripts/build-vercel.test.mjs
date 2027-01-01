import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildVercel, frontendConfig, CONTENT_SECURITY_POLICY } from './build-vercel.mjs';

test('Vercel output routes APIs to Railway before the SPA and never includes secrets or backend code', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'reader-vercel-'));
  try {
    await mkdir(join(dir, 'dist/assets'), { recursive: true });
    await writeFile(join(dir, 'dist/index.html'), '<div id="root"></div>');
    await writeFile(join(dir, 'dist/assets/app.js'), 'public frontend');
    await writeFile(join(dir, '.env.local'), 'OPENAI_API_KEY=synthetic-private-fixture');
    await mkdir(join(dir, '.server')); await writeFile(join(dir, '.server/index.js'), 'private server code');
    await buildVercel(dir, 'https://paperdesk-backend.up.railway.app');
    const output = join(dir, '.vercel/output');
    assert.deepEqual((await readdir(output)).sort(), ['config.json', 'static']);
    assert.deepEqual((await readdir(join(output, 'static'))).sort(), ['assets', 'index.html']);
    const config = JSON.parse(await readFile(join(output, 'config.json'), 'utf8'));
    const apiIndex = config.routes.findIndex(r => r.src === '/api/(.*)');
    assert.equal(config.routes[apiIndex].dest, 'https://paperdesk-backend.up.railway.app/api/$1');
    assert.ok(apiIndex < config.routes.findIndex(r => r.handle === 'filesystem'));
    assert.equal(config.routes[apiIndex].headers['Cache-Control'], 'no-store');
    assert.equal(config.routes[apiIndex].headers['x-vercel-enable-rewrite-caching'], '0');
    const spa = config.routes.find(r => r.dest === '/index.html');
    assert.ok(config.routes.indexOf(spa) > config.routes.findIndex(r => r.handle === 'filesystem'));
    const fallback = new RegExp(spa.src);
    assert.ok(fallback.test('/read/abc') && fallback.test('/') && fallback.test('/notes'));
    assert.ok(!fallback.test('/assets/missing-hash.js'), 'a missing asset must 404, not get index.html');
    assert.doesNotMatch(JSON.stringify(config), /synthetic-private|private server/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('rejects missing, insecure or credential-bearing backend configuration before deployment', () => {
  for (const origin of [undefined, '', 'http://api.example.com', 'https://user:secret@api.example.com', 'https://localhost', 'https://127.0.0.1', 'https://api.example.com/api', 'https://api.example.com?token=x', 'https://api.example.com/#secret']) assert.throws(() => frontendConfig(origin));
});

test('sets the CSP, security headers and caching where Vercel applies them (the Build Output config)', () => {
  const { routes } = frontendConfig('https://paperdesk-backend.up.railway.app');
  const all = routes.find(r => r.src === '/(.*)');
  assert.equal(all.continue, true);
  assert.equal(all.headers['Content-Security-Policy'], CONTENT_SECURITY_POLICY);
  assert.equal(all.headers['X-Content-Type-Options'], 'nosniff');
  const csp = Object.fromEntries(CONTENT_SECURITY_POLICY.split('; ').map(d => [d.split(' ')[0], d.split(' ').slice(1)]));
  assert.deepEqual(csp['script-src'], ["'self'"]);
  assert.deepEqual(csp['connect-src'], ["'self'"]);
  assert.deepEqual(csp['frame-ancestors'], ["'none'"]);
  assert.deepEqual(csp['object-src'], ["'none'"]);
  // The typefaces come with the app: no other site is asked for styles or fonts, and none may be.
  assert.deepEqual(csp['font-src'], ["'self'"]);
  assert.deepEqual(csp['style-src'], ["'self'", "'unsafe-inline'"]);
  // Only the two pages for choosing files may talk to another site, and they load no styles or fonts from one.
  const pick = routes.filter(r => r.src?.startsWith('/pick/'));
  assert.equal(pick.length, 2);
  assert.doesNotMatch(JSON.stringify(routes.filter(r => !pick.includes(r))), /googleapis|gstatic|dropbox/);
  for (const r of pick) assert.match(r.headers['Content-Security-Policy'], /default-src 'none'; style-src 'self';/);
  assert.ok(csp['worker-src'].includes('blob:') && csp['img-src'].includes('data:'));
  assert.ok(csp['media-src']?.includes('blob:'), 'saved voice recordings must be playable');
  // The looser rule for the two workers holds for exactly those files, not for any address with such a name inside.
  const worker = routes.find(r => r.headers?.['Content-Security-Policy']?.includes('wasm-unsafe-eval'));
  assert.ok(new RegExp(worker.src).test('/ocr/worker.min.js') && new RegExp(worker.src).test('/assets/pdf.worker.min-a1.mjs'));
  assert.ok(!new RegExp(worker.src).test('/x/ocr/worker.min.js') && !new RegExp(worker.src).test('/ocr/worker.min.js.map'));
  const sw = routes.find(r => r.src === '/sw.js');
  assert.equal(sw.headers['Cache-Control'], 'no-cache');
  assert.equal(sw.continue, true);
  // Long-lived caching only for files that exist (after handle: hit), never for a 404.
  const hit = routes.findIndex(r => r.handle === 'hit');
  const assets = routes.findIndex(r => r.src === '/assets/(.*)');
  assert.ok(hit > -1 && assets > hit);
  assert.equal(routes[assets].headers['Cache-Control'], 'public, max-age=31536000, immutable');
  assert.equal(routes[assets].continue, true);
});
test('refuses to publish a page with an inline script, which the CSP would block', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'reader-vercel-'));
  try {
    await mkdir(join(dir, 'dist'), { recursive: true });
    await writeFile(join(dir, 'dist/index.html'), '<script src="/boot.js"></script><script type="module" src="/assets/a.js"></script>');
    await buildVercel(dir, 'https://paperdesk-backend.up.railway.app');
    await writeFile(join(dir, 'dist/index.html'), '<script>window.x = 1</script>');
    await assert.rejects(buildVercel(dir, 'https://paperdesk-backend.up.railway.app'), /inline <script>/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
