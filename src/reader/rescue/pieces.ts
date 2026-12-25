// A passage in short pieces, one idea to a line, cut out of its own sentences. A block of text becomes something to
// take in bit by bit, and it works without AI: nothing here is written, only divided.
import { keyTerms } from "../../lib/gist";
import type { Place } from "../../lib/search";
import { sentences, words } from "../../lib/sentences";
import type { KitApi } from "../kit";
import { unitsOf } from "../units";

/** A piece of this many words is read in one go; a shorter one than LEAST isn't an idea by itself. */
const ENOUGH = 9, LEAST = 3;
/** Words that begin a new idea… */
const TURNS = new Set("because but so although though while when where which who whose whom if unless until since whereas before after क्योंकि लेकिन जब जो जिससे ताकि अगर कि".split(" "));
/** …those that only sometimes do… */
const JOINS = new Set("and or then than और या तो".split(" "));
/** …and those that stay with such a word: “as if”, “even though”. */
const STAYS = new Set("as even only just especially".split(" "));
/** Ordinary doing words: they are in every text, so they say little about this one. */
const WEAK = new Set(("call calls called work works worked working hold holds held stop stops stopped move moves moved start starts started turn turns turned ask asks asked asking " +
  "answer answers answered bring brings brought feel feels felt leave leaves left begin begins began become becomes became seem seems seemed show shows showed shown mean means meant " +
  "need needs needed help helps helped helping try tries tried trying run runs ran set sets happen happens happened reach reaches reached lose loses lost watch watched talk talked " +
  "carry carries carried stay stays stayed follow follows followed choose chose open opened close closed pour owed bright difficult easy hard real simple " +
  "nobody anybody somebody everybody anyone none").split(" "));
const bare = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");

/** One sentence in pieces, as places in the text. */
function divide(text: string, all: Place[], from: number, to: number): Place[] {
  const whole: Place[] = [[all[from][0], all[to - 1][1]]], count = to - from;
  let best = -1, most = 0, open = 0;
  for (let i = from + 1; i < to; i++) {
    const before = text.slice(...all[i - 1]), next = text.slice(...all[i]), then = i + 1 < to ? bare(text.slice(...all[i + 1])) : "";
    open += (before.match(/[([]/g)?.length ?? 0) - (before.match(/[)\]]/g)?.length ?? 0);
    if (open > 0 || i - from < LEAST || to - i < LEAST) continue;
    const strong = /[;:—–][)"'”’\]]*$/.test(before) || /^[—–(]/.test(next), join = JOINS.has(bare(next));
    // Not the comma in a list (“flour, oil and salt”).
    const comma = /,["'”’)]*$/.test(before) && !(JOINS.has(then) && !join), turn = STAYS.has(bare(next)) ? TURNS.has(then) : TURNS.has(bare(next)) && !STAYS.has(bare(before));
    const weight = strong ? 5 : count <= ENOUGH ? 0 : (comma ? 2.5 : 0) + (turn ? 2 : join && (comma || count > 14) ? 1 : 0);
    // Between equally good places, the one nearest the middle.
    const score = weight && weight - (2 * Math.abs(i - (from + to) / 2)) / count;
    if (score > most) { most = score; best = i; }
  }
  return best < 0 ? whole : [...divide(text, all, from, best), ...divide(text, all, best, to)];
}
/** The sentences of a text, each in pieces. */
export function inPieces(text: string, lang?: string): Place[][] {
  return [...text.matchAll(/[^\n]+/g)].flatMap((line) => sentences(line[0], lang).map(([a, b]) => {
    const at = line.index + a, all = words(text.slice(at, line.index + b), lang).map(([x, y]): Place => [x + at, y + at]);
    return all.length ? divide(text, all, 0, all.length) : [];
  })).filter((s) => s.length);
}

/** What a text keeps talking about, most important first. */
export const strongTerms = (text: string, n: number, lang?: string): string[] => keyTerms(text, n, lang).filter((t) => !t.split(" ").some((w) => WEAK.has(w.toLowerCase())));
/** A passage's own key words: a few, more in a longer one. `around` is the text it stands in, which shows what matters there. */
export function keyWords(passage: string, around: string, lang?: string): string[] {
  const size = words(passage, lang).length, n = Math.max(1, Math.min(6, Math.round(size / 12))), found: string[] = [];
  // A sentence or two have no key words of their own, only those the text around them comes back to.
  const matters = (t: string) => size > 24 || (around.match(finder([t]))?.length ?? 0) > 1;
  for (const t of [...strongTerms(around, 40, lang), ...strongTerms(passage, 12, lang)]) {
    if (found.length < n && holds(passage, t) && !found.some((f) => holds(f, t) || holds(t, f)) && matters(t)) found.push(t);
  }
  return found;
}
/** Finds these words, in the singular or the plural, as whole words. */
function finder(terms: string[]): RegExp {
  const any = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/(?<=\p{L}{3}[^s])s$/u, "")).sort((a, b) => b.length - a.length).join("|");
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${any})(?:e?s)?(?![\\p{L}\\p{M}\\p{N}])`, "giu");
}
export const holds = (text: string, term: string): boolean => !!term && finder([term]).test(text);
/** A text cut at these words, so they can be marked: ["It holds a few ", "ideas", " at once."] with every second one a key word. */
export function cutAt(text: string, terms: string[]): string[] {
  if (!terms.length) return [text];
  const out: string[] = [];
  let at = 0;
  for (const m of text.matchAll(finder(terms))) { out.push(text.slice(at, m.index), m[0]); at = m.index + m[0].length; }
  return [...out, text.slice(at)];
}

/** A part of the item with every paragraph on its own line (its own text runs on without breaks), and the way back to places in the item. */
export function linesOf(api: KitApi, from: number, to: number, headings = false): { text: string; back(p: Place): Place } {
  const all = api.text(), starts: number[] = [], places: number[] = [];
  let text = "";
  for (const b of unitsOf(api).blocks) {
    if ((b.heading && !headings) || b.end <= from || b.start >= to) continue;
    const a = Math.max(from, b.start), line = all.slice(a, Math.min(to, b.end)).replace(/\n/g, " ");
    if (!line.trim()) continue;
    starts.push(text.length); places.push(a);
    text += `${line}\n`;
  }
  const at = (o: number) => { let i = starts.length - 1; while (i > 0 && starts[i] > o) i--; return places[i] + o - starts[i]; };
  return { text, back: ([a, b]) => [at(a), at(b - 1) + 1] };
}
