import { flow } from './helpers/harness.ts';
import { startServer } from './helpers/servers.ts';
import { startOpenAI } from './helpers/batch-E-openai.mjs';
import { addText, open, standInEnv, watchOrigin } from './helpers/batch-E.ts';
import { fakeSpeech } from './helpers/batch-E-browser.ts';

await flow('V2 the paid voice is used only after it is switched on', async (f) => {
  const openai = await startOpenAI();
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    server = await startServer('v2', { ...standInEnv(), OPENAI_API_KEY: 'dummy-openai-key', SPEECH_MODEL: 'tts-1', CT_OPENAI_STANDIN: openai.url, NODE_OPTIONS: `--import=${new URL('./helpers/batch-E-openai-preload.mjs', import.meta.url).href}` });
    const url = server.url, problems: string[] = [];
    const { context, page } = await f.reader();
    await fakeSpeech(context);
    await context.addInitScript(() => {
      const w = window as any; w.__played = 0;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () { const done = play.call(this); done.then(() => { w.__played++; }, () => {}); return done; };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a: any[]) { w.__played++; return start.apply(this, a as any); };
    });
    watchOrigin(page, url, problems);
    const first = 'The orchard keeper writes a short line in the ledger every evening.';
    const id = await addText(page, `v2-${Date.now()}`, ['# Ledger', first, 'Then she closes the book and puts out the lamp by the door.', 'In the morning the ledger is open again on the table.'].join('\n\n'), url);
    const said = () => page.evaluate(() => (window as any).__said as string[]);
    const speech = () => openai.calls.filter((c: any) => c.path === '/v1/audio/speech');
    const listen = () => page.getByRole('button', { name: 'Listen', exact: true }).click();
    const stop = () => page.getByRole('button', { name: 'Stop listening' }).click();
    const voiceSheet = page.getByRole('dialog', { name: 'Voice and speed' });
    const openSheet = () => page.getByRole('button', { name: /Voice and speed$/ }).click();
    const natural = voiceSheet.getByRole('switch', { name: /^Natural voice/ }).or(voiceSheet.getByRole('button', { name: /^Natural voice/ })).first();
    const state = async () => (await natural.getAttribute('aria-checked')) ?? (await natural.getAttribute('aria-pressed'));

    await listen();
    await f.see('the device voice speaks', first, async () => (await said())[0]?.trim());
    await page.waitForTimeout(1500);
    await f.see('the speech stand-in got nothing', 0, async () => speech().length);
    await openSheet();
    await f.see('Natural voice is off until switched on', 'false', state);
    await natural.click();
    await f.see('Natural voice is on', 'true', state);
    f.note('voice sheet', await voiceSheet.innerText());
    await f.check('the switch states the cost and that words go to OpenAI', [true, true], async () => { const t = await voiceSheet.innerText(); return [/cents/.test(t), /sent to OpenAI/.test(t)]; });
    await voiceSheet.getByRole('button', { name: 'Close', exact: true }).click();
    await stop();
    await open(page, id, url);
    await openSheetAfterReload();
    async function openSheetAfterReload() {
      await listen();
      await f.see('sound plays', true, async () => (await page.evaluate(() => (window as any).__played)) > 0);
    }
    await f.see('the speech stand-in got the sentence', true, async () => speech().some((c: any) => String(c.body?.input).includes(first)));
    await openSheet();
    await f.see('Natural voice is still on after reload', 'true', state);
    f.note('speech calls while on', speech().map((c: any) => ({ input: c.body?.input, voice: c.body?.voice, model: c.body?.model })));
    const deviceBefore = (await said()).length;
    await natural.click();
    await f.see('Natural voice is off again', 'false', state);
    await voiceSheet.getByRole('button', { name: 'Close', exact: true }).click();
    const goOn = page.getByRole('button', { name: 'Go on listening' });
    await page.waitForTimeout(800);
    if (await goOn.isVisible()) await goOn.click();
    await f.see('the device voice speaks again', true, async () => (await said()).length > deviceBefore);
    const paid = speech().length;
    await page.evaluate(() => (window as any).__end());
    await page.waitForTimeout(2000);
    await f.see('no new paid request is made', paid, async () => speech().length);
    await page.reload();
    await page.locator('article p').first().waitFor();
    await listen();
    await openSheet();
    await f.see('the choice (off) stays after reload', 'false', state);
    f.note('server log', server.output().slice(-800));
    await f.see('no failed requests on the test server', [], async () => problems.filter((p) => !/ERR_ABORTED/.test(p)));
    f.note('all watched problems', problems);
  } finally {
    await server?.stop();
    await openai.stop();
  }
});
