// What every way of taking things along works from: one list of what is to go, item by item, with the meaning of
// each colour already put into words, and the few things all formats need (file names, cells, escaping).
import { db } from "../db";
import { passageWords } from "../highlightWords";
import { labelOf, meaningOf, type Meanings } from "../meanings";
import { docToMarkdown, withNames } from "../notesMarkdown";
import { sharedUrl } from "../shareable";
import type { Card, Doc, Highlight, Note, Session, Task } from "../types";

export type Kind = "highlights" | "notes" | "cards" | "actions";
export const KINDS: readonly Kind[] = ["highlights", "notes", "cards", "actions"];
/** Everything, one item, or some highlights. */
export interface Scope { docId?: string; highlightIds?: string[] }

export interface Source {
  id: string; title: string; author: string; site: string; url: string;
  published: string; added: number; lang: string; tags: string[]; kind: Doc["kind"]; previewOnly: boolean;
}
export interface Mark {
  id: string; text: string; note: string; label: string; does: string; color: string;
  tags: string[]; section: string; start: number; created: number; changed: number;
}
/** A note of the Notes tab, as Markdown. */
export interface Written { id: string; title: string; md: string; tags: string[]; created: number; changed: number }
export interface Group {
  /** null: what doesn't belong to an item. */
  source: Source | null;
  marks: Mark[]; notes: Written[]; cards: Card[]; actions: Task[];
}
export interface Bundle { groups: Group[]; sessions: Session[]; at: number }

/** The address of an item, or of a highlight in it, so that another app can lead back here ("" = none). */
export type Link = (docId: string, highlightId?: string) => string;

export const titleOf = (s: Source | null): string => s?.title.trim() || (s ? "Untitled" : "Without an item");

const sourceOf = (d: Doc): Source => ({
  id: d.id, title: d.title, author: d.author, site: d.siteName, url: sharedUrl(d), published: d.published,
  added: d.addedAt, lang: d.lang ?? "", tags: d.tags, kind: d.kind, previewOnly: d.previewOnly,
});

/** What is in the scope and of the kinds asked for. What is in the Trash stays out, with all that belongs to it. */
export async function gather(scope: Scope, kinds: readonly Kind[], meanings: Meanings): Promise<Bundle> {
  const d = db(), want = new Set(kinds), only = scope.highlightIds && new Set(scope.highlightIds);
  const mine = <T extends { docId: string; deleted: boolean }>(rows: T[]) => rows.filter((r) => !r.deleted && (scope.docId === undefined || r.docId === scope.docId));
  const table = async <T extends { docId: string; deleted: boolean }>(name: "highlights" | "notes" | "cards" | "tasks", use: boolean): Promise<T[]> =>
    use ? mine(await (scope.docId === undefined ? d[name].toArray() : d[name].where("docId").equals(scope.docId).toArray()) as unknown as T[]) : [];

  const highlights = (await table<Highlight>("highlights", want.has("highlights"))).filter((h) => !h.lookup && (!only || only.has(h.id))); // a saved word isn’t a highlight
  const notes = await table<Note>("notes", want.has("notes") && !only);
  let cards = await table<Card>("cards", want.has("cards"));
  let actions = await table<Task>("tasks", want.has("actions"));
  if (only) {
    cards = cards.filter((c) => only.has(c.highlightId));
    actions = actions.filter((t) => only.has(t.highlightId));
  }
  const sessions = scope.docId === undefined && !only ? (await d.sessions.toArray()).filter((s) => !s.deleted) : [];

  const ids = [...new Set([...highlights, ...notes, ...cards, ...actions, ...sessions].map((r) => r.docId).concat(scope.docId ?? []))].filter(Boolean);
  const docs = new Map((await d.docs.bulkGet(ids)).flatMap((x) => (x ? [[x.id, x] as const] : [])));
  const gone = (docId: string) => !!docs.get(docId)?.deleted;

  const groups = new Map<string, Group>();
  const group = (docId: string): Group => {
    const doc = docs.get(docId), key = doc ? docId : "";
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { source: doc ? sourceOf(doc) : null, marks: [], notes: [], cards: [], actions: [] }));
    return g;
  };
  if (scope.docId && !gone(scope.docId)) group(scope.docId);
  for (const h of highlights) {
    if (gone(h.docId)) continue;
    group(h.docId).marks.push({
      id: h.id, text: passageWords(h), note: h.note.trim(), label: labelOf(h.color, meanings), does: meaningOf(h.color, meanings) ?? "",
      color: h.color, tags: h.tags ?? [], section: h.section ?? "", start: h.start, created: h.created, changed: h.updatedAt,
    });
  }
  if (notes.length) {
    const all = await d.notes.toArray();
    const names = new Map([...(await d.docs.toCollection().toArray()).map((x) => [`item:${x.id}`, x.title] as const), ...all.map((x) => [`note:${x.id}`, x.title] as const)]);
    for (const n of notes) {
      const md = docToMarkdown(withNames(n.doc, names), { shiftHeadings: 2 }).trim();
      if (md && !gone(n.docId)) group(n.docId).notes.push({ id: n.id, title: n.title.trim() || "Untitled note", md, tags: n.tags, created: n.created, changed: n.updatedAt });
    }
  }
  for (const c of cards) if (!gone(c.docId)) group(c.docId).cards.push(c);
  for (const t of actions) if (!gone(t.docId)) group(t.docId).actions.push(t);
  for (const g of groups.values()) {
    g.marks.sort((a, b) => a.start - b.start || a.created - b.created);
    g.cards.sort((a, b) => a.created - b.created);
    g.actions.sort((a, b) => a.created - b.created);
  }
  const newest = (g: Group) => Math.max(0, ...g.marks.map((m) => m.created), ...g.notes.map((n) => n.changed), ...g.cards.map((c) => c.created), ...g.actions.map((t) => t.created));
  return { groups: [...groups.values()].sort((a, b) => Number(!a.source) - Number(!b.source) || newest(b) - newest(a)), sessions, at: Date.now() };
}

export const countOf = (b: Bundle) => b.groups.reduce((n, g) => ({ highlights: n.highlights + g.marks.length, notes: n.notes + g.notes.length, cards: n.cards + g.cards.length, actions: n.actions + g.actions.length }), { highlights: 0, notes: 0, cards: 0, actions: 0 });

// ── File names ──
const encoder = new TextEncoder();
/** A name that every system takes: no forbidden signs, none of Windows' own names, at most `max` bytes, and not
 *  one already in `used` (which ignores upper and lower case, as Windows and macOS do). */
export function safeName(title: string, used: Set<string> = new Set(), max = 160): string {
  const tidy = (s: string) => s.replace(/[. ]+$/, "").replace(/^[.\s]+/, "").replace(/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i, "_$&");
  const clean = String(title).normalize("NFC").replace(/[\s\u0000-\u001F\u007F-\u009F]+/g, " ").replace(/[/\\]/g, "-").replace(/[?<>:*|"[\]#^%]/g, "").replace(/ {2,}/g, " ");
  let cut = "", n = 0;
  for (const ch of tidy(clean)) { const size = encoder.encode(ch).length; if (n + size > max) break; cut += ch; n += size; }
  const base = tidy(cut) || "Untitled";
  let name = base, i = 1;
  while (used.has(name.toLowerCase())) name = `${base} ${++i}`;
  used.add(name.toLowerCase());
  return name;
}

// ── Cells and text ──
/** A cell of a table. With `formulas`, words a spreadsheet would run as a formula are kept as words. */
export function cell(value: unknown, formulas = true): string {
  let s = value == null ? "" : String(value);
  if (formulas && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csv = (rows: unknown[][], formulas = true): string => rows.map((r) => r.map((v) => cell(v, formulas)).join(",")).join("\r\n") + "\r\n";
/** The mark that tells Excel a file is UTF-8. */
export const BOM = "\ufeff";

export const escapeHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A tag without spaces that other apps accept. A number alone isn't a tag in Obsidian. */
export const tagWord = (t: string): string => {
  const s = t.trim().replace(/[\s,#]+/g, "-").replace(/[^\p{L}\p{M}\p{N}\p{Extended_Pictographic}_\-/]/gu, "");
  return /^\d+$/.test(s) ? `y${s}` : s;
};

const pad = (n: number) => String(n).padStart(2, "0");
export const dateOf = (at: number): string => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const utcTime = (at: number): string => new Date(at).toISOString().slice(0, 19).replace("T", " ");

/** A file to save: its name (which may sit in folders), what is in it, and its type. */
export interface Out { name: string; data: string | Blob; type: string }
