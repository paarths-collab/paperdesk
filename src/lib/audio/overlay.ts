// A book that brings its own narration (EPUB 3 "media overlays"): SMIL files that say which words of a page are
// heard from when to when in a sound file. The words are looked up in the item's text, so the item's HTML needs
// nothing added to it.
import { checkLock, readBook } from "../import/book";
import { all, attr, parsePage, parseXml, resolve, textIn } from "../import/xml";
import type { Zip } from "../import/zip";

/** A clock value in any of the forms SMIL allows, in seconds. NaN when it is none. */
export function clock(value: string): number {
  const v = value.trim();
  let m = /^(?:(\d+):)?([0-5]?\d):([0-5]?\d(?:\.\d*)?)$/.exec(v);
  if (m) return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  m = /^(\d+(?:\.\d*)?|\.\d+)\s*(h|min|s|ms)?$/.exec(v);
  if (!m) return NaN;
  return Number(m[1]) * ({ h: 3600, min: 60, s: 1, ms: 0.001 }[m[2] ?? "s"] as number);
}

/** One piece of narration: the words of one element, from `begin` to `end` of a sound file. */
export interface Par { page: string; id: string; audio: string; begin: number; end: number }

/** The pieces of one SMIL file, in order, however deeply the sequences are nested. Broken ones are left out. */
export function parseSmil(xml: string, path: string): Par[] {
  return all(parseXml(xml), "par").flatMap((par) => {
    const text = all(par, "text")[0], audio = all(par, "audio")[0];
    const at = text && resolve(path, attr(text, "src")), sound = audio && resolve(path, attr(audio, "src"));
    if (!at?.hash || !sound) return [];
    const begin = audio.hasAttribute("clipBegin") ? clock(attr(audio, "clipBegin")) : 0, end = audio.hasAttribute("clipEnd") ? clock(attr(audio, "clipEnd")) : Infinity;
    return begin >= 0 && end > begin ? [{ page: at.path, id: at.hash, audio: sound.path, begin, end }] : [];
  });
}

export interface Narrated extends Par { text: string }

/** All the narration of a book, in reading order, with the words of each piece. Null when the book has none. */
export async function readOverlays(zip: Zip): Promise<Narrated[] | null> {
  await checkLock(zip);
  const named = attr(all(parseXml(await textIn(zip, "META-INF/container.xml")), "rootfile")[0], "full-path");
  const opf = zip.find(named) || zip.names.find((n) => /\.opf$/i.test(n)) || "", pack = parseXml(await textIn(zip, opf));
  const items = new Map(all(pack, "item").map((i) => [attr(i, "id"), i]));
  if (![...items.values()].some((i) => attr(i, "media-overlay"))) return null;
  const { files } = await readBook(zip), smil = new Map<string, string>();
  for (const item of items.values()) {
    const page = resolve(opf, attr(item, "href")), over = items.get(attr(item, "media-overlay")), at = over && resolve(opf, attr(over, "href"));
    if (page && at) smil.set(zip.find(page.path), zip.find(at.path));
  }
  const out: Narrated[] = [], pages = new Map<string, Document>(), seen = new Set<string>();
  for (const file of files) {
    const path = smil.get(file);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    for (const par of parseSmil(await textIn(zip, path), path)) {
      const page = zip.find(par.page);
      if (!page) continue;
      let doc = pages.get(page);
      if (!doc) pages.set(page, (doc = parsePage(await textIn(zip, page))));
      const text = doc.getElementById(par.id)?.textContent ?? "";
      if (text.trim()) out.push({ ...par, audio: zip.find(par.audio) || par.audio, text });
    }
    // One long loop for a long book: let the page breathe.
    await new Promise<void>((done) => setTimeout(done));
  }
  return out;
}

/** The text with blanks and invisible marks taken out, and where each of the characters left was. */
function squeeze(text: string): { short: string; at: number[] } {
  let short = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (/[\s\u00ad\u200b\u2060\ufeff]/.test(c)) continue;
    short += c; at.push(i);
  }
  return { short, at };
}

/** A piece this far beyond the last one found is taken for another place that happens to say the same. */
const AHEAD = 20_000;

/** Where each piece's words are in the item's text, going forwards through it. Those that aren't there are left out. */
export function placeInText<P extends { text: string }>(pieces: P[], text: string): (P & { start: number; stop: number })[] {
  const whole = squeeze(text), out: (P & { start: number; stop: number })[] = [];
  let cursor = 0;
  for (const p of pieces) {
    const words = squeeze(p.text).short;
    if (!words) continue;
    let i = whole.short.indexOf(words, cursor);
    // Far ahead only for something long enough to be sure of.
    if (i < 0 || (i - cursor > AHEAD && words.length < 30)) continue;
    out.push({ ...p, start: whole.at[i], stop: whole.at[i + words.length - 1] + 1 });
    cursor = i + words.length;
  }
  return out;
}
