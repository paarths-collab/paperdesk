// Shared by batch G's flows: saving a word, and reading what a download holds.
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import type { Flow } from './harness.ts';
import { meaning, MEANING } from './app.ts';

/** Meaning on the words; waits for the answer and 'Saved to My Words', then closes the card. */
export async function saveWord(f: Flow, page: any, words: string) {
  const card = await meaning(page, words);
  await f.see(`meaning of ${words} arrives and is saved`, [true, true], async () => [await card.getByText(MEANING).isVisible(), await card.getByRole('link', { name: 'Saved to My Words' }).isVisible()]);
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'hidden' });
}

/** Every file inside a zip (and inside zips and EPUBs within it), as text. */
export function unzipped(bytes: Buffer, name = 'download'): { name: string; text: string }[] {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) return [{ name, text: bytes.toString('utf8') }];
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const out: { name: string; text: string }[] = [];
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('broken zip directory');
    const method = bytes.readUInt16LE(at + 10), size = bytes.readUInt32LE(at + 20), n = bytes.readUInt16LE(at + 28);
    const skip = bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32), local = bytes.readUInt32LE(at + 42);
    const entry = bytes.subarray(at + 46, at + 46 + n).toString('utf8');
    const from = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const raw = bytes.subarray(from, from + size);
    if (method !== 0 && method !== 8) throw new Error(`unknown zip method ${method}`);
    out.push(...unzipped(method === 8 ? inflateRawSync(raw) : Buffer.from(raw), `${name}/${entry}`));
    at += 46 + n + skip;
  }
  return out;
}

/** Presses the button and returns the file it downloads. */
export async function download(page: any, button: any) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename() as string, bytes: readFileSync(await file.path()) };
}
