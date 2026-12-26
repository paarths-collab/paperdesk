// One search over everything: items by name, passages inside them, highlights, notes, flashcards and actions.
// Every word has to be there, in any order. What is found is told as it is found, the best first.
import { NO_FOLDER, countItems, flatten, folderOfDoc, pathLabel, subtree } from "../folders";
import { languageOf } from "../import/language";
import { canonColor } from "../palette";
import type { Card, Task } from "../types";
import { bestOf, countUpTo, has, inTurn, nameScore, nextHit, passages, placeIn, readQuery, searchable, tooShort, type Passage, type Searchable, type Term } from "./match";
import { onPage, sectionAt } from "./page";
import { cardText, inTurns, type Body, type Item, type Shelf } from "./shelf";
import { extract, lineAt, marked, opening, wordsAt, type Piece } from "./snippet";
import type { CardHit, FolderHit, Found, HighlightHit, InsideHit, ItemHit, NoteHit, Pile, PlaceHit, Question, Scope } from "./types";

/** The scope for items that are in no folder. */
export const UNFILED = "unfiled";
/** Passages shown of each item when the search is about more than one. */
export const PER_ITEM = 3;
/** When the first results are told at the latest, and how often after that (ms). A search that is quicker tells everything at once. */
const FIRST = 160, THEN = 300;
/** Folders are few and easily told apart: these many are enough. */
const FOLDERS = 3;
/** Texts that aren't at hand are read this many at a time. */
const AHEAD = 4;

/** What was found of one kind. It is only made ready to be shown when it is one of the best. */
class Stack<T> {
  private all: { id: string; score: number; when: number; make: () => T; made?: T }[] = [];
  /** `shown`: the ids that are on the screen, from top to bottom. */
  constructor(private shown: string[] = []) {}
  add(id: string, score: number, when: number, make: () => T): void { this.all.push({ id, score, when, make }); }
  /** What was shown before stays in its place, and better ones that were found later come after it. At the end all of
   *  the best are there, even if that makes the list a little longer. */
  best(limit: number, done: boolean): Pile<T> {
    this.all.sort((a, b) => b.score - a.score || b.when - a.when);
    const places = new Map(this.shown.map((id, i) => [id, i])), stay = this.all.filter((x) => places.has(x.id)).sort((a, b) => places.get(a.id)! - places.get(b.id)!);
    const fresh = this.all.filter((x) => !places.has(x.id)), missing = done ? this.all.slice(0, limit).filter((x) => !places.has(x.id)).length : 0;
    const hits = [...stay, ...fresh.slice(0, Math.max(0, limit - stay.length, missing))];
    this.shown = hits.map((x) => x.id);
    return { hits: hits.map((x) => (x.made ??= x.make())), total: this.all.length };
  }
}

const same = (a: string, b: string) => searchable(a).folded.trim() === searchable(b).folded.trim();
const about = (scope: Scope) => !!(scope.item || scope.folder || scope.genre || scope.tag || scope.author);

/** Whether an item is in the part of the library that is looked in. */
export function within(shelf: Shelf, scope: Scope): (item: Item | undefined) => boolean {
  const folders = scope.folder && scope.folder !== UNFILED ? subtree(shelf.tree, scope.folder) : null;
  return (item) => {
    if (!item) return false;
    const { doc } = item;
    return (!scope.item || doc.id === scope.item)
      && (!scope.folder || (folders ? folders.has(doc.folderId) : folderOfDoc(shelf.tree, doc) === NO_FOLDER))
      && (!scope.genre || same(doc.genre, scope.genre))
      && (!scope.tag || doc.tags.some((t) => same(t, scope.tag!)))
      && (!scope.author || same(doc.author, scope.author));
  };
}

/** The terms that are in a text, when the rest of them are in what is said about the item it belongs to. */
function partly(text: string, item: Item | undefined, terms: Term[]): Term[] | null {
  const here = terms.filter((t) => has(text, t));
  return here.length && terms.every((t) => here.includes(t) || (item && has(item.about, t))) ? here : null;
}
const scoreOf = (p: Passage) => p.rank * 100 + p.score;

/** A short text whole, a long one from where the words are. */
function brief(text: string, terms: Term[]): Piece[] {
  if (text.length <= 240 || !terms.length) return text.length <= 240 ? marked(text, terms) : opening(text, terms, 0, 230);
  const s = searchable(text), here = terms.filter((t) => has(s.folded, t));
  return here.length ? extract(s, bestOf(passages(s.folded, here), 1)[0], terms) : opening(text, terms, 0, 230);
}

/** A passage as it is shown: under the name of its section, with a link that finds it on the page. */
function show({ s, page }: Body, p: Passage, terms: Term[]): PlaceHit {
  const at = placeIn(s, p.start), section = sectionAt(page, at), link = wordsAt(s.text, at);
  const heading = !!section && s.text.startsWith(section.title, section.at) && at < section.at + section.title.length;
  let next = lineAt(s.text, at)[1];
  while (next < s.text.length && s.text[next] === "\n") next++;
  const after = heading ? opening(s.text, terms, next) : []; // words in a heading are shown with what comes after it, and marked in one of the two
  return {
    at: onPage(page, link.at), words: link.words, rank: p.rank,
    section: !section ? [] : after.length && !after.some((x) => x.mark) ? marked(section.title, terms) : [{ text: section.title, mark: false }],
    text: after.length ? after : extract(s, p, terms),
  };
}

export async function search(shelf: Shelf, { q, scope, limits, keep = {} }: Question, tell: (found: Found) => void, signal: AbortSignal): Promise<void> {
  const terms = readQuery(q), listing = !terms.length, short = tooShort(terms);
  const items = new Stack<ItemHit>(keep.items), inside = new Stack<InsideHit>(keep.inside), highlights = new Stack<HighlightHit>(keep.highlights);
  const notes = new Stack<NoteHit>(keep.notes), cards = new Stack<CardHit>(keep.cards);
  const colors: Record<string, number> = {}, texts: Item[] = [], later: Item[] = [], named = !listing && !scope.meaning, reading = named && !short;
  let total = 0, read = 0, out = 0, looked = 0, told = performance.now() + FIRST - THEN;
  const turn = inTurns();

  /** Tells what there is when it is time to, and lets others have a turn. True when nobody wants to know any more. */
  const pause = async (): Promise<boolean> => {
    const now = performance.now();
    if (now - told >= THEN) { told = now; report(false); }
    await turn();
    return signal.aborted;
  };
  const report = (done: boolean) => tell({
    folders: named && !about(scope) ? foldersNamed(shelf, terms) : [], items: items.best(limits.items, done), inside: inside.best(limits.inside, done),
    highlights: highlights.best(limits.highlights, done), notes: notes.best(limits.notes, done), cards: cards.best(limits.cards, done),
    colors: { ...colors }, within: scope.item ? shelf.title(scope.item) : scope.folder === UNFILED ? "Not in a folder" : scope.folder ? pathLabel(shelf.tree, scope.folder) : "",
    looked, of: reading ? total - out : 0, done,
  });

  const lookInside = (item: Item, b: Body): void => {
    looked++;
    const here = partly(b.s.folded, item, terms);
    if (!here) return;
    const { sections, starts } = b.page, list = passages(b.s.folded, here);
    for (const p of starts.length ? list : []) { // words in a heading say what a whole section is about
      const at = placeIn(b.s, p.start), k = countUpTo(starts, at) - 1;
      if (k >= 0 && at < starts[k] + sections[k].title.length) p.score += 4;
    }
    const best = scope.item ? inTurn(list).slice(0, Math.max(1, limits.inside)) : bestOf(list, PER_ITEM);
    const make = (): InsideHit => ({ id: item.doc.id, doc: shelf.doc(item), title: marked(item.doc.title, terms), places: best.map((p) => show(b, p, here)), total: list.length });
    // A text that isn't kept is let go of again, so what is shown of it is made now.
    const made = item.kept ? null : make();
    inside.add(item.doc.id, Math.max(...best.map(scoreOf)) + Math.min(6, 1.5 * Math.log2(list.length)) + (terms.every((t) => has(item.title, t)) ? 5 : 0), item.doc.addedAt, made ? () => made : make);
  };

  await shelf.open();
  if (signal.aborted) return;
  const fits = within(shelf, scope);
  total = shelf.order.length;
  // The names of everything come first: they are shown above what is inside, so that doesn't have to move down for them.
  for await (const batch of shelf.read()) {
    for (const item of batch) {
      read++;
      if (!fits(item)) { out++; continue; }
      const score = scope.meaning || scope.item ? null : listing ? 0 : nameScore(item, terms);
      if (score !== null) items.add(item.doc.id, score, listing ? item.doc.addedAt : Math.max(item.doc.addedAt, item.doc.openedAt), () => itemHit(shelf, item, terms));
      if (reading) texts.push(item);
      if (await pause()) return;
    }
    if (signal.aborted) return;
  }
  out += total - read; // the ones in Trash

  for (const item of texts) {
    const body = shelf.ready(item);
    if (body) lookInside(item, body); else later.push(item);
    if (await pause()) return;
  }
  if (!short) {
    for (const { row: h, s } of shelf.highlights) {
      const item = shelf.items.get(h.docId);
      if (!item || (about(scope) && !fits(item) && !tagged(h.tags, scope))) continue;
      const here = listing ? [] : partly(s.folded, item, terms), { color } = h;
      if (!here) continue;
      colors[color] = (colors[color] || 0) + 1;
      if (scope.meaning && canonColor(scope.meaning) !== color) continue;
      highlights.add(h.id, here.length ? rank(s, here, terms) : 0, scope.item && listing ? -h.start : h.created,
        () => ({ id: h.id, docId: h.docId, title: item.doc.title, lang: item.doc.lang, color, text: brief(h.text, terms), note: brief(h.note, terms), label: label(h.tags, `${h.text}\n${h.note}`, terms) }));
      if (await pause()) return;
    }
    for (const { row: n, s } of scope.meaning ? [] : shelf.notes) {
      const item = n.docId ? shelf.items.get(n.docId) : undefined;
      if (about(scope) && !fits(item) && !tagged(n.tags, scope)) continue;
      const here = listing ? [] : partly(s.folded, item, terms);
      if (!here) continue;
      const title = searchable(n.title).folded, named = !listing && terms.every((t) => has(title, t));
      notes.add(n.id, (here.length ? rank(s, here, terms) : 0) + (named ? 300 : 0), n.updatedAt, () => {
        const text = n.title && n.text.startsWith(n.title) ? n.text.slice(n.title.length).trim() : n.text; // the first line of a note is its title
        return { id: n.id, title: marked(n.title, terms), text: brief(text, terms), label: label(n.tags, `${n.title}\n${n.text}`, terms), about: item?.doc.title ?? "", aboutLang: item?.doc.lang, lang: languageOf("", `${n.title} ${text}`) || undefined, updatedAt: n.updatedAt };
      });
      if (await pause()) return;
    }
    const madeOf = (docId: string) => (docId ? shelf.items.get(docId) : undefined);
    const wanted = (docId: string) => !scope.meaning && (!docId || shelf.items.has(docId)) && (!about(scope) || fits(madeOf(docId)));
    for (const { row: c, s } of shelf.cards) {
      const here = wanted(c.docId) && (listing ? [] : partly(s.folded, madeOf(c.docId), terms));
      if (here) cards.add(c.id, here.length ? rank(s, here, terms) : 0, c.created, () => cardHit(c, shelf.title(c.docId), madeOf(c.docId)?.doc.lang, terms));
      if (await pause()) return;
    }
    for (const { row: t, s } of shelf.tasks) {
      const here = wanted(t.docId) && (listing ? [] : partly(s.folded, madeOf(t.docId), terms));
      if (here) cards.add(t.id, here.length ? rank(s, here, terms) : 0, t.created, () => taskHit(t, shelf.title(t.docId), madeOf(t.docId)?.doc.lang, terms));
      if (await pause()) return;
    }
  }

  // The texts that weren't at hand: whole books, and what there was no room for. That takes a while, so what is known is told first.
  if (later.length) { told = performance.now(); report(false); }
  const fetch = (item: Item) => { const b = shelf.bodyOf(item); b.catch(() => {}); return b; }; // it is heard of when its turn comes
  const coming = later.slice(0, AHEAD).map(fetch);
  for (let i = 0; i < later.length; i++) {
    const b = await coming[i];
    if (signal.aborted) return;
    delete coming[i];
    if (i + AHEAD < later.length) coming.push(fetch(later[i + AHEAD]));
    lookInside(later[i], b);
    if (await pause()) return;
  }
  if (!signal.aborted) report(true);
}

const rank = (s: Searchable, here: Term[], terms: Term[]) => {
  const best = bestOf(passages(s.folded, here), 1)[0];
  return here.length === terms.length ? scoreOf(best) : 100 + best.score;
};
const tagged = (tags: string[], scope: Scope) => !!scope.tag && !scope.item && !scope.folder && !scope.genre && !scope.author && tags.some((t) => same(t, scope.tag!));

function foldersNamed(shelf: Shelf, terms: Term[]): FolderHit[] {
  const found = flatten(shelf.tree).filter(({ folder }) => { const name = searchable(folder.name).folded; return terms.every((t) => has(name, t)); }).slice(0, FOLDERS);
  if (!found.length) return [];
  const n = countItems(shelf.tree, [...shelf.items.values()].map((item) => item.doc));
  return found.map(({ folder: f }) => ({ id: f.id, name: marked(f.name, terms), path: pathLabel(shelf.tree, f.id), n: n.get(f.id) || 0 }));
}
/** The genre, tag or site that was meant by a word that isn't in the text itself. */
function label(labels: string[], text: string, terms: Term[]): Piece[] {
  const own = searchable(text).folded, left = terms.filter((t) => !has(own, t));
  const found = labels.find((l) => l && left.some((t) => has(searchable(l).folded, t)));
  return found ? marked(found, terms) : [];
}
function itemHit(shelf: Shelf, item: Item, terms: Term[]): ItemHit {
  const doc = shelf.doc(item);
  return { id: doc.id, doc, title: marked(doc.title, terms), author: marked(doc.author || doc.siteName, terms), label: label([doc.genre, ...doc.tags, doc.siteName], `${doc.title}\n${doc.author || doc.siteName}`, terms) };
}
function cardHit(c: Card, title: string, lang: string | undefined, terms: Term[]): CardHit {
  const [front, ...back] = cardText({ ...c, context: "" }).split("\n");
  return { id: c.id, type: "card", front: brief(front, terms), back: brief(back.join("\n"), terms), docId: c.docId, highlightId: c.highlightId, about: title, aboutLang: lang, lang, done: false };
}
// An action is in the person's own words, whatever language the book was in.
const taskHit = (t: Task, title: string, aboutLang: string | undefined, terms: Term[]): CardHit =>
  ({ id: t.id, type: "task", front: brief(t.text, terms), back: [], docId: t.docId, highlightId: t.highlightId, about: title, aboutLang, lang: languageOf("", t.text) || undefined, done: t.done });
