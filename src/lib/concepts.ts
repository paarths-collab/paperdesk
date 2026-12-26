// The ideas that run through what someone has read, and how they hang together. Nothing here reads the database or asks
// the AI: it is given the items, the words that stand out in each, the highlights, notes and what people changed, and
// works out the ideas. An idea comes from a tag, from a term that several items share, or from the AI (on request).
import { bare } from "./gist";
import { fold } from "./search";
import { sentences, words } from "./sentences";

export type IdeaSource = "tag" | "term" | "ai";
/** What the AI said about one item (task `concepts`). */
export interface AiIdeas { concepts: { name: string; what: string; quote: string }[]; links: { from: string; to: string; how: string }[]; by: string }
/** What the person did to an idea; it goes to their other devices. `into`: it is the same as that one ("" = not any more). */
export interface IdeaEdit { name?: string; into?: string; hidden?: boolean }

export interface Input {
  items: { id: string; lang?: string; tags?: string[] }[];
  /** The words that stand out in each item. */
  terms: ReadonlyMap<string, readonly string[]>;
  ai: ReadonlyMap<string, AiIdeas>;
  highlights: { id: string; docId: string; text: string; note: string; tags?: string[] }[];
  notes: { id: string; title: string; text: string; tags?: string[]; links?: { kind: string; id: string }[] }[];
  edits: ReadonlyMap<string, IdeaEdit>;
}

export interface Idea {
  key: string;
  name: string;
  /** What it is, in the AI's words, one for each item it was found in. */
  what: { text: string; by: string; docId: string }[];
  items: string[];
  highlights: string[];
  notes: string[];
  /** Neighbouring ideas: how strongly, and how they are connected when the AI said. */
  near: Map<string, { weight: number; how: string }>;
  /** Ideas the person joined into this one. */
  also: { key: string; name: string }[];
  from: Set<IdeaSource>;
}
export interface Graph {
  ideas: Map<string, Idea>;
  byItem: Map<string, string[]>;
  hidden: { key: string; name: string }[];
}

// ── One name, however it is written ──
const SAME: Record<string, string> = { analyses: "analysis", theses: "thesis", hypotheses: "hypothesis", crises: "crisis", children: "child", people: "person", men: "man", women: "woman", criteria: "criterion", phenomena: "phenomenon" };
function oneOf(w: string): string {
  if (SAME[w]) return SAME[w];
  if (w.length < 4 || /(ss|us|is|news|ics)$/.test(w)) return w;
  if (/ies$/.test(w)) return w.slice(0, -3) + "y";
  if (/(ches|shes|xes|sses|zzes)$/.test(w)) return w.slice(0, -2);
  return w.endsWith("s") ? w.slice(0, -1) : w;
}
/** British and American spellings come out alike. */
const spelled = (w: string) => w
  .replace(/(?<=..)isation/, "ization").replace(/(?<=..)is(?=(e|ed|es|ing)$)/, "iz").replace(/(?<=..)ys(?=(e|ed|ing)$)/, "yz")
  .replace(/(?<=...)our(?=$|al|ite|able|ing|ed)/, "or").replace(/(?<=..[^aeiou])re$/, "er").replace(/(?<=.e)ll(?=(ing|ed|er)$)/, "l");

/** One word of a name, or of a text, in its plain form. */
const plainly = new Map<string, string>();
function plain(word: string): string {
  let out = plainly.get(word);
  if (out === undefined) {
    if (plainly.size >= 100_000) plainly.clear();
    plainly.set(word, (out = plainer(word)));
  }
  return out;
}
function plainer(word: string): string {
  const w = fold(word.normalize("NFC")).replace(/'s$/, "").replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  return /^[a-z]+$/.test(w) ? spelled(oneOf(w)) : w;
}
const parts = (name: string) => name.split(/[^\p{L}\p{M}\p{N}’']+/u).map(plain).filter(Boolean);
/** What two ways of writing a name have in common: case, accents, hyphens, plurals and spelling don't count. */
export function conceptKey(name: string): string {
  let out = keys.get(name);
  if (out === undefined) {
    if (keys.size >= 100_000) keys.clear();
    keys.set(name, (out = parts(name).join("")));
  }
  return out;
}
const keys = new Map<string, string>();

/** Every run of up to `most` words in a text, as keys. */
export function grams(text: string, most = 3, lang?: string): Set<string> {
  const out = new Set<string>(), last: string[] = [];
  for (const [a, b] of words(text, lang)) {
    const w = plain(bare(text.slice(a, b)));
    if (!w) continue;
    last.push(w);
    if (last.length > most) last.shift();
    for (let i = last.length - 1, key = ""; i >= 0; i--) out.add((key = last[i] + key));
  }
  return out;
}

const heard = new Map<string, Set<string>>();
/** `grams` of a passage or note, remembered: they are asked for again each time the map is drawn. */
export function said(text: string): Set<string> {
  let out = heard.get(text);
  if (!out) {
    if (heard.size >= 20_000) heard.clear();
    heard.set(text, (out = grams(text, MOST_WORDS)));
  }
  return out;
}
/** The longest name, in words, that is looked for in a text. */
const MOST_WORDS = 4;
/** What of a highlight and of a note is looked through for names. */
export const wordsOfMark = (h: { text: string; note: string }) => `${h.text}\n${h.note}`;
export const wordsOfNote = (n: { title: string; text: string }) => `${n.title}\n${n.text}`;

/** The first sentence of a text that mentions one of these keys, as a place in it. */
export function mention(text: string, keys: readonly string[], lang?: string): [number, number] | null {
  const has = (s: string) => { const found = grams(s, 4, lang); return keys.some((k) => found.has(k)); };
  for (const m of text.matchAll(/[^\n]+/g)) {
    if (!has(m[0])) continue;
    for (const [a, b] of sentences(m[0], lang)) if (has(m[0].slice(a, b))) return [m.index + a, m.index + b];
  }
  return null;
}

/** Where an idea ends up after the joins, however many in a row. Joins can go in a circle (two devices, each joining
 *  the other way while apart): then every idea in it ends at the same one, the first by its key. */
export function resolve(key: string, edits: ReadonlyMap<string, IdeaEdit>): string {
  const path = [key];
  for (let next = edits.get(key)?.into; next; next = edits.get(next)?.into) {
    const at = path.indexOf(next);
    if (at >= 0) return path.slice(at).sort()[0];
    path.push(next);
  }
  return path[path.length - 1];
}

// ── Putting it together ──
interface Found { idea: Idea; names: Map<string, number>; items: Set<string>; highlights: Set<string>; notes: Set<string>; keys: Set<string> }
/** Words that stand out in many texts and are no idea. */
const WEAK = new Set("help matter mean need decide start end keep stay change feel work happen try show give call read write mind".split(" ").map(conceptKey));
/** A term is only an idea when this many items share it. */
const SHARED = 2;
/** Terms of a library this large or larger that stand in more than half of it say nothing. */
const BIG = 8;

export function buildGraph({ items, terms, ai, highlights, notes, edits }: Input): Graph {
  const found = new Map<string, Found>(), byItem = new Map<string, Set<string>>(), here = new Set(items.map((i) => i.id));
  const meet = (name: string, from: IdeaSource, weight = 1): Found | undefined => {
    const own = conceptKey(name);
    if (!own || /^\d+$/.test(own)) return undefined;
    const key = resolve(own, edits);
    let f = found.get(key);
    if (!f) found.set(key, (f = { idea: { key, name: "", what: [], items: [], highlights: [], notes: [], near: new Map(), also: [], from: new Set() }, names: new Map(), items: new Set(), highlights: new Set(), notes: new Set(), keys: new Set([key]) }));
    f.keys.add(own);
    if (own === key) f.names.set(name.trim(), (f.names.get(name.trim()) ?? 0) + weight);
    else if (!f.idea.also.some((a) => a.key === own)) f.idea.also.push({ key: own, name: edits.get(own)?.name || name.trim() });
    f.idea.from.add(from);
    return f;
  };
  const inItem = (f: Found | undefined, docId: string) => {
    if (!f || !here.has(docId)) return;
    f.items.add(docId);
    (byItem.get(docId) ?? byItem.set(docId, new Set()).get(docId)!).add(f.idea.key);
  };

  for (const item of items) {
    for (const tag of item.tags ?? []) inItem(meet(tag, "tag", 100), item.id);
    const said = ai.get(item.id);
    for (const c of said?.concepts ?? []) {
      const f = meet(c.name, "ai", 10);
      inItem(f, item.id);
      if (f && c.what) f.idea.what.push({ text: c.what, by: said!.by, docId: item.id });
    }
    for (const t of terms.get(item.id) ?? []) if (!WEAK.has(conceptKey(t)) && t.length > (/^[\p{Script=Latin}\s’'-]+$/u.test(t) ? 3 : 1)) inItem(meet(t, "term"), item.id);
  }
  for (const h of highlights) for (const tag of h.tags ?? []) { const f = meet(tag, "tag", 100); f?.highlights.add(h.id); inItem(f, h.docId); }
  for (const n of notes) for (const tag of n.tags ?? []) meet(tag, "tag", 100)?.notes.add(n.id);

  // A term that only one item has is just a word of it, and one that most of a large library has says nothing.
  for (const [key, f] of found) {
    if (f.idea.from.size > 1 || !f.idea.from.has("term") || edits.get(key)?.name || f.idea.also.length) continue;
    if (f.items.size >= SHARED && (items.length < BIG || f.items.size <= items.length / 2)) continue;
    found.delete(key);
    for (const id of f.items) byItem.get(id)?.delete(key);
  }

  // Where each is mentioned: in the words marked, the notes on them and the person's own notes.
  const wanted = new Map<string, Found>();
  for (const f of found.values()) for (const k of [...f.keys, conceptKey(edits.get(f.idea.key)?.name ?? "")]) if (k) wanted.set(k, f);
  const mentioned = (text: string) => { const out = new Set<Found>(); for (const g of said(text)) { const f = wanted.get(g); if (f) out.add(f); } return out; };
  const together: Found[][] = [];
  for (const h of highlights) {
    if (!here.has(h.docId)) continue;
    const all = mentioned(wordsOfMark(h));
    for (const f of all) { f.highlights.add(h.id); inItem(f, h.docId); }
    if (all.size > 1) together.push([...all]);
  }
  for (const n of notes) {
    for (const f of mentioned(wordsOfNote(n))) f.notes.add(n.id);
    for (const l of n.links ?? []) if (l.kind === "idea") found.get(resolve(l.id, edits))?.notes.add(n.id);
  }

  const hidden: Graph["hidden"] = [];
  for (const [key, f] of found) {
    f.idea.name = edits.get(key)?.name || [...f.names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || f.idea.also[0]?.name || key;
    if (!edits.get(key)?.hidden) continue;
    hidden.push({ key, name: f.idea.name });
    found.delete(key);
    for (const id of f.items) byItem.get(id)?.delete(key);
  }
  for (const f of found.values()) Object.assign(f.idea, { items: [...f.items], highlights: [...f.highlights], notes: [...f.notes] });
  connect(found, byItem, together, ai, edits);
  return { ideas: new Map([...found].map(([k, f]) => [k, f.idea])), byItem: new Map([...byItem].map(([k, v]) => [k, [...v]])), hidden };
}

/** Neighbours: what the AI connected, and what keeps turning up together. */
function connect(found: Map<string, Found>, byItem: Map<string, Set<string>>, together: Found[][], ai: Input["ai"], edits: Input["edits"]) {
  // Ideas by number, so that counting the pairs of a large library stays quick.
  const names = [...found.keys()].sort(), place = new Map(names.map((k, i) => [k, i])), pairs = new Map<number, number>();
  const count = (keys: Iterable<string>) => {
    const list: number[] = [];
    for (const k of keys) { const i = place.get(k); if (i !== undefined) list.push(i); }
    list.sort((a, b) => a - b);
    for (let i = 0; i < list.length && i < 30; i++) for (let j = i + 1; j < list.length && j < 30; j++) { const p = list[i] * names.length + list[j]; pairs.set(p, (pairs.get(p) ?? 0) + 1); }
  };
  for (const keys of byItem.values()) count(keys);
  for (const all of together) count(all.map((f) => f.idea.key));
  const link = (a: string, b: string, weight: number, how: string) => {
    for (const [x, y] of [[a, b], [b, a]]) {
      const near = found.get(x)!.idea.near, old = near.get(y);
      near.set(y, { weight: (old?.weight ?? 0) + weight, how: old?.how || how });
    }
  };
  for (const [p, n] of pairs) if (n > 1) link(names[Math.floor(p / names.length)], names[p % names.length], n, "");
  for (const said of ai.values()) for (const l of said.links) {
    const a = resolve(conceptKey(l.from), edits), b = resolve(conceptKey(l.to), edits);
    if (a !== b && found.has(a) && found.has(b)) link(a, b, 3, l.how);
  }
}

/** How much there is to an idea, for putting the biggest first. */
const size = (c: Idea) => c.items.length * 3 + c.highlights.length + c.notes.length + (c.from.has("ai") ? 1 : 0);
export const themes = (g: Graph): Idea[] => [...g.ideas.values()].filter((c) => c.items.length || c.notes.length)
  .sort((a, b) => size(b) - size(a) || a.name.localeCompare(b.name));
export const neighbours = (g: Graph, c: Idea): Idea[] => [...c.near].sort((a, b) => b[1].weight - a[1].weight || a[0].localeCompare(b[0])).flatMap(([k]) => g.ideas.get(k) ?? []);

/** Other items that share ideas with this one, closest first. A rare idea in common counts for more than a common one. */
export function related(g: Graph, docId: string, n = 3): { docId: string; idea: Idea }[] {
  const score = new Map<string, { sum: number; best: Idea; top: number }>();
  for (const key of g.byItem.get(docId) ?? []) {
    const idea = g.ideas.get(key);
    if (!idea || idea.items.length < 2) continue;
    const weight = 1 / Math.log2(1 + idea.items.length);
    for (const other of idea.items) {
      if (other === docId) continue;
      const s = score.get(other);
      if (!s) score.set(other, { sum: weight, best: idea, top: weight });
      else { s.sum += weight; if (weight > s.top) { s.top = weight; s.best = idea; } }
    }
  }
  return [...score].sort((a, b) => b[1].sum - a[1].sum || a[0].localeCompare(b[0])).slice(0, n).map(([id, s]) => ({ docId: id, idea: s.best }));
}

/** The question "Ask about this" fills in. */
export const askAbout = (name: string) => `What have I read about ${name} across all my books?`;
