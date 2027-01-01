import { join } from 'node:path';
import { flow, rows } from './helpers/harness.ts';
import { hosted, wait, LAUNCH } from './helpers/batch-A-hosted.ts';
import { startServer } from './helpers/servers.ts';
import { openSync, syncLine } from './helpers/batch-A-more.ts';

await flow('S11 sync from localhost through the local server', async (f) => {
  const h = await hosted(f);
  let local: any;
  try {
    local = await startServer('local-forwarder', { CT_SCRIPT: 'scripts/local-server.mjs', READER_SYNC_ORIGIN: `https://localhost:${h.frontPort}`, READER_ACCESS_KEY: h.password, NODE_EXTRA_CA_CERTS: h.certFile }, { script: join(import.meta.dirname, 'helpers/batch-A-server.mjs') });
    const { page: hostedPage } = await h.profile('H');
    await h.signIn(hostedPage, { sync: true });
    const { page: l } = await f.reader({ ignoreHTTPSErrors: true });
    const sent: { url: string; authorization: boolean; key: boolean }[] = [];
    l.on('request', (r: any) => { void r.allHeaders().then((all: Record<string, string>) => sent.push({ url: r.url(), authorization: 'authorization' in all, key: (r.url() + JSON.stringify(all) + (r.postData() ?? '')).includes(h.password) }), () => {}); });
    const localBad: string[] = [];
    l.on('response', (r: any) => { if (r.url().startsWith(local.url) && r.status() >= 400) localBad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
    await l.goto(`${local.url}/#/settings?section=devices`);
    await syncLine(l).waitFor();
    f.note('status before turning on', await syncLine(l).textContent());
    await l.getByRole('button', { name: 'Turn on sync' }).click();
    await f.see('Last synced with a time', true, async () => /^Last synced .*\d/.test(((await syncLine(l).textContent()) ?? '').trim()), 45_000);
    await f.see('no password was asked', [0, 0], async () => [await l.locator('main.login').count(), await l.locator('input[type=password]').count()]);
    const note = 'Synthetic note written on localhost 2481';
    await hostedPage.goto(`${h.origin}/#/notes`);
    await l.goto(`${local.url}/#/notes`);
    await l.getByRole('button', { name: 'New note' }).first().click();
    await l.getByRole('textbox', { name: 'Note', exact: true }).click();
    await l.keyboard.insertText(note);
    const written = Date.now();
    await f.see('the hosted profile shows the note within about 30 seconds', true, () => hostedPage.getByText(note).first().isVisible(), 35_000);
    f.note('seconds until shown', (Date.now() - written) / 1000);
    const { page: c } = await h.profile('fresh hosted');
    await h.signIn(c, { sync: true });
    await f.see('a fresh hosted profile holds the note once', 1, () => h.liveNotes(c, note), 45_000);
    await c.goto(`${h.origin}/#/notes`);
    await f.see('and lists it once', 1, () => c.locator('.notes-list').getByText(note).count());
    await wait(1000);
    f.note('requests seen from the localhost page', sent.length);
    await f.see('control: the localhost page sent sync requests to its own server', true, async () => sent.some((r) => r.url === `${local.url}/api/sync`));
    await f.check('no request from the localhost page carried an Authorization header or the key', [], async () => sent.filter((r) => r.authorization || r.key).map((r) => new URL(r.url).pathname), 500);
    await f.check('the localhost page asked only its own server', [], async () => [...new Set(sent.filter((r) => !r.url.startsWith(local.url) && /^https?:/.test(r.url)).map((r) => new URL(r.url).host))], 500);
    await f.check('no error answers from the local server', [], async () => localBad, 500);
    f.note('setup', 'Hosted backend with a throwaway database behind a test HTTPS front (a stand-in for the hosting provider); a second Paperdesk local server forwards to it over https://localhost with the test certificate trusted.');
    await h.verdict();
  } finally {
    try { await local?.stop(); } finally { await h.close(); }
  }
}, { launch: LAUNCH });

