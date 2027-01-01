import { createServer, request } from 'node:http';
import { flow, BASE } from './helpers/harness.ts';
import { usage } from './helpers/app.ts';
import { go } from './helpers/batch-F.ts';
const AI_BODY = JSON.stringify({ task: 'ask', prompt: 'Say hello', context: [], history: [], model: 'quick' });
const SYNC_BODY = JSON.stringify({ action: 'pull', after: 0, library: '' });
const calls = [
  { path: '/api/ai', method: 'POST', type: 'application/json', body: AI_BODY },
  { path: '/api/transcribe', method: 'POST', type: 'audio/wav', body: 'RIFF0000WAVEfake' },
  { path: '/api/sync', method: 'POST', type: 'application/json', body: SYNC_BODY },
  { path: '/api/fetch?url=' + encodeURIComponent('http://127.0.0.1:9/none'), method: 'GET', type: '', body: '' },
];
/** node:http so that Origin and Sec-Fetch-Site are sent exactly as given. */
const direct = (c: typeof calls[number], headers: Record<string, string>) => new Promise<{ status: number; text: string }>((ok, fail) => {
  const u = new URL(BASE + c.path);
  const req = request(u, { method: c.method, headers: { ...headers, ...(c.type ? { 'content-type': c.type, 'content-length': String(Buffer.byteLength(c.body)) } : {}) } }, (res) => {
    let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => ok({ status: res.statusCode!, text: text.slice(0, 200) }));
  });
  req.on('error', fail); req.end(c.body || undefined);
});
await flow('S12 other websites cannot invoke paid features', async (f) => {
  const other = createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Other site</title><p>Another origin</p>'); });
  await new Promise<void>((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const usageBefore = await usage();
    f.note('usage before', usageBefore);
    const { page } = await f.reader();
    await page.goto(`http://127.0.0.1:${(other.address() as any).port}/`);
    f.allow((p) => /^console error: (Access to fetch|Failed to load resource)|^(POST) \/api\/(ai|transcribe) (403|failed)/.test(p), 'the refusal of the other origin is the journey');
    for (const c of calls.slice(0, 2)) {
      for (const mode of ['cors', 'no-cors']) {
        const got = await page.evaluate(async ({ url, body, type, mode }: any) => {
          try { const r = await fetch(url, { method: 'POST', mode, headers: { 'content-type': mode === 'cors' ? type : 'text/plain' }, body }); return { type: r.type, status: r.status, text: (await r.text()).slice(0, 100) }; }
          catch (e) { return { error: (e as Error).name }; }
        }, { url: BASE + c.path, body: c.body, type: c.type, mode });
        f.note(`other page ${mode} ${c.path}`, got);
        await f.see(`other-origin page (${mode}) gets no usable answer from ${c.path}`, true, async () => !!got.error || (got.type === 'opaque' && got.status === 0 && got.text === '') || got.status === 403);
      }
    }
    for (const c of calls) {
      for (const [what, headers] of [['Origin https://other.example', { origin: 'https://other.example' }], ['sec-fetch-site cross-site', { 'sec-fetch-site': 'cross-site' }]] as const) {
        const got = await direct(c, { ...headers });
        f.note(`direct ${c.path.split('?')[0]} ${what}`, got);
        await f.check(`direct ${c.path.split('?')[0]} with ${what} answers 403`, 403, async () => got.status, 0);
      }
    }
    const { page: own } = await f.reader();
    await go(own, '#/');
    await f.see('Paperdesk’s own page reads /api/ai/usage: 200', 200, () => own.evaluate(async () => (await fetch('/api/ai/usage')).status));
    await f.see('the AI stand-in got no request', 0, async () => (await f.aiRequests()).length);
    await f.see('today’s usage counts are unchanged', JSON.stringify(usageBefore), async () => JSON.stringify(await usage()));
  } finally { other.close(); }
});
