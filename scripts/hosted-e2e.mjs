import { startTestPostgres } from './test-postgres.mjs';
import postgres from 'postgres';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = await mkdtemp(join(tmpdir(), 'reader-hosted-'));
const key = 'synthetic-hosted-integration-private-key-12345678';
const day = new Date().toISOString().slice(0, 10);
const baseEnv = { ...process.env, NODE_ENV: 'production', LOCAL_ONLY: 'true', OPENAI_API_KEY: '', READER_ACCESS_KEY: key,
  READER_DATA_DIR: '', RAILWAY_ENVIRONMENT_ID: 'synthetic-test', RAILWAY_VOLUME_MOUNT_PATH: '', NEON_DATABASE_URL: '' };
async function freePort() {
  const probe = createServer();
  await new Promise((ok, fail) => { probe.once('error', fail); probe.listen(0, '127.0.0.1', ok); });
  const port = probe.address().port; await new Promise(ok => probe.close(ok)); return port;
}
async function start(extra = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ['scripts/backend-server.mjs'], { cwd: root, env: { ...baseEnv, PORT: String(port), ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = once(child, 'exit');
  let output = ''; child.stdout.on('data', b => { output += b; }); child.stderr.on('data', b => { output += b; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80 && child.exitCode === null; i++) {
    try { if ((await fetch(url + '/api/health')).ok) break; } catch {}
    await new Promise(ok => setTimeout(ok, 100));
  }
  return { child, url, output: () => output, exited, stop: async () => { if (child.exitCode === null) child.kill('SIGTERM'); await exited; } };
}
let backend, cluster;
try {
  cluster = await startTestPostgres();
  baseEnv.NEON_DATABASE_URL = await cluster.createDatabase();
  const bad = await start({ READER_ACCESS_KEY: '' });
  try { assert.notEqual(bad.child.exitCode, null); assert.match(bad.output(), /Set READER_ACCESS_KEY/); } finally { await bad.stop(); }
  const missing = await start({ NEON_DATABASE_URL: '' });
  try { assert.notEqual(missing.child.exitCode, null); assert.match(missing.output(), /Set NEON_DATABASE_URL/); } finally { await missing.stop(); }
  const invalid = await start({ NEON_DATABASE_URL: 'private-invalid-value' });
  try {
    assert.notEqual(invalid.child.exitCode, null);
    assert.match(invalid.output(), /could not initialize Neon \[configuration\]/);
    assert.doesNotMatch(invalid.output(), /private-invalid-value/);
  } finally { await invalid.stop(); }
  const badLogin = new URL(baseEnv.NEON_DATABASE_URL);
  badLogin.password = 'synthetic-wrong-password';
  const denied = await start({ NEON_DATABASE_URL: badLogin.href });
  try {
    assert.notEqual(denied.child.exitCode, null);
    assert.match(denied.output(), /could not initialize Neon \[connection\] \(28P01\)/);
    assert.ok(!denied.output().includes(badLogin.password));
    assert.ok(!denied.output().includes(badLogin.pathname.slice(1)));
  } finally { await denied.stop(); }
  // A new installation starts with no Railway volume.
  backend = await start();
  assert.equal((await fetch(backend.url + '/api/health')).status, 200);
  await backend.stop();
  baseEnv.NEON_DATABASE_URL = await cluster.createDatabase();
  // An existing volume must retain the pinned library ID, cursor and counters.
  const legacy = new DatabaseSync(join(dir, 'library.sqlite'));
  legacy.exec(`CREATE TABLE identity (singleton INTEGER PRIMARY KEY, id TEXT NOT NULL);
    INSERT INTO identity VALUES (1, 'original-library');
    CREATE TABLE items (rev INTEGER PRIMARY KEY AUTOINCREMENT, collection TEXT, id TEXT, v TEXT, payload TEXT, checksum TEXT);`);
  const old = JSON.stringify({ id: 'old', title: 'Before migration', updatedAt: 1 });
  legacy.prepare("INSERT INTO items VALUES (8, 'notes', 'old', 'original', ?, ?)").run(
    gzipSync(old).toString('base64'), createHash('sha256').update(old).digest('hex'));
  legacy.close();
  await writeFile(join(dir, 'usage.json'), JSON.stringify({ day, counts: { quick: 7, deeper: 1, web: 0, voice: 2 } }));
  backend = await start({ RAILWAY_VOLUME_MOUNT_PATH: dir });
  assert.equal((await fetch(backend.url + '/api/health')).status, 200);
  const headers = { authorization: `Bearer ${key}`, origin: 'https://reader.example.com' };
  assert.equal((await fetch(backend.url + '/api/access')).status, 401);
  assert.equal((await fetch(backend.url + '/api/ai/usage')).status, 401);
  // Pictures: signed in, asked for by the app itself, and from a public address.
  const picture = (headers = {}) => fetch(backend.url + '/api/picture?url=https%3A%2F%2F127.0.0.1%2Fa.png', { headers }).then(r => r.status);
  assert.deepEqual([await picture(), await picture(headers), await picture({ ...headers, 'x-paperdesk': '1' })], [401, 403, 400]);
  const access = await fetch(backend.url + '/api/access', { headers });
  assert.equal(access.status, 200); assert.equal((await access.json()).mode, 'private');
  assert.equal(access.headers.get('cache-control'), 'no-store');
  assert.equal(access.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
  // Browser sessions use the same password but only send it during sign-in.
  const browser = { 'x-paperdesk': '1', 'sec-fetch-site': 'same-origin' };
  const session = (headers, method = 'GET', path = '/api/session') => fetch(backend.url + path, { method, headers });
  const credentials = { ...browser, ...headers };
  assert.equal((await session(browser)).status, 401);
  assert.equal((await session({ ...browser, authorization: 'Bearer incorrect' }, 'POST')).status, 401);
  assert.equal((await session({ ...credentials, 'sec-fetch-site': 'cross-site' }, 'POST')).status, 401);
  const login = await session({ ...credentials, 'x-paperdesk-remember': '1' }, 'POST');
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /^__Host-paperdesk=r\.[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
  assert.ok(!cookie.includes(key));
  const signedIn = { ...browser, cookie: cookie.split(';')[0] };
  assert.equal((await session(signedIn)).status, 200);
  assert.equal((await session(signedIn, 'POST')).status, 401);
  assert.equal((await session({ cookie: signedIn.cookie })).status, 401);
  assert.equal((await session({ ...signedIn, 'sec-fetch-site': 'cross-site' })).status, 401);
  assert.equal((await session(signedIn, 'GET', '/api/ai/usage')).status, 200);
  const phone = await session(credentials, 'POST');
  assert.doesNotMatch(phone.headers.get('set-cookie'), /Max-Age/);
  const mobile = { ...browser, cookie: phone.headers.get('set-cookie').split(';')[0] };
  assert.notEqual(mobile.cookie, signedIn.cookie);
  assert.equal((await fetch(backend.url + '/api/sync', {
    method: 'POST', headers: { ...mobile, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'pull', after: 0, library: '' }),
  })).status, 200);
  const logout = await session(signedIn, 'POST', '/api/logout');
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await session(signedIn)).status, 401);
  assert.equal((await session(mobile)).status, 200);
  // A remembered device that is used with less than three weeks left is given a new end and a new cookie.
  const sql = postgres(baseEnv.NEON_DATABASE_URL, { max: 1 }), DAY = 86_400_000;
  const again = await session({ ...credentials, 'x-paperdesk-remember': '1' }, 'POST');
  const kept = { ...browser, cookie: again.headers.get('set-cookie').split(';')[0] };
  assert.equal((await session(kept)).headers.get('set-cookie'), null);
  await sql`UPDATE reader_sessions SET expires = ${Date.now() + 2 * 3_600_000}`;
  const renewed = await session(kept);
  assert.match(renewed.headers.get('set-cookie'), /Max-Age=2592000$/);
  assert.ok((await renewed.json()).expires > Date.now() + 29 * DAY);
  const short = await session(mobile);
  assert.equal(short.headers.get('set-cookie'), null);
  assert.ok((await short.json()).expires < Date.now() + DAY);
  await sql.end();
  const aiSettings = () => fetch(backend.url + '/api/ai/settings', { headers }).then(r => r.json());
  assert.equal((await fetch(backend.url + '/api/ai/settings')).status, 401);
  const models = { ...(await aiSettings()).preferences, quick: 'gpt-6.2-sol', budgetCents: 529 };
  assert.equal((await fetch(backend.url + '/api/ai/settings', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(models),
  })).status, 200);
  const limits = { quick: 6, deeper: 12, web: 7, voice: 0 };
  assert.equal((await fetch(backend.url + '/api/ai/settings', {
    method: 'POST', headers: { ...mobile, 'content-type': 'application/json' }, body: JSON.stringify({ limits }),
  })).status, 200);
  assert.deepEqual((await aiSettings()).limits, limits);
  const usage = await fetch(backend.url + '/api/ai/usage', { headers });
  assert.equal(usage.status, 200);
  const counters = await usage.json();
  assert.deepEqual(counters.quick, { used: 7, limit: 6 });
  assert.deepEqual(counters.voice, { used: 2, limit: 0 });
  const voice = await fetch(backend.url + '/api/transcribe', { method: 'POST', headers: { ...headers, 'content-type': 'audio/webm' }, body: 'synthetic audio' });
  assert.equal(voice.status, 503); assert.equal((await voice.json()).code, 'not-set-up');
  assert.equal((await fetch(backend.url + '/api/transcribe', { method: 'POST', body: 'synthetic' })).status, 401);
  for (const path of ['/', '/.env.local', '/.server/index.js', '/usage.json']) assert.equal((await fetch(backend.url + path)).status, 404);
  const sync = (body, token = key) => fetch(backend.url + '/api/sync', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const first = { action: 'pull', after: 0, library: '' };
  assert.equal((await sync(first, 'invalid')).status, 401);
  const initial = await (await sync(first)).json();
  assert.equal(initial.library, 'original-library');
  assert.equal(initial.changes[0].rev, 8);
  assert.equal(initial.changes[0].id, 'old');
  const text = JSON.stringify({ id: 'example', title: 'An example', updatedAt: 123 });
  const payload = gzipSync(text).toString('base64');
  const checksum = createHash('sha256').update(text).digest('hex');
  const change = { table: 'notes', id: 'example', v: 'test-write', base: 0, payload, checksum };
  const stored = await sync({ action: 'push', library: initial.library, writes: [change] });
  assert.equal(stored.status, 200);
  assert.equal((await stored.json()).revisions[0], 9);
  assert.equal((await sync({ action: 'push', library: initial.library, writes: [change, change] })).status, 400);
  assert.ok(!backend.output().includes(baseEnv.NEON_DATABASE_URL));
  await backend.stop();
  backend = await start({ RAILWAY_VOLUME_MOUNT_PATH: dir });
  assert.equal((await (await sync(first)).json()).changes.length, 2);
  assert.doesNotMatch(backend.output(), new RegExp(key));
  await backend.stop(); backend = await start();
  assert.equal((await session(mobile)).status, 200);
  assert.deepEqual((await aiSettings()).preferences, models);
  assert.deepEqual((await aiSettings()).limits, limits);
  assert.equal((await (await fetch(backend.url + '/api/ai/usage', { headers })).json()).quick.used, 7);
  const restored = await (await sync({ ...first, library: initial.library, after: 8 })).json();
  assert.equal(restored.library, initial.library);
  assert.equal(restored.changes[0].payload, payload);
  assert.equal(restored.changes[0].checksum, checksum);
  // Two writers racing from the same base must never both win.
  const attempts = await Promise.all(['a', 'b'].map(async title => {
    const data = JSON.stringify({ id: change.id, updatedAt: 124, title });
    const write = { ...change, v: title, base: 9, payload: gzipSync(data).toString('base64'), checksum: createHash('sha256').update(data).digest('hex') };
    const res = await sync({ action: 'push', library: initial.library, writes: [write] });
    return (await res.json()).revisions[0];
  }));
  assert.deepEqual(attempts.sort(), [0, 10]);
  await backend.stop();
  backend = await start({ READER_ACCESS_KEY: key + '-rotated' });
  assert.equal((await session(mobile)).status, 401);
  await backend.stop();
  const other = new DatabaseSync(join(dir, 'library.sqlite'));
  other.exec("UPDATE identity SET id='wrong-library'");
  other.close();
  backend = await start({ RAILWAY_VOLUME_MOUNT_PATH: dir });
  assert.notEqual(backend.child.exitCode, null);
  assert.match(backend.output(), /could not initialize Neon \[legacy import\]/);
  assert.ok(!backend.output().includes(dir));
  console.log('Hosted backend passed private access, PostgreSQL persistence, SQLite upgrade, concurrency and secret isolation checks.');
} finally {
  if (backend) await backend.stop();
  await cluster?.stop();
  await rm(dir, { recursive: true, force: true });
}
