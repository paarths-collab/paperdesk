// A small runner for one Clickthrough flow per file, on top of the Playwright library that is already installed.
// Run: CT_BASE_URL=… CT_AI_URL=… ATTEMPT=<dir> node clickthrough-tests/<flow>.flow.ts
// It records a trace per browser context, a final screenshot of every page and observations.json, and exits 1 on any failure.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const need = (name: string) => { const v = process.env[name]; if (!v) throw new Error(`Set ${name} for this run`); return v; };
export const BASE = need('CT_BASE_URL').replace(/\/$/, '');
const AI = need('CT_AI_URL').replace(/\/$/, '');
const OUT = join(need('ATTEMPT'), 'output');
mkdirSync(OUT, { recursive: true });
export const { chromium } = createRequire(join(execSync('npm root -g').toString().trim(), 'x.js'))('playwright');

type Obs = { check: string; expected: unknown; observed?: unknown; ok?: boolean };
export type Flow = {
  reader(options?: Record<string, unknown>): Promise<{ context: any; page: any }>;
  tab(context: any): Promise<any>;
  /** Records a browser context the test opened itself, such as a persistent one with an extension loaded. */
  track(context: any): Promise<any>;
  see(check: string, expected: unknown, read: () => Promise<unknown>, timeout?: number): Promise<void>;
  /** Like see, but a miss is recorded and the test goes on; the test still fails at the end. */
  check(check: string, expected: unknown, read: () => Promise<unknown>, timeout?: number): Promise<void>;
  note(what: string, value: unknown): void;
  allow(test: (problem: string) => boolean, why: string): void;
  aiRequests(): Promise<{ at: number; model: string; text: string }[]>;
};

/** Every stored row of one table of the browser's database (deleted markers included). */
export const rows = (page: any, name: string) => page.evaluate(async (name: string) => {
  const db: IDBDatabase = await new Promise((done, failed) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
  const all = await new Promise<any[]>((done, failed) => { const r = db.transaction(name, 'readonly').objectStore(name).getAll(); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
  db.close();
  return all;
}, name);

/** Every value in every table, as one string, to look for words that must be gone. */
export const everything = (page: any) => page.evaluate(async () => {
  const db: IDBDatabase = await new Promise((done, failed) => { const r = indexedDB.open('reader-local'); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
  let text = '';
  for (const name of Array.from(db.objectStoreNames)) {
    const all = await new Promise<any[]>((done, failed) => { const r = db.transaction(name, 'readonly').objectStore(name).getAll(); r.onsuccess = () => done(r.result); r.onerror = () => failed(r.error); });
    text += JSON.stringify(all);
  }
  db.close();
  return text;
});

/** Selects words of the text the way the two selection handles do. */
export const select = (page: any, words: string) => page.evaluate((words: string) => {
  const root = document.querySelector('article') ?? document.body;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    const at = node.data.indexOf(words);
    if (at < 0) continue;
    node.parentElement!.scrollIntoView({ block: 'center' });
    getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
    return;
  }
  throw new Error(`Not in the text: ${words}`);
}, words);

/** Selects the whole of the paragraph that holds these words. */
export const selectParagraph = (page: any, words: string) => page.evaluate((words: string) => {
  const p = [...document.querySelectorAll('article p')].find((e) => e.textContent!.includes(words))!;
  p.scrollIntoView({ block: 'center' });
  const node = p.firstChild as Text;
  getSelection()!.setBaseAndExtent(node, 0, node, node.data.length);
  return node.data.length;
}, words);

/** The words under the saved-word underline on the page. */
export const underlined = (page: any) => page.evaluate(() => [...((CSS as any).highlights.get('kit-meaning') ?? [])].map((r: Range) => r.toString()));

/** Clicks the middle of the underlined saved word, as a reader taps it. */
export async function tapSaved(page: any, words: string) {
  const at = await page.evaluate((words: string) => {
    const r = [...((CSS as any).highlights.get('kit-meaning') ?? [])].find((r: Range) => r.toString() === words) as Range;
    r.startContainer.parentElement!.scrollIntoView({ block: 'center' });
    const b = r.getBoundingClientRect();
    return [b.left + b.width / 2, b.top + b.height / 2];
  }, words);
  await page.mouse.click(at[0], at[1]);
}

/** `launch`: extra Chromium launch settings, e.g. { args: ['--host-resolver-rules=MAP reader.test 127.0.0.1'] } for a hosted-site test. */
export async function flow(id: string, run: (f: Flow) => Promise<void>, settings: { launch?: Record<string, unknown> } = {}) {
  const observations: Obs[] = [], notes: Record<string, unknown> = {}, problems: string[] = [], allowed: { test: (p: string) => boolean; why: string }[] = [];
  const contexts: any[] = [], misses: string[] = [];
  let completed = false, failure = '';
  await fetch(`${AI}/__reset`, { method: 'POST' });
  const browser = await chromium.launch(settings.launch ?? {});
  const origin = new URL(BASE).origin;
  const watched = new WeakSet();
  function watch(page: any) {
    if (watched.has(page)) return page;
    watched.add(page);
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e: Error) => problems.push(`page error: ${e.name}: ${e.message.slice(0, 200)}`));
    page.on('console', (m: any) => { if (m.type() === 'error') problems.push(`console error: ${m.text().slice(0, 200)}`); });
    page.on('requestfailed', (r: any) => { if (r.url().startsWith(origin)) problems.push(`${r.method()} ${new URL(r.url()).pathname} failed: ${r.failure()?.errorText}`); });
    page.on('response', (r: any) => { if (r.url().startsWith(origin) && r.status() >= 400) problems.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
    return page;
  }
  const f: Flow = {
    async reader(options = {}) {
      const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 860 }, ...options });
      await context.tracing.start({ screenshots: true, snapshots: true });
      contexts.push(context);
      return { context, page: await f.tab(context) };
    },
    async track(context) {
      // A context the test opened itself (for example a persistent one with an extension): traced, watched and closed like the others.
      await context.tracing.start({ screenshots: true, snapshots: true });
      contexts.push(context);
      for (const page of context.pages()) watch(page);
      context.on('page', watch);
      return context;
    },
    async tab(context) {
      return watch(await context.newPage());
    },
    async see(check, expected, read, timeout = 15_000) {
      const entry: Obs = { check, expected };
      observations.push(entry);
      const until = Date.now() + timeout;
      for (;;) {
        try { entry.observed = await read(); } catch (e) { entry.observed = `error: ${(e as Error).message.slice(0, 200)}`; }
        if (JSON.stringify(entry.observed) === JSON.stringify(expected)) { entry.ok = true; return; }
        if (Date.now() > until) { entry.ok = false; throw new Error(`${check}: expected ${JSON.stringify(expected)}, saw ${JSON.stringify(entry.observed)}`); }
        await new Promise((done) => setTimeout(done, 200));
      }
    },
    async check(check, expected, read, timeout) {
      try { await f.see(check, expected, read, timeout); } catch (e) { misses.push((e as Error).message); }
    },
    note(what, value) { notes[what] = value; },
    allow(test, why) { allowed.push({ test, why }); },
    async aiRequests() { return (await fetch(`${AI}/__requests`)).json(); },
  };
  try {
    await run(f);
    const unexpected = problems.filter((p) => !allowed.some((a) => a.test(p)));
    f.note('allowed problems', problems.filter((p) => !unexpected.includes(p)).map((p) => `${p} (${allowed.find((a) => a.test(p))!.why})`));
    if (misses.length) throw new Error(`missed: ${misses.join(' | ')}`);
    if (unexpected.length) throw new Error(`unexpected errors: ${unexpected.join(' | ')}`);
    completed = true;
  } catch (e) {
    failure = (e as Error).stack?.split('\n').slice(0, 4).join('\n') ?? String(e);
  } finally {
    let n = 0;
    for (const context of contexts) {
      n++;
      let p = 0;
      for (const page of context.pages()) await page.screenshot({ path: join(OUT, `screen-${n}-${++p}.png`), fullPage: false }).catch(() => {});
      await context.tracing.stop({ path: join(OUT, `trace-${n}.zip`) }).catch((e: Error) => problems.push(`trace ${n}: ${e.message}`));
      await context.close().catch(() => {});
    }
    await browser.close();
    writeFileSync(join(OUT, 'observations.json'), JSON.stringify({ flow: id, completed, failure, observations, notes, problems }, null, 2));
    console.log(`${id}: ${completed ? 'passed' : `FAILED\n${failure}`}`);
    process.exit(completed ? 0 : 1);
  }
}
