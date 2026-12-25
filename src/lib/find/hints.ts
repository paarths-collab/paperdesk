// What to try when nothing was found: a word spelled the way it is in the library, fewer words, without the quotation
// marks, or everywhere. Only searches that do find something are suggested.
import { eachWord, has, nextHit, placeIn, readQuery, tooShort, type Searchable, type Term } from "./match";
import { within } from "./search";
import { inTurns, type Shelf } from "./shelf";
import type { Hint, Question, Scope } from "./types";

const MOST = 2;
const isScoped = (s: Scope) => Object.values(s).some(Boolean);

/** Something that can be found: its own words, and what else is known about it. */
interface Thing { own: Searchable[]; names: string; about: string; here: boolean }

async function things(shelf: Shelf, scope: Scope): Promise<Thing[]> {
  await shelf.open();
  const all: Thing[] = [], fits = within(shelf, scope), scoped = isScoped(scope);
  const made = (docId: string, own: Searchable) => {
    const item = docId ? shelf.items.get(docId) : undefined;
    all.push({ own: [own], names: "", about: item?.about ?? "", here: scoped ? fits(item) : true });
  };
  const turn = inTurns();
  for await (const batch of shelf.read()) for (const item of batch) {
    const body = shelf.ready(item);
    all.push({ own: body ? [body.s] : [], names: [item.title, item.author, item.labels].join("\n"), about: item.about, here: fits(item) });
    await turn();
  }
  for (const { row, s } of [...shelf.highlights, ...shelf.cards, ...shelf.tasks]) if (!row.docId || shelf.items.has(row.docId)) made(row.docId, s);
  for (const { row, s } of shelf.notes) made(row.docId, s);
  return all;
}
/** Which of the terms a thing has, as bits. 0 when none of them is in the thing itself. */
function bits(t: Thing, terms: Term[]): number {
  let own = 0, known = 0;
  terms.forEach((term, i) => {
    if (t.own.some((s) => has(s.folded, term)) || (t.names && has(t.names, term))) own |= 1 << i;
    else if (has(t.about, term)) known |= 1 << i;
  });
  return own && own | known;
}
const every = (terms: Term[]) => 2 ** terms.length - 1;
const count = (n: number) => { let c = 0; for (; n; n &= n - 1) c++; return c; };

/** How many letters to change, add, leave out or swap to get from one word to the other (more than `most` = too many). */
export function distance(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [], row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    if (Math.min(...next) > most) return most + 1;
    before = row; row = next;
  }
  return row[b.length];
}
/** The word of the library that is closest in spelling, or "" when none is close. Common words win over rare ones. */
function closest(word: string, vocabulary: Map<string, number>): string {
  const most = word.length < 5 ? 1 : 2;
  let best = "", least = Infinity;
  if (word.length < 3) return best;
  for (const [w, n] of vocabulary) {
    if (w.length < 3) continue;
    const d = distance(word, w, most);
    if (d > most) continue;
    const cost = 10 * d - Math.min(5, Math.log2(n)) - (w[0] === word[0] ? 6 : 0);
    if (cost < least) { least = cost; best = w; }
  }
  return best;
}
/** A folded word the way it is written most often, with its accents ("kierkegaard" → "Kierkegaard"). */
function asWritten(word: string, all: Thing[]): string {
  const term = { words: [word], tight: [false], exact: true, open: false, typed: "" }, forms = new Map<string, number>();
  let seen = 0;
  for (const s of all.flatMap((t) => t.own)) {
    for (let h = nextHit(s.folded, term); h && seen < 40; h = nextHit(s.folded, term, h.end), seen++) {
      const form = s.text.slice(placeIn(s, h.start), placeIn(s, h.end));
      forms.set(form, (forms.get(form) || 0) + 1);
    }
    if (seen >= 40) break;
  }
  return [...forms].sort((a, b) => b[1] - a[1])[0]?.[0] ?? word;
}

export async function hints(shelf: Shelf, { q, scope }: Question, signal: AbortSignal): Promise<Hint[]> {
  const terms = readQuery(q), out: Hint[] = [];
  if (!terms.length || tooShort(terms) || terms.some((t) => t.sign)) return out;
  const plain = readQuery(q.replace(/["“”„]/g, " ")), all = await things(shelf, scope);
  if (signal.aborted) return out;
  let quotes = false, everywhere = false, known = 0;
  const turn = inTurns(), pause = async () => { await turn(); return signal.aborted; };
  const sets = new Map<number, number>(); // the words that do go together here, and how often
  for (const t of all) {
    const typed = bits(t, terms), loose = bits(t, plain);
    known |= loose;
    everywhere ||= typed === every(terms);
    if (t.here) { quotes ||= loose === every(plain); if (loose) sets.set(loose, (sets.get(loose) || 0) + 1); }
    if (await pause()) return [];
  }

  let words = plain; // as they are typed, or as they are spelled here
  const missing = plain.map((t, i) => (known & (1 << i) || t.words.length > 1 ? "" : t.words[0]));
  if (missing.some(Boolean)) {
    const vocabulary = new Map<string, number>(), add = (w: string) => { vocabulary.set(w, (vocabulary.get(w) || 0) + 1); };
    for (const t of all) {
      for (const s of t.own) eachWord(s.folded, add);
      eachWord(t.names, add);
      if (await pause()) return [];
    }
    const better = plain.map((t, i) => { const w = missing[i] && closest(missing[i], vocabulary); return w ? asWritten(w, all) : t.typed; }).join(" ");
    if (better !== plain.map((t) => t.typed).join(" ")) {
      words = readQuery(better);
      sets.clear();
      for (const t of all) { const set = t.here ? bits(t, words) : 0; if (set) sets.set(set, (sets.get(set) || 0) + 1); }
      if (sets.has(every(words))) out.push({ why: "spelling", q: better });
    }
  }
  if (quotes && plain.length > terms.length) out.push({ why: "quotes", q: plain.map((t) => t.typed).join(" ") });
  if (everywhere && isScoped(scope)) out.push({ why: "everywhere", q });
  // The most words that go together, and the best others that aren't part of those.
  const [most, ...rest] = [...sets].sort((a, b) => count(b[0]) - count(a[0]) || b[1] - a[1] || a[0] - b[0]).map(([set]) => set);
  if (most && most !== every(words)) {
    for (const set of [most, rest.find((x) => (x | most) !== most)]) if (set) out.push({ why: "fewer", q: words.filter((_, i) => set & (1 << i)).map((t) => t.typed).join(" ") });
  }
  return out.slice(0, MOST);
}
