// Extra Paperdesk servers a test starts for itself: a fresh copy of the current build, so that its data folder
// (.reader-data) and settings are its own and no other batch or server sees them.
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..', '..');
/** Where the copies live: the run folder (private, git-ignored), given by the attempt script. */
const PLACE = process.env.CT_SERVERS_DIR || join(process.env.ATTEMPT || '/tmp', 'servers');

export async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((ok, fail) => { probe.once('error', fail); probe.listen(0, '127.0.0.1', ok); });
  const port = (probe.address() as any).port; await new Promise((ok) => probe.close(ok)); return port;
}

const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);

/** A fresh copy of the build in its own folder. The hashes show it is the same build the repository has. */
export function copyBuild(name: string) {
  mkdirSync(PLACE, { recursive: true });
  const dir = mkdtempSync(join(PLACE, `${name}-`));
  for (const part of ['scripts', 'dist', '.server', 'package.json']) cpSync(join(REPO, part), join(dir, part), { recursive: true });
  const same = ['dist/index.html', '.server/index.js'].every((f) => hash(join(dir, f)) === hash(join(REPO, f)));
  if (!same) throw new Error('the copy differs from the current build');
  return dir;
}

export type Started = { url: string; port: number; pid: number; dir: string; child: ChildProcess; output: () => string; stop: () => Promise<void> };

/** Starts one of the copy's scripts (local-server.mjs by default) with exactly these settings and waits until it answers. */
export async function startServer(name: string, env: Record<string, string>, options: { script?: string; ready?: string; dir?: string } = {}): Promise<Started> {
  const dir = options.dir ?? copyBuild(name);
  const port = Number(env.READER_PORT || env.PORT) || await freePort();
  const script = options.script ?? 'scripts/local-server.mjs';
  // Only what the test names, plus what Node needs: no keys from this machine's environment reach the copy.
  const clean: Record<string, string> = { PATH: process.env.PATH!, HOME: process.env.HOME!, OPENAI_API_KEY: '', AI_BASE_URL: '', READER_PORT: String(port), PORT: String(port), ...env };
  const child = spawn(process.execPath, [script], { cwd: dir, env: clean, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout!.on('data', (b) => { output += b; }); child.stderr!.on('data', (b) => { output += b; });
  const url = `http://127.0.0.1:${port}`;
  const ready = options.ready ?? '/';
  let up = false;
  for (let i = 0; i < 150 && child.exitCode === null; i++) {
    try { const r = await fetch(url + ready, { headers: { host: `127.0.0.1:${port}` } }); if (r.status < 500) { up = true; break; } } catch {}
    await new Promise((ok) => setTimeout(ok, 100));
  }
  const log = join(process.env.ATTEMPT || PLACE, 'services.log');
  appendFileSync(log, `${new Date().toISOString()} started ${name} pid ${child.pid} port ${port} script ${script} dir ${dir} settings ${Object.keys(env).join(',')}\n`);
  if (!up) { child.kill('SIGTERM'); throw new Error(`${name} did not start: ${output.slice(-400)}`); }
  const exited = new Promise<void>((ok) => child.once('exit', () => ok()));
  return {
    url, port, pid: child.pid!, dir, child, output: () => output,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) { child.kill('SIGTERM'); await Promise.race([exited, new Promise((ok) => setTimeout(ok, 5000))]); }
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      appendFileSync(log, `${new Date().toISOString()} stopped ${name} pid ${child.pid}\n`);
    },
  };
}
