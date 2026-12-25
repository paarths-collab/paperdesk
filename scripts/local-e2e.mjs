import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { once } from 'node:events';
import { root } from './local-env.mjs';

const probe = createServer();
await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const child = spawn(process.execPath, ['scripts/local-server.mjs'], {
  cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, READER_PORT: String(port), OPENAI_API_KEY: '', DATABASE_URL: 'retired-invalid-url', READER_ACCESS_KEY: 'retired-invalid-key' },
});
const exited = once(child, 'exit');
let output = ''; child.stdout.on('data', b => { output += b; }); child.stderr.on('data', b => { output += b; });
const base = `http://127.0.0.1:${port}`;
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error('Built local server exited before startup.');
    try { ready = (await fetch(base + '/api/health')).ok; } catch {}
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'local server starts without a database or device key');
  const page = await fetch(base); assert.equal(page.status, 200);
  const html = await page.text(); assert.match(html, /<div id="root">/);
  assert.doesNotMatch(html, /(src|href)="(https?:)?\/\//, 'the page loads nothing from other sites');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  const csp = page.headers.get('content-security-policy') || '';
  for (const directive of ["default-src 'self'", "script-src 'self'", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'self'", "font-src 'self'", "media-src 'self' blob:"]) assert.ok(csp.includes(directive), `CSP has ${directive}`);
  assert.doesNotMatch(csp.match(/script-src [^;]*/)[0], /unsafe-inline|unsafe-eval/);
  assert.doesNotMatch(csp.match(/style-src [^;]*/)[0], /https?:/, 'typefaces come from the app itself');
  for (const path of ['/.env.local', '/.server/index.js', '/.reader-data/usage.json', '/.reader-data/private-setup-link.txt', '/.reader-data/hosted-access.env']) assert.equal((await fetch(base + path)).status, 404);
  const library = await fetch(base + '/api/library?status=1');
  assert.equal(library.status, 410); assert.equal((await library.json()).localOnly, true);
  const usage = await fetch(base + '/api/ai/usage'); assert.equal(usage.status, 200);
  assert.equal(usage.headers.get('cache-control'), 'no-store');
  assert.equal((await usage.json()).available, false);
  const voice = await fetch(base + '/api/transcribe', { method: 'POST', headers: { 'content-type': 'audio/webm', origin: base }, body: 'synthetic audio' });
  assert.equal(voice.status, 503); assert.equal((await voice.json()).code, 'not-set-up');
  for (const headers of [{ origin: 'https://other.example' }, { 'sec-fetch-site': 'cross-site' }, { referer: 'http://localhost:9999/' }]) {
    const denied = await fetch(base + '/api/transcribe', { method: 'POST', headers, body: 'synthetic' });
    assert.equal(denied.status, 403);
    const sync = await fetch(base + '/api/sync', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(sync.status, 403);
  }
  // Pictures for reading offline: for the app itself only, and never from this computer or its network.
  const picture = (address, headers = { 'x-paperdesk': '1' }, method = 'GET') => fetch(`${base}/api/picture?url=${encodeURIComponent(address)}`, { method, headers }).then(r => r.status);
  assert.equal(await picture('https://example.com/a.png', {}), 403);
  assert.equal(await picture('https://example.com/a.png', undefined, 'POST'), 405);
  for (const address of ['', 'file:///etc/passwd', `http://127.0.0.1:${port}/icons/icon-192.png`, 'http://localhost/a.png', 'http://[::1]/a.png', 'http://169.254.169.254/latest/meta-data', 'http://10.0.0.1/a.png']) assert.equal(await picture(address), 400, `“${address}” is refused`);
  // Raw requests: fetch() would normalise the path and refuse to send a custom Host header.
  const raw = (path, host) => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: host ? { host } : {} }, res => {
      let body = ''; res.setEncoding('utf8'); res.on('data', c => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject); req.end();
  });
  for (const host of ['rebind.example', `localhost:${port + 1}`, `127.0.0.1.evil.example:${port}`, `localhost.evil.example:${port}`, 'localhost']) {
    const bad = await raw('/', host); assert.equal(bad.status, 403, `Host ${host} is refused`);
    assert.equal((await raw('/api/ai/usage', host)).status, 403, `Host ${host} is refused for the API`);
  }
  assert.equal((await raw('/', `localhost:${port}`)).status, 200);
  // Encoded and odd paths never leave dist/ (each one has to be a 404, never file contents).
  for (const path of ['/%2e%2e%2fpackage.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/%2e%2e%2f%2e%2e%2fetc/passwd', '/assets/..%2f..%2fpackage.json',
    '/%2e%2e%2f.server/index.js', '/%2e%2e%2f.env.local', '/%2e%env.local', '/%00', '/..%5cpackage.json', '/%2fpackage.json']) {
    const traversal = await raw(path); assert.equal(traversal.status, 404, `${path} is not served`);
    assert.doesNotMatch(traversal.body, /"name"\s*:|OPENAI_API_KEY|root:/);
  }
  assert.match(output, /Automatic sync is optional/);
  console.log('Built local server passed: notes app, no database/pairing, local API, origin protection, picture addresses, Host and traversal rejection, CSP, private files, and missing-key feedback.');
} finally {
  if (child.exitCode === null) child.kill('SIGTERM');
  await exited;
}
