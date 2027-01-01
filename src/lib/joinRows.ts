// Two devices changed the same row before they could sync. Each device remembers what the server had, as a
// short hash per field, so it can tell which side changed what: a field changed on one side is taken from
// there, what both sides wrote or collected is kept together, and whatever does lose is handed back to be
// kept in Recovery.
import { BASE_COLLECTIONS, type Collection } from "./syncProtocol";
import type { SyncTable } from "./db";
import { HISTORY_MAX, LOG_MAX } from "./studyRows";
import { num, obj } from "./values";
import { MADE } from "./bring/ids";
import { joinBrought, isBrought } from "./bring/match";
import type { Position } from "./types";

/** Tables of small study rows, where the later change counts when both sides changed the same thing. */
export const quiet = (table: Collection): boolean => table === "positions" || !(BASE_COLLECTIONS as readonly Collection[]).includes(table);

type Row = Record<string, unknown>;
/** A short hash for each field of the row as the server has it. */
export type Hashes = Record<string, string>;

/** JSON with the keys of objects in a fixed order, so that the same value always reads the same. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_key, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Row)[k]])) : x)) ?? "";
/** Not for secrets: just enough to tell two values apart. It has to work inside a database transaction. */
function hash(value: unknown): string {
  const s = stable(value);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length.toString(36)}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** Kept rows that are one value for two devices to add to: they are joined entry by entry. The settings that go with
 *  the library (one colour's name, the daily goal…), what was learned about offering help, and the days' passages. */
const BY_ENTRY = new Set(["settings", "learn", "daily"]);
const DATA = "data.";
const entries = (table: Collection, row: Row) => table === "kept" && BY_ENTRY.has(row.kind as string) && !!row.data && typeof row.data === "object" && !Array.isArray(row.data);
function flat(table: Collection, row: Row): Row {
  if (!entries(table, row)) return row;
  const { data, ...rest } = row;
  return { ...rest, ...Object.fromEntries(Object.entries(obj(data)).map(([k, v]) => [DATA + k, v])) };
}
function unflat(row: Row): Row {
  const out: Row = {}, data: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith(DATA)) { if (v !== undefined) data[k.slice(DATA.length)] = v; }
    else out[k] = v;
  }
  return Object.keys(data).length ? { ...out, data } : out;
}

/** Says nothing about what the person wrote or chose: which side changed it can't be a clash. */
const NOT_CONTENT = new Set(["updatedAt", "apart", "progress", "openedAt"]);
export function hashes(table: Collection, row: object): Hashes {
  return Object.fromEntries(Object.entries(flat(table, row as Row)).filter(([k, v]) => v !== undefined && !NOT_CONTENT.has(k)).map(([k, v]) => [k, hash(v)]));
}
/** Whether two rows hold exactly the same. */
export const identical = (a: object, b: object): boolean => stable(a) === stable(b);
/** Whether two rows say the same, leaving aside when they were written and how far the reading is. */
export const sameRow = (table: Collection, a: object, b: object): boolean => stable(hashes(table, a)) === stable(hashes(table, b));

/**
 * `row`, with what an incoming row doesn't mention at all taken from the one here. A version from before a
 * field existed leaves it out, which says nothing about it. `raw` is the incoming row before it was tidied.
 */
export function keepUnsaid<T extends object>(table: SyncTable, row: T, mine: object, raw: object): T {
  const out = { ...row } as Row, here = mine as Row, said = raw as Row;
  for (const k of Object.keys(here)) if (!(k in said) && k !== "apart" && here[k] !== undefined) out[k] = here[k];
  // Marks of what the person set themselves are only ever added, and an older version drops the newer ones.
  if (table === "docs") out.userSet = { ...obj(here.userSet), ...obj(out.userSet) };
  return out as T;
}

// Fields that only make sense together.
const together = (table: Collection, a: Row, b: Row): string[][] => {
  if (table === "docs") return [["html", "text", "words"]];
  // Which item it is on belongs to the place: offsets of one page mean nothing on another.
  if (table === "highlights") return [["docId", "start", "end", "text", "prefix", "suffix", "section"]];
  // Removing a note and writing in it clash: the words must not go into Trash unseen.
  if (table === "notes") return [["doc", "text", "title", "quotes", "deleted"]];
  if (table === "cards") {
    const schedule = ["last", "step", "due"]; // one answer works out all three
    return a.kind === "cloze" || b.kind === "cloze" ? [schedule, ["kind", "front", "back"]] : [schedule];
  }
  return [];
};
/** Fields that are worked out, not written or chosen: nothing is lost with them that is worth showing. */
const WORKED_OUT = new Set(["created", "step", "due", "last", "reviews", "right", "lapses", "history", "log", "doneAt", "data.setupAt", "userSet"]);

const union = <T>(a: unknown, b: unknown, key: (x: T) => unknown = (x) => x): T[] =>
  [...new Map([...((a as T[]) ?? []), ...((b as T[]) ?? [])].map((x) => [key(x), x])).values()];
/** Two remarks on one passage, one under the other; a remark that already holds the other one stands alone. */
const stack = (a: string, b: string) => (a.includes(b) ? a : b.includes(a) ? b : `${a}\n${b}`);

/** An entry of a kept row that both sides changed. `older` and `newer` are its two values, by the time of their rows. */
type Join = (older: any, newer: any) => unknown;
const ENTRY_JOINS: Record<string, Join> = {
  // Whoever switched learning off, or asked to forget, is taken at their word.
  "learn:data.on": (a, b) => a !== false && b !== false,
  "learn:data.since": (a, b) => Math.max(num(a), num(b)),
  "learn:data.no": (a, b) => { const out: Row = { ...obj(a) }; for (const [k, v] of Object.entries(obj(b))) out[k] = Math.max(num(out[k]), num(v)); return out; },
  "learn:data.offered": (a, b) => (num(a?.at) > num(b?.at) ? a : b),
  "daily:data.ids": (a, b) => union(a, b),
  // Each day keeps one side's passages, and everything that was shown on either.
  "daily:data.days": (a, b) => {
    const out: Row = { ...obj(a) };
    for (const [day, v] of Object.entries(obj(b))) out[day] = out[day] ? { ...obj(v), seen: union(obj(out[day]).seen, obj(v).seen) } : v;
    return out;
  },
};

/**
 * The list of tags both sides started from, found again by its hash: tags are added at the end and renamed in place, so
 * it is nearly always some of one side's tags, in their order. Undefined when neither side holds all of it any more.
 */
function tagsBefore(was: string, mine: string[], theirs: string[]): string[] | undefined {
  for (const side of [theirs, mine]) {
    if (side.length > 12) continue; // 4,096 tries at most
    for (let pick = (1 << side.length) - 1; pick >= 0; pick--) {
      const some = side.filter((_, i) => pick & (1 << i));
      if (hash(some) === was) return some;
    }
  }
  return undefined;
}
/** Both sides' tags. One that either side took away since they last agreed stays away, when that can be told. */
function joinTags(mine: string[], theirs: string[], was?: string): string[] {
  const all = union<string>(theirs, mine), before = was === undefined ? undefined : tagsBefore(was, mine, theirs);
  return before ? all.filter((t) => !before.includes(t) || (mine.includes(t) && theirs.includes(t))) : all;
}

/** Lists and words that both sides add to. Undefined for a field where one side has to win. */
function both(table: Collection, field: string, mine: unknown, theirs: unknown, known: boolean, was?: string): { value: unknown } | undefined {
  // What was brought in on two devices: neither side's marks are forgotten.
  if (table === "kept" && field === "data" && isBrought(mine) && isBrought(theirs)) return { value: joinBrought(theirs, mine) };
  if (field === "userSet") return { value: { ...obj(theirs), ...obj(mine) } };
  if (field === "history") return { value: union<{ at: number }>(mine, theirs, (h) => h.at).sort((a, b) => a.at - b.at).slice(-HISTORY_MAX) };
  if (field === "log") return { value: union<number>(mine, theirs).sort((a, b) => a - b).slice(-LOG_MAX) };
  if (field === "data" && Array.isArray(mine) && Array.isArray(theirs)) return { value: union(theirs, mine) };
  // Without knowing who changed what, only a highlight's tags are safe to put together.
  if (field === "tags" && (known || table === "highlights")) return { value: joinTags((mine as string[]) ?? [], (theirs as string[]) ?? [], was) };
  if (field === "note" && known && (table === "highlights" || table === "bookmarks")) return { value: stack(String(theirs ?? ""), String(mine ?? "")) };
  return undefined;
}

/**
 * This device's row (`mine`) and the server's (`theirs`) as one. `base` is what the server had when the two
 * last agreed, when known; `raw` is the server's row before it was tidied. `lost` names the side of which
 * something a person wrote or chose isn't in the result, and `dropped` the fields.
 */
export function joinRows<T extends { updatedAt: number }>(table: Collection, mine: T, theirs: T, { base, raw }: { base?: Hashes; raw?: object } = {}): { row: T; lost?: "mine" | "theirs"; dropped: string[] } {
  if (table === "positions") return { row: joinPlaces(mine, theirs), dropped: [] };
  const a = flat(table, mine as unknown as Row), b = flat(table, theirs as unknown as Row);
  const said = raw ? flat(table, raw as Row) : b;
  const later = quiet(table) && mine.updatedAt > theirs.updatedAt ? "mine" : "theirs";
  const out: Row = { ...b, updatedAt: Math.max(mine.updatedAt, theirs.updatedAt) };
  const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !NOT_CONTENT.has(k));
  // A base from before these rows were joined by entry knows only the whole of `data`: it can still say that one side left it alone.
  const whole = base?.data !== undefined && entries(table, mine as unknown as Row);
  const changed = (row: Row, keys: string[]) => !base || keys.some((k) => hash(row[k]) !== (base[k] ?? hash(undefined))
    && !(whole && k.startsWith(DATA) && hash(unflat(row).data) === base.data));
  let groups = together(table, a, b);
  // Removed on one side and written in on the other clashes, so that the words don't go away unseen. A removed
  // item or folder keeps the new values itself, and taking the other side whole could bring it back.
  if (table !== "docs" && table !== "folders" && table !== "notes" && !!a.deleted !== !!b.deleted) {
    const kept = a.deleted ? b : a;
    const written = fields.filter((k) => k !== "deleted" && !WORKED_OUT.has(k) && k in kept && (kept === a || k in said) && hash(a[k]) !== hash(b[k]) && changed(kept, [k]));
    if (written.length) {
      const whole = new Set(["deleted", ...written, ...groups.filter((g) => g.some((k) => written.includes(k))).flat()]);
      groups = [...groups.filter((g) => !g.some((k) => whole.has(k))), [...whole]];
    }
  }
  const units = [...groups, ...fields.filter((k) => !groups.some((g) => g.includes(k))).map((k) => [k])];
  const dropped: string[] = [];
  const take = (keys: string[], from: Row) => { for (const k of keys) out[k] = from[k]; };
  for (const keys of units) {
    const differs = keys.filter((k) => hash(a[k]) !== hash(b[k]));
    if (!differs.length) continue;
    // An older version says nothing about a field it doesn't have. Marks of one's own choices are only added.
    if (keys[0] !== "userSet" && differs.every((k) => !(k in said))) { take(keys, a); continue; }
    if (keys[0] !== "userSet") {
      if (!changed(a, keys)) continue;
      if (!changed(b, keys)) { take(keys, a); continue; }
    }
    const [field] = keys;
    // Moved to another item on one side only: that side's place counts, whatever happened to the old one.
    if (table === "highlights" && field === "docId") {
      const moved = changed(a, ["docId"]);
      if (moved !== changed(b, ["docId"])) { if (moved) take(keys, a); continue; }
    }
    // Kept away from AI stays on unless it was switched off on the one side that changed it.
    if (field === "noAi") { out.noAi = !!a.noAi || !!b.noAi; continue; }
    // Both answered the card: the later answer says when it comes back.
    if (field === "last") { if (Number(a.last) > Number(b.last)) take(keys, a); continue; }
    // A highlight brought in on two devices was made apart under one id: a note written on either side stays.
    const entry = table === "kept" ? ENTRY_JOINS[`${a.kind}:${field}`] : undefined;
    if (entry) { out[field] = later === "mine" ? entry(b[field], a[field]) : entry(a[field], b[field]); continue; }
    const joined = both(table, field, a[field], b[field], !!base || (table === "highlights" && String(a.id).startsWith(MADE)), base && (base[field] ?? hash(undefined)));
    if (joined) { out[field] = joined.value; continue; }
    if (later === "mine") take(keys, a);
    if (!WORKED_OUT.has(field) && table !== "sessions") dropped.push(...differs);
  }
  // Two AI answers to the same question, or two times at which the setup was left, are not something the person wrote.
  if (table === "kept" && (a.kind === "settings" ? a.key === "setupAt" : a.by)) dropped.length = 0;
  // What was turned down or offered before "Forget what you learned" is forgotten, whichever side still had it.
  if (table === "kept" && a.kind === "learn") {
    const since = num(out[`${DATA}since`]), no = obj(out[`${DATA}no`]);
    if (out[`${DATA}no`]) out[`${DATA}no`] = Object.fromEntries(Object.entries(no).filter(([, at]) => num(at) >= since));
  }
  const loser = later === "mine" ? "theirs" : "mine";
  return { row: unflat(out) as unknown as T, ...(dropped.length ? { lost: loser } : {}), dropped };
}

/** More than a screenful of text: nearer than this, two places are as good as one. */
export const PLACE_APART = 1000;
/** Is `b` another device's place, well further on than `a`? */
export const readFurther = (a: Position, b: Position): boolean => !!b.by && b.by !== a.by && b.offset - a.offset > PLACE_APART;

/**
 * Places: the later one counts, and the item was last opened when it was last opened anywhere. When the other one is
 * another device's and much further on, it goes along, to be offered: a small scroll on a device that hadn't heard
 * yet must not undo an evening's reading.
 */
function joinPlaces<T extends { updatedAt: number }>(mine: T, theirs: T): T {
  const later = (mine.updatedAt > theirs.updatedAt ? mine : theirs) as unknown as Position;
  const earlier = (mine.updatedAt > theirs.updatedAt ? theirs : mine) as unknown as Position;
  const openedAt = Math.max((mine as unknown as Position).openedAt ?? 0, (theirs as unknown as Position).openedAt ?? 0);
  const row: Position = openedAt && openedAt !== later.openedAt ? { ...later, openedAt } : later;
  if (!readFurther(later, earlier)) return row as unknown as T;
  const { offset, snippet, progress, by, updatedAt } = earlier;
  return { ...row, other: { offset, snippet, progress, by, updatedAt } } as unknown as T;
}
