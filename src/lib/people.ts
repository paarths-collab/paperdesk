// Who is who, from the text alone: names are found by their capitals and where they stand, without any AI. Nothing
// after the place given is looked at, so nothing can be given away. Scripts without capitals (Hindi, Arabic, Chinese)
// have no names to find this way: there, someone picks a name in the text and it is looked for.
import { fold } from "./search";
import { sentences } from "./sentences";

export interface Span { start: number; end: number }
export interface Person {
  /** As the text most often calls them. */
  name: string;
  /** Other names that are the same one. */
  also: string[];
  /** Where each mention is, in order. */
  mentions: Span[];
}
export interface Passage extends Span { text: string }

const TITLE = "Mr|Mrs|Miss|Ms|Mx|Dr|Sir|Lady|Lord|Captain|Capt|Colonel|Col|General|Major|King|Queen|Prince|Princess|Professor|Prof|Rev|Reverend|Saint|St|Aunt|Uncle|Father|Sister|Brother|Judge|Count|Countess|Duke|Duchess|Emperor|Empress|President";
const WORD = "\\p{Lu}[\\p{L}\\p{M}]*(?:[’'-]\\p{Lu}?[\\p{L}\\p{M}]+)*";
/** A title and/or capitalised words, with "de", "von" and the like between them. */
const NAME = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:(?:${TITLE})\\.?[ \\u00a0]+)?${WORD}(?:(?:[ \\u00a0]+(?:de|von|van|da|del|der|la|le|bin))*[ \\u00a0]+${WORD})*`, "gu");
const PLACE = /\s(?:Park|Hall|House|Street|Road|Lane|Square|Court|Abbey|Castle|Lodge|Cottage|Manor|River|Lake|Island|City|County|Station|Bridge|Hill)$/u;
const TITLED = new RegExp(`^(?:${TITLE})\\.?\\s+`, "u");
const ONLY_TITLE = new RegExp(`^(?:${TITLE})$`, "u");
/** Words written with a capital that are nobody's name, or only begin a sentence. */
const NOT = new Set(("i the a an he she it its they them we you yes no oh ah but and or nor if when what who whom why how then there here this that these those my your his her their our so not now well indeed perhaps however though although " +
  "yet still also only even just after before while since because as at by for from in into of on to up upon with without within about over under between through during until once each every all any some such much many more most few other another both either neither " +
  "one two three four five six seven eight nine ten first second third next last new old good great little dear poor very quite do does did is am are was were be been being have has had will would shall should can could may might must let see look come go " +
  "chapter part book volume section page figure table note contents preface introduction conclusion appendix index " +
  "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december " +
  "later soon meanwhile finally suddenly today tomorrow yesterday again always never often sometimes " +
  "english french german american british indian chinese european asian african roman greek latin god christmas easter internet").split(" "));

/** A name's words without the titles: "Mrs. Long" is "Long". */
export const partsOf = (name: string): string[] => name.split(/\s+/).filter((w) => w && !ONLY_TITLE.test(w.replace(/\.$/, "")));
const isTitle = (w: string) => ONLY_TITLE.test(w.replace(/\.$/, ""));
/** A name's own words: those of `partsOf` without "de", "van" and the like. */
export const ownWords = (name: string): string[] => partsOf(name).filter((w) => !/^\p{Ll}/u.test(w));
/** What two ways of writing one name have in common: case, accents, kind of apostrophe and the dot after a title don't count. */
export const nameKey = (name: string): string => fold(name).trim().split(/\s+/).map((w) => (w.endsWith(".") && new RegExp(`^(?:${TITLE})\\.$`, "iu").test(w) ? w.slice(0, -1) : w)).join(" ");

const bare = (s: string) => s.replace(/[’']s$/u, "").replace(/\s+/g, " ");
/** Does a sentence begin here? Only spaces and opening marks lie between it and the end of the one before. */
function begins(line: string, at: number): boolean {
  const before = line.slice(Math.max(0, at - 12), at).replace(/[\s"'“”‘’([—–-]+$/u, "");
  return !before || /[.!?…:]$/.test(before);
}

interface Found { key: string; said: string; start: number; end: number; inside: boolean; place: boolean }
/** The names that could be in one paragraph, `at` being where it starts in the text. */
function candidates(line: string, at: number): Found[] {
  const out: Found[] = [];
  for (const m of line.matchAll(NAME)) {
    let start = m.index, said = m[0];
    // "But Elizabeth" is Elizabeth.
    for (let first; (first = /^([^\s]+)\s+/.exec(said)) && !ONLY_TITLE.test(first[1].replace(/\.$/, "")) && NOT.has(fold(first[1]));) { start += first[0].length; said = said.slice(first[0].length); }
    const name = bare(said);
    if (name.length < 2 || NOT.has(fold(name)) || ONLY_TITLE.test(name.replace(/\.$/, "")) || /^[IVXLC]+$/.test(name)) continue;
    out.push({
      key: fold(name.replace(/^(\p{L}+)\./u, "$1")), said: name, start: at + start, end: at + start + said.replace(/[’']s$/u, "").length,
      inside: !begins(line, start) || TITLED.test(name), place: /\b(?:in|at|near|into)\s+$/i.test(line.slice(Math.max(0, start - 6), start)),
    });
  }
  return out;
}

/** Puts bare first names and surnames together with the one full or titled name they can only belong to. */
function together(people: Person[]): Person[] {
  const out = new Set(people);
  for (const one of people) {
    if (one.name.includes(" ")) continue;
    const word = fold(one.name);
    const owners = people.filter((p) => {
      const parts = fold(p.name).split(" ");
      return p !== one && parts.length > 1 && (parts[parts.length - 1] === word || (parts[0] === word && !TITLED.test(p.name)));
    });
    if (owners.length !== 1 || !out.has(owners[0])) continue;
    join(owners[0], one);
    out.delete(one);
  }
  return [...out];
}
/** Adds one person's mentions and names to another's. The name used most is the one shown. */
export function join(into: Person, other: Person): void {
  const names = [into.name, ...into.also, other.name, ...other.also];
  if (other.mentions.length > into.mentions.length) into.name = other.name;
  into.also = [...new Set(names)].filter((n) => n !== into.name);
  into.mentions = [...into.mentions, ...other.mentions].sort((a, b) => a.start - b.start);
}

const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
/** As long is worked before the page gets a turn. */
const SLICE_MS = 30;

/** The names in the text up to `upTo`, those who matter most first. `blocks` are its paragraphs. In steps, so that a long book holds nothing up. */
export async function findPeople(text: string, blocks: readonly Span[], upTo: number, lang = "en", signal?: AbortSignal): Promise<Person[]> {
  const found = new Map<string, Found[]>(), small = new Map<string, number>();
  let since = Date.now();
  for (const b of blocks) {
    if (b.start >= upTo) break;
    const line = text.slice(b.start, Math.min(b.end, upTo));
    for (const c of candidates(line, b.start)) { const list = found.get(c.key); if (list) list.push(c); else found.set(c.key, [c]); }
    for (const w of line.match(/(?<![\p{L}\p{M}])\p{Ll}[\p{L}\p{M}]*/gu) ?? []) small.set(w, (small.get(w) ?? 0) + 1);
    if (Date.now() - since > SLICE_MS) { await breathe(); signal?.throwIfAborted(); since = Date.now(); }
  }
  const people: Person[] = [];
  for (const list of found.values()) {
    const name = list[0].said, titled = TITLED.test(name), inside = list.filter((f) => f.inside).length;
    if (!titled) {
      // One word only ever first in a sentence, or mostly written small elsewhere: an ordinary word.
      if (!name.includes(" ") && (!inside || (small.get(name.toLowerCase()) ?? 0) >= list.length)) continue;
      // Where things happen, not who does them.
      if (list.filter((f) => f.place).length >= list.length * 0.4 && list.length > 1) continue;
      // German writes every noun with a capital: only titled names can be told there.
      if (lang.startsWith("de")) continue;
    }
    people.push({ name, also: [], mentions: list.map(({ start, end }) => ({ start, end })) });
  }
  // "Netherfield Park" is somewhere, and so is "Netherfield" where it stands for that.
  return together(people).filter((p) => ![p.name, ...p.also].some((n) => !TITLED.test(n) && PLACE.test(n))).filter((p) => p.mentions.length > 1 || TITLED.test(p.name)).sort((a, b) => b.mentions.length - a.mentions.length || a.mentions[0].start - b.mentions[0].start);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const capitals = /[\p{Lu}\p{Lt}]/u;
/** Without accents and with straight apostrophes, capitals kept, and as long as before: places stay where they were. */
const unmarked = (s: string) => s.replace(/[\u00c0-\u024f\u1e00-\u1eff]/g, (c) => c.normalize("NFD")[0]).replace(/[\u2018\u2019\u02bc]/g, "'");
/** A name as it may be written: as picked, with a capital first ("Van Gogh" begins a sentence), all in capitals, and (picked from a heading in capitals) as usual. */
function spellings(name: string): string[] {
  const loud = name.toUpperCase(), usual = name === loud ? name.toLowerCase().replace(/(?<![\p{L}\p{M}'])\p{L}/gu, (c) => c.toUpperCase()) : name;
  return [...new Set([name, name.charAt(0).toUpperCase() + name.slice(1), loud, usual])];
}
/** Scripts written without spaces between words, or with endings stuck to names: a name there has no word edges. */
const JOINED = "[\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}\\p{scx=Hangul}\\p{scx=Thai}\\p{scx=Lao}\\p{scx=Khmer}\\p{scx=Myanmar}]";
const joined = new RegExp(JOINED, "u"), letter = `(?!${JOINED})[\\p{L}\\p{M}]`;
function pattern(name: string): string {
  const body = name.split(/\s+/).map((w) => (isTitle(w) ? `${escape(w.replace(/\.$/, ""))}\\.?` : escape(w))).join("\\s+");
  return `${joined.test(name.charAt(0)) ? "" : `(?<!${letter})`}${body}${joined.test(name.slice(-1)) ? "" : `(?!${letter})`}`;
}
/**
 * Every mention of any of these names before `upTo`: how a name someone picked is looked for, in any script. A name
 * with a capital is only found with it, so that Will is not "it will". One without (another script, or picked in small
 * letters) is found either way. Accents, kind of apostrophe and the dot after a title make no difference.
 */
export function mentionsOf(text: string, names: readonly string[], upTo: number): Span[] {
  const list = names.map((n) => unmarked(n).trim()).filter((n) => /\p{L}/u.test(n)).sort((a, b) => b.length - a.length);
  const read = unmarked(text.slice(0, Math.max(0, upTo)));
  const find = (some: readonly string[], flags: string): Span[] => (some.length
    ? Array.from(read.matchAll(new RegExp(some.map(pattern).join("|"), flags)), (m) => ({ start: m.index, end: m.index + m[0].length }))
    : []);
  const found = [...find(list.filter((n) => capitals.test(n)).flatMap(spellings), "gu"), ...find(list.filter((n) => !capitals.test(n)), "giu")];
  let end = 0;
  return found.sort((a, b) => a.start - b.start || b.end - a.end).filter((m) => m.start >= end && (end = m.end) > 0);
}

/**
 * The words before `upTo` that look like this one with another ending, as names have in Russian or Finnish: it begins
 * the same, all but the last two letters, and is not much longer. Only for a word with a capital and four letters or more.
 */
export function formsOf(text: string, word: string, upTo: number): string[] {
  const base = fold(word);
  if (base.length < 4 || !/^\p{Lu}/u.test(word)) return [];
  const stem = base.slice(0, Math.max(3, base.length - 2)), forms = new Set<string>();
  for (const [w] of text.slice(0, upTo).matchAll(/(?<![\p{L}\p{M}])\p{Lu}[\p{L}\p{M}]*/gu)) if (w.length <= base.length + 3 && fold(w).startsWith(stem)) forms.add(w);
  return [...forms];
}

/** What a full name the text never writes as it is goes by there: without its title, the first name, the surname, or one of those with another ending. */
export function standsFor(text: string, name: string, upTo: number): string[] {
  const own = ownWords(name), first = own[0], last = own[own.length - 1];
  if (!first) return [];
  const found = [partsOf(name).join(" "), first, last].find((n) => mentionsOf(text, [n], upTo).length);
  if (found) return [found];
  const surname = formsOf(text, last, upTo);
  return surname.length ? surname : formsOf(text, first, upTo);
}

/** The sentence a mention stands in. */
export function sentenceAt(text: string, blocks: readonly Span[], at: number, upTo: number, lang?: string): Passage | null {
  const b = blocks.find((x) => x.start <= at && at < x.end);
  if (!b) return null;
  const line = text.slice(b.start, Math.min(b.end, upTo));
  const s = sentences(line, lang).find(([a, z]) => b.start + a <= at && at < b.start + z);
  return s ? { start: b.start + s[0], end: b.start + s[1], text: line.slice(s[0], s[1]).replace(/\s+/g, " ") } : null;
}

const TELLS = /\b(?:(?:is|was|became)\s+(?:a|an|the)\b|(?:daughter|son|wife|husband|mother|father|sister|brother|friend|cousin|servant|aunt|uncle|niece|nephew)\s+of\b|who\s+(?:is|was|had)\b|born\b|known as\b|called\b)/i;
/** The sentences that say the most about someone: where they first come, and those that say what they are. */
export function tellingPassages(text: string, blocks: readonly Span[], mentions: readonly Span[], upTo: number, lang?: string, most = 4): Passage[] {
  const seen = new Map<number, Passage>();
  const first = mentions[0] && sentenceAt(text, blocks, mentions[0].start, upTo, lang);
  if (first) seen.set(first.start, first);
  // A name that comes hundreds of times is looked at where it is new and where it is latest.
  for (const m of mentions.length > 200 ? [...mentions.slice(0, 100), ...mentions.slice(-100)] : mentions) {
    if (seen.size >= most) break;
    const s = sentenceAt(text, blocks, m.start, upTo, lang);
    if (s && TELLS.test(s.text)) seen.set(s.start, s);
  }
  const last = mentions.length > 1 && sentenceAt(text, blocks, mentions[mentions.length - 1].start, upTo, lang);
  if (last && seen.size < most) seen.set(last.start, last);
  return [...seen.values()].sort((a, b) => a.start - b.start);
}

/** Those who are named in the same paragraphs, the most often first. */
export function appearsWith(person: Person, all: readonly Person[], blocks: readonly Span[], most = 5): string[] {
  const blockOf = (at: number) => { let lo = 0, hi = blocks.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (blocks[mid].end > at) hi = mid; else lo = mid + 1; } return lo; };
  const mine = new Set(person.mentions.map((m) => blockOf(m.start)));
  return all.filter((p) => p.name !== person.name)
    .map((p) => ({ name: p.name, n: new Set(p.mentions.map((m) => blockOf(m.start)).filter((b) => mine.has(b))).size }))
    .filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, most).map((x) => x.name);
}

/** Joins and splits someone made by hand. `joins`: these are one person. `apart`: this name is nobody else's. */
export interface ByHand { joins: string[][]; apart: string[] }
export function byHand(people: readonly Person[], text: string, upTo: number, { joins, apart }: ByHand): Person[] {
  let out: Person[] = people.map((p) => ({ ...p, also: [...p.also], mentions: [...p.mentions] }));
  const names = (p: Person) => [p.name, ...p.also].map(nameKey);
  for (const name of apart) {
    const owner = out.find((p) => p.also.some((n) => nameKey(n) === nameKey(name)));
    if (!owner) continue;
    const taken = mentionsOf(text, [name], upTo), starts = new Set(taken.map((m) => m.start));
    owner.also = owner.also.filter((n) => nameKey(n) !== nameKey(name));
    owner.mentions = owner.mentions.filter((m) => !starts.has(m.start));
    out.push({ name, also: [], mentions: taken });
  }
  for (const group of joins) {
    const same = out.filter((p) => names(p).some((n) => group.some((g) => nameKey(g) === n)));
    if (same.length < 2) continue;
    const [into, ...rest] = same.sort((a, b) => b.mentions.length - a.mentions.length);
    rest.forEach((p) => join(into, p));
    out = out.filter((p) => !rest.includes(p));
  }
  return out.sort((a, b) => b.mentions.length - a.mentions.length);
}
