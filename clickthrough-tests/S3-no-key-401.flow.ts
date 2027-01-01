import { flow } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('S3 hosted site: private routes answer 401 without a session', async (f) => {
  const h = await hosted(f);
  try {
    const { page } = await h.profile('visitor');
    await page.goto(h.origin + '/');
    await h.passwordBox(page).waitFor();
    const calls: [string, string, unknown?][] = [['GET', '/api/access'], ['GET', '/api/ai/usage'], ['GET', '/api/ai/settings'], ['GET', '/api/fetch?url=https://example.com'],
      ['POST', '/api/ai', { task: 'ask', text: 'synthetic', question: 'synthetic' }], ['POST', '/api/sync', { action: 'pull', after: 0, library: '' }], ['POST', '/api/transcribe', 'synthetic']];
    const counts = async () => {
      const tables = (await h.sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'reader\_%'`).map((r: any) => r.tablename as string).sort();
      const out: Record<string, string> = {};
      for (const t of tables) out[t] = JSON.stringify(await h.sql`SELECT * FROM ${h.sql(t)}`);
      return out;
    };
    // The server writes its own empty library and settings rows when it first sets up the database; take the state after that.
    await h.api('GET', '/api/health');
    const before = await counts();
    f.note('server tables and rows before the refused requests', before);
    const got: Record<string, number> = await page.evaluate(async (calls: [string, string, unknown?][]) => {
      const out: Record<string, number> = {};
      for (const [method, path, body] of calls) out[`${method} ${path}`] = (await fetch(path, { method, headers: { 'x-paperdesk': '1', ...(body !== undefined && { 'content-type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) })).status;
      out['GET /api/health'] = (await fetch('/api/health')).status;
      return out;
    }, calls);
    for (const [method, path] of calls) await f.check(`signed out: ${method} ${path} answers 401`, 401, async () => got[`${method} ${path}`], 500);
    await f.check('signed out: GET /api/health still answers 200', 200, async () => got['GET /api/health'], 500);
    await f.check('the AI stand-in got no request', 0, async () => (await f.aiRequests()).length, 500);
    await f.check('nothing is stored server-side by the refused requests (every table as before)', before, counts, 500);
    await h.signIn(page);
    await f.see('after signing in GET /api/ai/usage answers 200', 200, () => page.evaluate(async () => (await fetch('/api/ai/usage', { headers: { 'x-paperdesk': '1' } })).status));
    f.allow((p) => /^console error: Failed to load resource: the server responded with a status of 401/.test(p), 'the seven refused calls this journey makes');
    await h.verdict((p) => !p.signedIn && /401$/.test(p.what));
  } finally { await h.close(); }
}, { launch: LAUNCH });
