// The unpacked text of a Kindle book, made into plain HTML for made.ts. Old books are one long page whose links name
// a place by its byte; newer ones (KF8) are pages that were cut into a frame and pieces, which are put together here.
import { escAttr, escText } from "./blocks";
import type { Row } from "./mobi-index";
import type { Work } from "./steps";
import { asHtml } from "./xml";
import { damaged, type Bytes } from "./zip";

export type Entry = Row;
interface Book {
  raw: Bytes;
  encoding: string;
  contents: Entry[];
  label(e: Entry): string;
  /** The picture name for the n-th attachment (0 is the first), or "". */
  picture(n: number): string;
}

/** A place to put something, moved to the start of the tag it falls inside. */
export function beforeTag(b: Uint8Array, at: number): number {
  const i = Math.max(0, Math.min(at, b.length));
  for (let k = i - 1; k >= 0 && i - k < 2000; k--) {
    if (b[k] === 0x3e) break; // ">"
    if (b[k] === 0x3c) return k; // "<"
  }
  // Nor inside a letter of several bytes.
  let j = i;
  while (j > 0 && (b[j] & 0xc0) === 0x80) j--;
  return j;
}

/** The bytes as words, with `extra` put in at its places. */
function decodeWith(b: Uint8Array, encoding: string, extra: [at: number, html: string][]): string {
  const read = new TextDecoder(encoding), out: string[] = [];
  let from = 0;
  for (const [at, html] of extra.sort((a, c) => a[0] - c[0])) {
    const to = Math.max(from, beforeTag(b, at));
    out.push(read.decode(b.subarray(from, to)), html);
    from = to;
  }
  out.push(read.decode(b.subarray(from)));
  return out.join("");
}

const hasHeadings = (b: Uint8Array) => /<h[1-6][\s>]/i.test(new TextDecoder("latin1").decode(b.subarray(0, 4_000_000)));
const heading = (book: Book, e: Entry) => { const level = Math.min(4, (e.tags.get(4)?.[0] ?? 0) + 2), label = book.label(e); return label ? `<h${level}>${escText(label)}</h${level}>` : ""; };

export async function mobi6Parts(book: Book, work: Work): Promise<string[]> {
  const latin = new TextDecoder("latin1").decode(book.raw);
  const wanted = new Set([...latin.matchAll(/\bfilepos=["']?0*(\d+)/gi)].map((m) => Number(m[1])).filter((n) => n < book.raw.length));
  const marks: [number, string][] = [...wanted].map((n) => [n, `<a id="fp${n}"></a>`]);
  // A book with no headings gets its contents from the list beside the text.
  if (!hasHeadings(book.raw)) for (const e of book.contents) { const at = e.tags.get(1)?.[0], h = heading(book, e); if (at !== undefined && h) marks.push([at, h]); }
  await work.step();
  const html = decodeWith(book.raw, book.encoding, marks)
    .replace(/<a\b[^>]*>?/gi, (tag) => tag.replace(/\bfilepos=["']?0*(\d+)["']?/i, (_, n: string) => `href="#fp${n}"`))
    .replace(/<img\b[^>]*>?/gi, (tag) => {
      const n = tag.endsWith(">") ? /\brecindex=["']?0*(\d+)/i.exec(tag)?.[1] : undefined;
      if (n === undefined) return tag;
      const name = book.picture(Number(n) - 1);
      return name ? `<img data-pic="${name}" alt="${/\balt="([^"]*)"/i.exec(tag)?.[1] ?? ""}">` : "";
    });
  await work.step();
  return pieces(html.split(/<mbp:pagebreak\b[^<>]*>|<\/mbp:pagebreak>/i));
}

/** A long piece is cut between paragraphs, so that no single parse holds the page up. */
export function pieces(parts: string[], size = 200_000): string[] {
  return parts.flatMap((p) => {
    const out: string[] = [];
    let from = 0;
    while (p.length - from > size) {
      const at = p.indexOf("</p>", from + size);
      if (at < 0) break;
      out.push(p.slice(from, at + 4));
      from = at + 4;
    }
    out.push(p.slice(from));
    return out;
  }).filter((p) => p.trim());
}

const base32 = (s: string) => parseInt(s, 32);

export async function kf8Parts(book: Book, fdst: Bytes | null, skeletons: Entry[], fragments: Entry[], work: Work): Promise<string[]> {
  // The first "flow" is the text; the others are style sheets and drawings.
  let flow = book.raw;
  if (fdst && fdst.length >= 20 && String.fromCharCode(...fdst.subarray(0, 4)) === "FDST") {
    const v = new DataView(fdst.buffer, fdst.byteOffset, fdst.byteLength);
    flow = book.raw.subarray(v.getUint32(12), v.getUint32(16));
  }
  const parts: { bytes: Uint8Array; start: number; end: number; marks: [number, string][] }[] = [];
  let next = 0, built = 0;
  for (const s of skeletons) {
    const count = s.tags.get(1)?.[0] ?? 0, [start, length] = s.tags.get(6) ?? [];
    if (start === undefined || length === undefined || start + length > flow.length) throw damaged();
    let bytes: Uint8Array = flow.subarray(start, start + length), from = start + length;
    for (let k = 0; k < count && next < fragments.length; k++, next++) {
      const f = fragments[next], size = f.tags.get(6)?.[1] ?? 0, at = Math.max(0, Math.min(Number(f.name) - start, bytes.length));
      if (from + size > flow.length) throw damaged();
      const joined = new Uint8Array(bytes.length + size);
      joined.set(bytes.subarray(0, at));
      joined.set(flow.subarray(from, from + size), at);
      joined.set(bytes.subarray(at), at + size);
      bytes = joined;
      from += size;
      // Putting pieces together copies them: a file that would take for ever is refused.
      built += joined.length;
      if (built > 1_500_000_000) throw damaged();
    }
    parts.push({ bytes, start, end: from, marks: [] });
    await work.step();
  }
  /** Marks the place `off` bytes into a fragment, and gives the id to link to. */
  const place = (fid: number, off: number): string => {
    const at = Number(fragments[fid]?.name), part = parts.find((p) => at >= p.start && at < p.end);
    if (!part) return "";
    const id = `kp-${fid}-${off}`;
    if (!part.marks.some(([, html]) => html.includes(`"${id}"`))) part.marks.push([at - part.start + off, `<a id="${id}"></a>`]);
    return id;
  };
  const latin = parts.map((p) => new TextDecoder("latin1").decode(p.bytes));
  const links = new Map<string, string>();
  for (const page of latin) {
    for (const [all, fid, off] of page.matchAll(/kindle:pos:fid:([0-9A-V]+):off:([0-9A-V]+)/gi)) if (!links.has(all)) links.set(all, place(base32(fid), base32(off)));
    await work.step();
  }
  if (!parts.some((p) => hasHeadings(p.bytes))) for (const e of book.contents) {
    const [fid, off] = e.tags.get(6) ?? [], part = parts.find((p) => Number(fragments[fid]?.name) >= p.start && Number(fragments[fid]?.name) < p.end), h = heading(book, e);
    if (part && h) part.marks.push([Number(fragments[fid].name) - part.start + off, h]);
  }
  const embed = (s: string) => { const n = /kindle:embed:([0-9A-V]+)/i.exec(s); return n ? book.picture(base32(n[1]) - 1) : ""; };
  const out: string[] = [];
  for (const p of parts) {
    const page = decodeWith(p.bytes, book.encoding, p.marks)
      .replace(/<svg\b[\s\S]*?(?:<\/svg>|$)/gi, (svg) => { const name = /<\/svg>$/i.test(svg) ? embed(svg) : ""; return name ? `<img data-pic="${name}" alt="">` : svg; })
      .replace(/<img\b[^>]*>?/gi, (tag) => { if (/^<img data-pic=/.test(tag) || !tag.endsWith(">")) return tag; const name = embed(tag); return name ? `<img data-pic="${name}" alt="${escAttr(/\balt="([^"]*)"/i.exec(tag)?.[1] ?? "")}">` : ""; })
      .replace(/kindle:pos:fid:[0-9A-V]+:off:[0-9A-V]+/gi, (all) => (links.get(all) ? `#${links.get(all)}` : ""));
    out.push(asHtml(page).replace(/<head\b[\s\S]*?(<\/head>|$)/i, (head, end) => (end ? "" : head)).replace(/<\/?(?:html|body)\b[^>]*>/gi, ""));
    await work.step();
  }
  return pieces(out);
}
