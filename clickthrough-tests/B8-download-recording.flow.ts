import { flow, rows } from './helpers/harness.ts';
import { go, newNote, downloads } from './helpers/batch-F.ts';
/** Half a second of a quiet tone, 8 kHz mono 16-bit. */
function wav() {
  const n = 4000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(3000 * Math.sin(i / 4)), 44 + i * 2);
  return b;
}
await flow('B8 an uploaded recording is kept and can be downloaded from Recovery', async (f) => {
  const { page } = await f.reader();
  // The journey says transcription may fail: this server has no speech-to-text, so the upload's transcription is refused.
  f.allow((p) => p === 'POST /api/transcribe 503' || p === 'console error: Failed to load resource: the server responded with a status of 503 (Service Unavailable)', 'the journey itself: transcription may fail, the recording must still be kept');
  await newNote(page, `Voice note b8x${Date.now()}`);
  await page.getByRole('button', { name: 'Voice dictation' }).click();
  const upload = page.getByRole('button', { name: 'Upload audio' });
  await f.see('the note offers Upload audio (AI is on)', true, () => upload.isVisible());
  const audio = wav();
  const chooser = page.waitForEvent('filechooser');
  await upload.click();
  await (await chooser).setFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: audio });
  await f.see('the recording is kept', 1, async () => (await rows(page, 'dictations')).length);
  await page.waitForTimeout(1500);
  f.note('note page after upload', (await page.locator('main').innerText()).slice(0, 800));
  await go(page, '#/recovery');
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Voice recordings' }) });
  const entry = section.getByRole('listitem');
  await f.see('Recovery lists one recording', 1, () => entry.count());
  const files = await downloads(page, () => entry.getByRole('button', { name: 'Download audio' }).click());
  f.note('downloaded', files.map((x) => x.name));
  await f.see('a paperdesk-voice-<number>.wav downloads', [true], async () => files.map((x) => /^paperdesk-voice-\d+\.wav$/.test(x.name)));
  await f.see('the downloaded bytes equal the uploaded file', true, async () => files[0].bytes().equals(audio));
  await page.reload();
  await f.see('the recording is still listed after a reload', 1, () => entry.count());
});
