// The library as the search sees it: every item with its text ready to be looked through, and what was made from it.
// It is read once and then kept up to date, so a search only has to look, not to load.
import type { Table } from "dexie";
import { db } from "../db";
import { buildTree, type FolderTree } from "../folders";
import { normalizeCard, normalizeTask } from "../studyRows";
import type { Card, Doc, Position, Task } from "../types";
import { searchable, type Searchable } from "./match";
import { readPage, type Page } from "./page";
import { folderRow, highlightRow, itemRow, noteRow, type HighlightRow, type NoteRow } from "./rows";

/** The text of an item: ready to be looked through, or just as it was saved. */
export interface Body { s: Searchable; page: Page }
interface Saved { html: string; text: string }
export interface Item {
  /** Without its html and text. */
  doc: Doc;
  /** Folded: the title, the author, its labels (genre, tags, site), and all of it with the summary. */
  title: string; author: string; labels: string; about: string;
  /** Its text, when it is at hand (see `ready`). */
  kept: Body | Saved | null;
}
export interface Row<T> { row: T; s: Searchable }

/** Characters kept at hand: about six very long books, or more where there is plenty of memory. A library with more
 *  than this is read again as it is searched. */
const ROOM = ((navigator as { deviceMemory?: number }).deviceMemory ?? 0) >= 8 ? 60_000_000 : 24_000_000;
const BATCH = 40;
/** Tables are looked at again after this long, even if nothing says that they changed. */
const STALE = 60_000;

/** Lets everything that is waiting go first: a newer search, a key press. */
const breathe = () => new Promise<void>((done) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); done(); };
  c.port2.postMessage(0);
});
/** How long to go on before others get a turn (ms). A page that searches by itself, without a worker, takes smaller steps. */
const SLICE = typeof document === "undefined" ? 25 : 10;
/** For work that takes long: call this after each piece of it. */
export function inTurns(): () => Promise<void> {
  let since = performance.now();
  return async () => { if (performance.now() - since >= SLICE) { await breathe(); since = performance.now(); } };
}

const folded = (s: string) => searchable(s).folded;
const isReady = (x: Body | Saved): x is Body => "page" in x;
const makeReady = ({ html, text }: Saved): Body => ({ s: searchable(text), page: readPage(html, text) });
const size = (x: Body | Saved) => (isReady(x) ? x.s.text.length + x.s.folded.length : x.html.length + x.text.length);
/** The searchable words of what the person made. */
export const cardText = (c: Card) => [c.kind === "cloze" ? c.front.replace(/\{\{|\}\}/g, "") : c.front, c.kind === "cloze" ? "" : c.back, c.context].filter(Boolean).join("\n");

export class Shelf {
  /** Every id, newest first. An item is in `items` once it has been read (and never when it is in Trash). */
  order: string[] = [];
  items = new Map<string, Item>();
  tree: FolderTree = buildTree([]);
  highlights: Row<HighlightRow>[] = [];
  notes: Row<NoteRow>[] = [];
  cards: Row<Card>[] = [];
  tasks: Row<Task>[] = [];
  private stamps = new Map<string, number>();
  private places = new Map<string, Position>();
  private prints: Record<string, string> = {};
  private rev: unknown;
  private checked = 0;
  private room = ROOM;
  private coming = new Map<string, Promise<Body>>();
  /** Under way: finding out what is in the library, and then reading what changed (null when it's all here). */
  private listing: Promise<void> | null = null;
  private filling = false;
  /** Comes true when more items have been read, or all of them. */
  private more!: Promise<void>;
  private ring!: () => void;

  constructor() { this.turn(); }
  private turn(): void {
    const { ring } = this;
    this.more = new Promise((next) => { this.ring = next; });
    ring?.();
  }

  /** Brings the shelf up to date, or joins in when that is going on. Done when the list and everything small is here. */
  open(): Promise<void> {
    if (this.listing) return this.listing;
    const list = this.list();
    this.filling = true;
    this.listing = list.then(() => {});
    list.then(({ ids, rev }) => this.fill(ids).then(() => { this.rev = rev; }))
      .catch((e) => { if (e?.name !== "DatabaseClosedError") console.error("Paperdesk: couldn’t read the library for the search", e); })
      .finally(() => { this.listing = null; this.filling = false; this.turn(); });
    return this.listing;
  }
  /** All items, newest first, in batches as they are read. */
  async *read(): AsyncGenerator<Item[]> {
    await this.open();
    const { order } = this;
    for (let at = 0; at < order.length;) {
      const here: Item[] = [], { filling, more } = this; // `more` is taken first: what is read from here on makes it come true
      for (; at < order.length && (!filling || this.stamps.has(order[at])); at++) { const item = this.items.get(order[at]); if (item) here.push(item); }
      if (here.length) yield here;
      if (at < order.length) await more;
    }
  }
  /** Reading progress is kept apart from the item, because it changes all the time. */
  doc({ doc }: Item): Doc {
    const p = this.places.get(doc.id);
    return p ? { ...doc, progress: p.progress ?? doc.progress, openedAt: Math.max(doc.openedAt, p.openedAt ?? 0) } : doc;
  }
  title = (id: string) => this.items.get(id)?.doc.title ?? "";

  /** The text of an item if it is at hand. Making it ready takes a moment, so that waits until somebody wants to look
   *  through it: a list of names is there much sooner. */
  ready(item: Item): Body | null {
    const { kept } = item;
    if (!kept || isReady(kept)) return kept;
    const body = makeReady(kept);
    this.keep(item, body);
    return body;
  }
  /** The text of an item. Read now if it isn't at hand, and kept if there is room. */
  bodyOf(item: Item): Promise<Body> {
    const body = this.ready(item), { id } = item.doc, coming = this.coming.get(id);
    if (body) return Promise.resolve(body);
    if (coming) return coming;
    const reading = (async () => {
      const row = item.doc.apart ? await db().contents.get(id) : await db().docs.get(id), body = makeReady({ html: row?.html || "", text: row?.text || "" });
      this.keep(item, body);
      return body;
    })().finally(() => this.coming.delete(id));
    this.coming.set(id, reading);
    return reading;
  }
  /** Reads a text and makes it ready before anybody asks for it, unless there would be no room to keep it. */
  async ahead(item: Item): Promise<void> {
    if (!this.ready(item) && item.doc.apart && item.doc.words * 12 < this.room) await this.bodyOf(item);
  }
  /** Keeps a text at hand, in place of what was there, as long as there is room. */
  private keep(item: Item, text: Item["kept"]): void {
    if (this.items.get(item.doc.id) !== item) return;
    if (item.kept) this.room += size(item.kept);
    item.kept = text && size(text) <= this.room ? text : null;
    if (item.kept) this.room -= size(item.kept);
  }
  private drop(id: string): void {
    const item = this.items.get(id);
    if (item) this.keep(item, null);
    this.items.delete(id);
    this.stamps.delete(id);
  }

  /** Reads what is in the library and forgets items that changed. Gives the ids that have to be read (again). */
  private async list(): Promise<{ ids: string[]; rev: unknown }> {
    const d = db(), stale = Date.now() - this.checked > STALE;
    const { rev, places, folders, docs, made } = await d.transaction("r", [d.meta, d.docs, d.positions, d.folders, d.highlights, d.notes, d.cards, d.tasks], async () => {
      const rev = (await d.meta.get("docsRev"))?.value ?? 0;
      const changed = stale || rev !== this.rev, byDate = d.docs.orderBy("updatedAt");
      return {
        rev, places: await d.positions.toArray(), folders: await d.folders.toArray(),
        docs: changed ? { order: (await d.docs.orderBy("addedAt").primaryKeys()).reverse(), stamps: await byDate.keys() as number[], ids: await byDate.primaryKeys() } : null,
        made: {
          highlights: await this.changed("highlights", d.highlights, stale), notes: await this.changed("notes", d.notes, stale),
          cards: await this.changed("cards", d.cards, stale), tasks: await this.changed("tasks", d.tasks, stale),
        },
      };
    });
    this.places = new Map(places.map((p) => [p.docId, p]));
    this.tree = buildTree(folders.map(folderRow));
    if (made.highlights) this.highlights = rows(made.highlights.filter((h) => !h.lookup), highlightRow, (h) => [h.text, h.note, ...h.tags].join("\n"));
    if (made.notes) this.notes = rows(made.notes, noteRow, (n) => [n.text.startsWith(n.title) ? "" : n.title, n.text, ...n.tags].filter(Boolean).join("\n"));
    if (made.cards) this.cards = rows(made.cards, normalizeCard, cardText);
    if (made.tasks) this.tasks = rows(made.tasks, normalizeTask, (t) => t.text);
    if (stale) this.checked = Date.now();
    if (!docs) return { ids: [], rev };
    const stamps = new Map(docs.ids.map((id, i) => [id, docs.stamps[i]]));
    for (const id of [...this.stamps.keys()]) if (stamps.get(id) !== this.stamps.get(id)) this.drop(id);
    this.order = docs.order;
    return { ids: docs.order.filter((id) => !this.stamps.has(id)), rev };
  }
  /** The rows of a table when it changed since the last time, else null. */
  private async changed<T>(name: string, table: Table<T, string>, stale: boolean): Promise<T[] | null> {
    const newest = (await table.orderBy("updatedAt").reverse().limit(1).keys())[0], print = `${await table.count()} ${newest}`;
    if (!stale && print === this.prints[name]) return null;
    const all = await table.toArray();
    this.prints[name] = print;
    return all;
  }
  /** Reads the items themselves, newest first. The texts of long ones are saved apart and read by bodyOf. */
  private async fill(ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += BATCH) {
      const some = ids.slice(i, i + BATCH), found = await db().docs.bulkGet(some);
      some.forEach((id, k) => {
        const row = found[k];
        this.stamps.set(id, row?.updatedAt ?? 0);
        if (!row || row.deleted) return;
        const doc = itemRow(row);
        const labels = [doc.genre, ...doc.tags, doc.siteName].join("\n");
        const item: Item = { doc, title: folded(doc.title), author: folded(doc.author), labels: folded(labels), about: folded([doc.title, doc.author, labels, doc.summary].join("\n")), kept: null };
        this.items.set(id, item);
        if (!doc.apart) this.keep(item, { html: row.html || "", text: row.text || "" });
      });
      this.turn();
      await breathe();
    }
  }
}

function rows<R, T extends { deleted: boolean }>(all: R[], normalize: (x: R) => T, words: (row: T) => string): Row<T>[] {
  return all.map(normalize).filter((r) => !r.deleted).map((row) => ({ row, s: searchable(words(row)) }));
}
