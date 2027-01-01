import { flow, rows } from './helpers/harness.ts';
import { editor, saved, liveNotes } from './helpers/batch-D.ts';
import { startServer } from './helpers/servers.ts';
const wav = () => { const n = 8000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(3000 * Math.sin(i / 6)), 44 + i * 2); return b; };
await flow('N7 dictation into a note, failure kept in Recovery', async (f) => {
  const ai = process.env.CT_AI_URL!;
  f.allow((p) => p.startsWith('console error') && p.includes('502 (Bad Gateway)'), 'the transcription fake is made to fail once; the flow checks the app answers 502 exactly once');
  const server = await startServer('n7', { AI_BASE_URL: ai + '/v1', AI_FORM: 'chat', AI_MODEL_QUICK: 'stand-in', AI_VOICE_URL: ai + '/v1', AI_VOICE_MODEL: 'stand-in-voice' });
  try {
    const { context, page } = await f.reader();
    // The harness watches only the lead's address, so this server's errors and every outside request are watched here.
    const problems: string[] = [], outside: string[] = [];
    context.on('request', (r: any) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1') outside.push(u.host + u.pathname); });
    context.on('response', (r: any) => { if (r.status() >= 400) problems.push(r.request().method() + ' ' + new URL(r.url()).pathname + ' ' + r.status()); });
    page.on('pageerror', (e: Error) => problems.push('page error ' + e.message));
    const sent = async () => (await f.aiRequests()).filter((r) => r.model === 'transcription').length;
    await page.goto(server.url + '/#/notes?new=1');
    await page.waitForURL(/#\/notes\/./);
    await editor(page).click();
    await page.keyboard.type('Typed line N7');
    await saved(f, page);
    const noteUrl = page.url();
    await fetch(ai + '/__fail?status=500', { method: 'POST' });
    const upload = async (name: string) => {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Upload audio' }).click();
      await (await chooser).setFiles({ name, mimeType: 'audio/wav', buffer: wav() });
    };
    await page.getByRole('button', { name: 'Voice dictation' }).click();
    await upload('one.wav');
    const error = page.locator('.voice-error');
    await f.see('an error says the recording is kept, with Open saved recordings', [true, true],
      async () => [/kept/i.test(await error.innerText({ timeout: 1000 })), await error.getByRole('link', { name: 'Open saved recordings' }).isVisible()]);
    f.note('error shown', await error.innerText());
    await f.see('the note text is unchanged', 'Typed line N7', async () => (await editor(page).innerText()).trim());
    await f.see('one request to the transcription fake', 1, sent);
    await page.goto(server.url + '/#/recovery');
    const panel = page.locator('section', { has: page.getByRole('heading', { name: 'Voice recordings' }) });
    await f.see('one recording with player, error, Retry and Download', [1, 1, 1, true, true], async () => [await panel.getByRole('listitem').count(), await panel.locator('audio').count(), await panel.locator('.status.err').count(),
      await panel.getByRole('button', { name: 'Retry transcription' }).isVisible(), await panel.getByRole('button', { name: 'Download audio' }).isVisible()]);
    await fetch(ai + '/__fail?status=0', { method: 'POST' });
    await fetch(ai + '/__answers', { method: 'POST', body: JSON.stringify(['STAND-IN TRANSCRIPT', 'STAND-IN TRANSCRIPT']) });
    await panel.getByRole('button', { name: 'Retry transcription' }).click();
    await f.see('the transcript shows with Save transcript as a new note', [true, true], async () => [await panel.getByText('STAND-IN TRANSCRIPT', { exact: true }).isVisible(), await panel.getByRole('button', { name: 'Save transcript as a new note' }).isVisible()]);
    await f.see('two requests so far', 2, sent);
    await page.goto(noteUrl);
    await editor(page).locator('p', { hasText: 'Typed line N7' }).click();
    await page.keyboard.press('End');
    const dictate = page.getByRole('button', { name: 'Upload audio' });
    if (!(await dictate.isVisible())) await page.getByRole('button', { name: 'Voice dictation' }).click();
    await upload('two.wav');
    await f.see('a message says a recording copy is kept in Recovery', true, () => page.getByText('Transcript added to your note. A recording copy is kept in Recovery.').isVisible());
    await f.see('the transcript is inserted into the note', true, async () => (await editor(page).innerText()).includes('STAND-IN TRANSCRIPT'));
    await saved(f, page, 'Saved after dictation');
    await page.reload();
    await editor(page).waitFor();
    await f.see('the note holds the typed line and the transcript once', [1, 1, 1], async () => { const n = await liveNotes(page); return [n.length, n[0].text.split('Typed line N7').length - 1, n[0].text.split('STAND-IN TRANSCRIPT').length - 1]; });
    f.note('note text', (await liveNotes(page))[0].text);
    await f.see('two recordings remain in dictations', 2, async () => (await rows(page, 'dictations')).length);
    await f.see('three transcription requests in all', 3, sent);
    await f.see('the browser asked no outside host (server-side traffic is not observed)', [], async () => outside);
    f.note('http problems on the extra server', problems);
    await f.see('only the deliberate transcription failure', 1, async () => problems.filter((p) => p.startsWith('POST /api/transcribe 5')).length);
    await f.see('no other errors', [], async () => problems.filter((p) => !p.startsWith('POST /api/transcribe 5')));
  } finally {
    f.note('server output', server.output().slice(-1500));
    await server.stop();
  }
});
