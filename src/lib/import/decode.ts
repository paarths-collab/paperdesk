// Bytes → text, whatever a file was saved as: UTF-8, UTF-16, or the older Windows encoding for western European text.

const decode = (b: Uint8Array, label: string, strict = false): string | null => {
  try { return new TextDecoder(label, { fatal: strict }).decode(b); } catch { return null; }
};

/** UTF-16 without its opening mark: every other byte of western text is zero, and which one says the order. */
function utf16(b: Uint8Array): "utf-16le" | "utf-16be" | "" {
  const n = Math.min(b.length, 1024) & ~1;
  let even = 0, odd = 0;
  for (let i = 0; i < n; i += 2) { if (!b[i]) even++; if (!b[i + 1]) odd++; }
  if (n < 4 || Math.max(even, odd) < n / 5) return "";
  return odd > even * 4 ? "utf-16le" : even > odd * 4 ? "utf-16be" : "";
}

/** `said` is the encoding the file names itself, if any. It is only believed when the bytes don't tell. */
export function decodeText(b: Uint8Array, said = ""): string {
  const wide = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : utf16(b);
  if (wide) return decode(b, wide) ?? "";
  const strict = decode(b, "utf-8", true);
  if (strict !== null) return strict;
  // A few broken bytes in what is otherwise UTF-8 shouldn't spoil every accent in the text.
  const loose = decode(b, "utf-8") ?? "", broken = (loose.match(/\ufffd/g) ?? []).length, fine = (loose.match(/[^\x00-\x7f\ufffd]/g) ?? []).length;
  if (fine > broken * 10) return loose;
  return (said && !/^utf-?8$/i.test(said) && decode(b, said)) || (decode(b, "windows-1252") ?? loose);
}

/** The encoding an XML or HTML file names in its first lines ("" when it doesn't). */
export function namedEncoding(b: Uint8Array): string {
  const head = decode(b.subarray(0, 1024), "windows-1252") ?? "";
  return /<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)/i.exec(head)?.[1] ?? /<meta[^>]*\bcharset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)?.[1] ?? "";
}

/** Text or something else (a picture, a program)? Text has no zero bytes, except as UTF-16, and few control characters. */
export function isText(b: Uint8Array): boolean {
  const head = b.subarray(0, 4096);
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) || utf16(b)) return true;
  let odd = 0;
  for (const c of head) { if (!c) return false; if (c < 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13 && c !== 27) odd++; }
  return odd <= head.length / 100;
}
