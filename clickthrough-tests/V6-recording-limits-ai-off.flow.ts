import { flow, rows } from './helpers/harness.ts';
import { setPressed, savedPressed } from './helpers/app.ts';
import { wav } from './helpers/batch-E-wav.mjs';

await flow('V6 recording limits hold and with AI off a recording stays on the device', async (f) => {
  const { context, page } = await f.reader();
  await context.grantPermissions(['microphone'], { origin: new URL(process.env.CT_BASE_URL!).origin });
  // A stand-in microphone: a generated tone as the audio stream.
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext(), tone = audio.createOscillator(), out = audio.createMediaStreamDestination();
      tone.connect(out); tone.start(); await audio.resume();
      return out.stream;
    };
  });
  const sends: number[] = [];
  context.on('request', (r: any) => { if (new URL(r.url()).pathname.startsWith('/api/transcribe')) sends.push(r.postDataBuffer()?.length ?? 0); });
  f.allow((p) => /\/api\/transcribe (4\d\d|5\d\d)$/.test(p) || /^console error: Failed to load resource: .*status of (4\d\d|5\d\d)/.test(p), 'the server refuses the short upload: it has no speech-to-text');
  const marker = `NOTE${Date.now()}`;
  await page.goto(`${process.env.CT_BASE_URL}/#/notes`);
  await page.getByRole('region', { name: 'Your notes' }).getByRole('button', { name: 'New note' }).click();
  const box = page.getByRole('textbox', { name: 'Note' });
  await box.click();
  await page.keyboard.type(`${marker} a line written by hand.`);
  const notes = async () => (await rows(page, 'notes')).filter((n: any) => !n.deleted && JSON.stringify(n).includes(marker));
  await f.see('the note is saved', 1, async () => (await notes()).length);
  const noteText = (await box.innerText()).trim();
  const dictate = page.getByRole('button', { name: 'Voice dictation' }).first();
  const upload = page.getByRole('button', { name: 'Upload audio' });
  const pick = async (name: string, buffer: Buffer) => {
    if (!(await upload.isVisible())) await dictate.click();
    const chooser = page.waitForEvent('filechooser');
    await upload.click();
    await (await chooser).setFiles({ name, mimeType: 'audio/wav', buffer });
  };
  const shows = (t: string | RegExp) => () => page.getByText(t).first().isVisible();

  const big = wav([[150, 0]], 8000);
  f.note('file sizes: big', big.length);
  await pick('too-big.wav', big);
  await f.see("'Choose a nonempty audio file up to 1 MB.'", true, shows('Choose a nonempty audio file up to 1 MB.'));
  const long = wav([[130, 0]], 6000);
  f.note('file sizes: 130 s', long.length);
  await pick('too-long.wav', long);
  await f.see('refused as longer than two minutes', true, shows(/two minutes or less/));
  await f.see('nothing sent for the refused files', 0, async () => sends.length);
  const short = wav([[2, 0.5]], 8000);
  f.note('file sizes: short', short.length);
  await pick('short.wav', short);
  await f.see('a message that the server can’t turn speech into text and the recording is kept', true, shows(/can’t turn speech into text.*Your recording is kept/));
  f.note('dictation after short upload', await page.locator('main').innerText());
  await f.see('/api/transcribe called once, for the short upload', 1, async () => sends.length);

  await setPressed(page, 'Use AI', false);
  await f.see('Use AI is off after reload', 'false', () => savedPressed(page, 'Use AI'));
  await page.goto(`${process.env.CT_BASE_URL}/#/notes`);
  await page.getByText(marker).first().click();
  await box.waitFor();
  await dictate.click();
  await page.waitForTimeout(1000);
  await f.see('no Upload audio', 0, () => upload.count());
  const stop = page.getByRole('button', { name: /^Stop and (save|transcribe)$/ });
  const start = page.getByRole('button', { name: /^(Dictate|Record)\b/ }).first();
  if (!(await stop.isVisible())) await start.click();
  await stop.waitFor();
  await page.waitForTimeout(2000);
  await stop.click();
  await f.see("'Recording saved in Recovery. AI is off, so nothing was sent.' or the 'AI is off' line", true, async () => /Recording saved in Recovery\. AI is off, so nothing was sent\.|AI is off, so nothing is sent/.test(await page.locator('body').innerText()));
  f.note('after recording', await page.locator('body').innerText().then((t: string) => t.split('\n').filter((l) => /AI is off|Recovery/.test(l))));
  await f.see('no new call to /api/transcribe', 1, async () => sends.length);
  await f.see('the note text is unchanged', noteText, async () => (await box.innerText()).trim());

  await page.goto(`${process.env.CT_BASE_URL}/#/recovery`);
  await page.reload();
  const main = page.locator('main');
  await f.see('Voice recordings lists two, each with Download audio', [true, 2], async () => [await main.getByText('Voice recordings').first().isVisible(), await main.getByRole('button', { name: 'Download audio' }).or(main.getByRole('link', { name: 'Download audio' })).count()]);
  const listing = await main.innerText();
  f.note('Recovery', listing);
  await f.see('the refused files are absent', [false, false], async () => [listing.includes('too-big'), listing.includes('too-long')]);
  await f.see('no request to the AI service', 0, async () => (await f.aiRequests()).length);
});
