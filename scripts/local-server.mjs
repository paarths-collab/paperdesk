import { localSyncEnv } from "./sync-env.mjs";
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { localEnv, root } from './local-env.mjs';
import { CONTENT_SECURITY_POLICY, PICK_HEADERS, WASM_WORKERS, WORKER_SECURITY_POLICY } from './build-vercel.mjs';

Object.assign(process.env, localEnv(), localSyncEnv(root));
process.env.NODE_ENV = 'production';
process.env.LOCAL_ONLY = 'true';
process.env.READER_USAGE_FILE = resolve(root, '.reader-data/usage.json');
const dist = resolve(root, 'dist');
const entry = resolve(root, '.server/index.js');
try { await stat(resolve(dist, 'index.html')); await stat(entry); }
catch { console.error('Build Paperdesk first: npm run build'); process.exit(1); }
const { GET, drainUsage } = await import(pathToFileURL(entry).href);
const port = Number(process.env.READER_PORT || 5173);
const host = '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) { console.error('READER_PORT must be between 1 and 65535.'); process.exit(1); }
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8' };
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  try {
    if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) { res.writeHead(403); res.end('Use the localhost address.'); return; }
    const url = new URL(req.url, `http://${req.headers.host}`);
    for (const [name, value] of Object.entries(PICK_HEADERS[url.pathname] ?? {})) res.setHeader(name, value);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
      const controller = new AbortController();
      res.on('close', () => { if (!res.writableEnded) controller.abort(); });
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const response = await GET(new Request(url, { method: req.method, headers, signal: controller.signal, ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) }));
      res.statusCode = response.status; response.headers.forEach((value, name) => res.setHeader(name, value));
      if (!response.body || req.method === 'HEAD') { res.end(); return; }
      // pipeline destroys the source when the browser goes away, which cancels the stream (and the paid OpenAI request behind it).
      pipeline(Readable.fromWeb(response.body), res).catch(() => res.destroy()); return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { allow: 'GET, HEAD' }); res.end(); return; }
    const pathname = decodeURIComponent(url.pathname);
    if (WASM_WORKERS.test(pathname)) res.setHeader('Content-Security-Policy', WORKER_SECURITY_POLICY);
    // Dotfiles, the server bundle and secrets are never part of the static root.
    if (pathname.split('/').some((part) => part.startsWith('.'))) { res.writeHead(404); res.end(); return; }
    const path = resolve(dist, pathname === '/' ? './index.html' : `.${pathname}`);
    if (!path.startsWith(dist + sep)) { res.writeHead(404); res.end(); return; }
    const bytes = await readFile(path);
    const ext = path.slice(path.lastIndexOf('.'));
    res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.statusCode = 200; res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch {
    if (!res.headersSent) { res.writeHead(404); res.end('Not found'); } else res.destroy();
  }
});
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Set READER_PORT to another port, for example 5180.` : `The local server could not start (${error.code || 'unknown error'}).`);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`Paperdesk is running locally: http://localhost:${port}`);
  console.log('Paperdesk saves locally. Automatic sync is optional in Settings.');
});
// Let a usage-file write that is already running finish (briefly) instead of exiting mid-write.
async function stop() { server.close(); server.closeAllConnections(); await Promise.resolve(drainUsage?.(3000)).catch(() => {}); process.exit(0); }
process.once('SIGINT', stop); process.once('SIGTERM', stop);
