// Bytes → text, whatever a file was saved as: UTF-8, UTF-16, or one of the older encodings (encodings.ts).
import { bestOf, guessEncoding, looksWrong, readAs } from "./encodings";

const decode = (b: Uint8Array, label: string, strict = false): string | null => {
  try { return new TextDecoder(label, { fatal: strict }).decode(b); } catch { return null; }
};

/** UTF-16 without its opening mark: every other byte says which alphabet, and is 0 for spaces and western letters, 4 for
 *  Russian, 9 for Hindi and so on. Which half it is says the order. Western text has many zeros on one side and hardly
 *  any on the other, whatever its accents (ł, ư, ệ have other numbers there). */
function utf16(b: Uint8Array): "utf-16le" | "utf-16be" | "" {
  const n = Math.min(b.length, 1024) & ~1, high = [0, 0], zero = [0, 0];
  if (n < 4) return "";
  for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0 || (c >= 3 && c <= 6) || c === 9) high[i & 1]++; if (!c) zero[i & 1]++; }
  if (Math.max(...zero) >= n / 5) {
    if (zero[1] > zero[0] * 4) return "utf-16le";
    if (zero[0] > zero[1] * 4) return "utf-16be";
  }
  const at = high[1] >= high[0] ? 1 : 0;
  return zero[at] && high[at] >= n * 0.45 && high[1 - at] < n * 0.25 ? (at ? "utf-16le" : "utf-16be") : "";
}

export interface Read {
  text: string;
  /** Which of ENCODINGS it was read as, only when that had to be guessed or was chosen: the preview then asks. */
  encoding?: string;
}

/** `said` is the encoding the file names itself, if any, and `chosen` the one the person picked from ENCODINGS. Both are only asked when the bytes don't tell. */
export function readText(b: Uint8Array, said = "", chosen = ""): Read {
  const wide = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : utf16(b);
  // Now and then a stray zero byte sits in a good text.
  const tidy = (text: string | null) => (text ?? "").replace(/\0/g, "");
  if (wide) return { text: tidy(decode(b, wide)) };
  const strict = decode(b, "utf-8", true);
  if (strict !== null) return { text: tidy(strict) };
  // A few broken bytes in what is otherwise UTF-8 shouldn't spoil every accent in the text.
  const loose = decode(b, "utf-8") ?? "", broken = (loose.match(/\ufffd/g) ?? []).length, fine = (loose.match(/[^\x00-\x7f\ufffd]/g) ?? []).length;
  if (fine > broken * 10) return { text: tidy(loose) };
  if (chosen) { const best = bestOf(b, chosen); return { text: tidy(readAs(b, best.way) ?? new TextDecoder(best.way).decode(b)), encoding: best.id }; }
  const named = said && !/^(utf-?8|iso-?8859-1|latin-?1|windows-1252|cp1252|us-ascii)$/i.test(said) ? decode(b, said) : null;
  if (named !== null) return { text: tidy(named) };
  const western = decode(b, "windows-1252") ?? loose;
  if (!looksWrong(western.slice(0, 60_000))) return { text: tidy(western) };
  const found = guessEncoding(b);
  return { text: tidy(found.way === "windows-1252" ? western : readAs(b, found.way)), encoding: found.id };
}
export const decodeText = (b: Uint8Array, said = ""): string => readText(b, said).text;

/** The encoding an XML or HTML file names in its first lines ("" when it doesn't). */
export function namedEncoding(b: Uint8Array): string {
  const head = decode(b.subarray(0, 1024), "windows-1252") ?? "";
  return /<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)/i.exec(head)?.[1] ?? /<meta[^>]*\bcharset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)?.[1] ?? "";
}

/** Text or something else (a picture, a program)? Text has at most a stray zero byte, except as UTF-16, and few control characters. */
export function isText(b: Uint8Array): boolean {
  const head = b.subarray(0, 4096);
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) || utf16(b)) return true;
  let odd = 0, zeros = 0;
  for (const c of head) { if (!c) zeros++; else if (c < 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13 && c !== 27) odd++; }
  return zeros <= 8 && zeros * 20 <= head.length && odd <= head.length / 100;
}
