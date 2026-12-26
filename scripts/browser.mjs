// What the checks in a real browser share: finding Playwright, a free port, Paperdesk's own server, and a list of what went wrong.
import { execSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { root } from './local-env.mjs';

/** Playwright isn't a dependency of this project. Null when it is neither here nor installed for the whole computer. */
export async function findPlaywright() {
  const places = [() => import('playwright'), () => createRequire(execSync('npm root --global', { encoding: 'utf8' }).trim() + '/')('playwright')];
  for (const place of places) try { const found = await place(); return found.chromium ?? found.default.chromium; } catch { /* look in the next place */ }
  return null;
}

export async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close(); await once(probe, 'close');
  return port;
}

/** Paperdesk's server as it was built, in a process of its own and without a key for AI. The answer stops it. */
export async function startServer(port, { script = fileURLToPath(new URL('./local-server.mjs', import.meta.url)), args = [], env = {} } = {}) {
  const child = spawn(process.execPath, [script, ...args], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, READER_PORT: String(port), OPENAI_API_KEY: '', ...env } });
  const gone = once(child, 'exit');
  for (let i = 0; ; i++) {
    if (child.exitCode !== null) throw new Error('The server stopped. Run npm run build first.');
    if (await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 80) throw new Error('The server did not start.');
    await new Promise((done) => setTimeout(done, 100));
  }
  return async () => { child.kill('SIGTERM'); await gone; };
}

/** Writes down every error a page reports. Not an error: a request that fails, which the browser always mentions, and that a saved
 *  page may not set its own base address. */
export function watch(page, problems) {
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_|base-uri/.test(m.text())) problems.push(m.text()); });
  page.setDefaultTimeout(15_000);
  return page;
}
