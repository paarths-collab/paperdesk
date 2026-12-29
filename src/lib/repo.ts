// The library, local-first: every read and write goes to this device's database (db.ts) for the
// personal library. Every write stamps updatedAt; the outbox makes offline changes durable.
// Deletes are soft (deleted: true) for recovery; the list functions hide deleted rows.
import { clearGrants, grantKey } from "./hermesGrants";
import { GONE, isGone } from "./gone";
import { DEFAULT_COLORS, HL_COLORS, MAX_COLORS, canonColor } from "./palette";
import { validMeanings } from "./meanings";
import { DEFAULT_READING, mergeComfort, mergeGoal, mergeModes, mergeRecall, mergeVoice, validNames, validNeeds } from "./reading";
import { normalizeStudy, type StudyRows } from "./studyRows";
import { bool, num, obj, str } from "./values";
import { putDoc, wholeDoc } from "./content";
import { keepUnsaid, PLACE_APART } from "./joinRows";
import { fold, searchWords } from "./search";
import type { Doc, Folder, Highlight, Note, Position, SavedQuestion, Settings } from "./types";
import { buildTree, checkFolderName, compareNames, subtree } from "./folders";
import { defaultLayouts, presetLayout, BAR_CHOICES, PANEL_CHOICES, SIZES, TAB_IDS, PHONE_BAR_MAX } from "../reader/layouts";
import { assertCurrentVersion, db, mapStorageError, notifyLocalWrite, outboxVersion, withRoom, STUDY_TABLES, type ReaderDB, type StudyTable, type SyncTable, type Revision } from "./db";
import { keepRevision } from "./recovery";

export type NewDoc = Omit<Doc, "id" | "folderId" | "addedAt" | "openedAt" | "progress" | "done" | "updatedAt" | "deleted"> & Partial<Pick<Doc, "id" | "folderId">>;

export const DEFAULT_SETTINGS: Settings = {
  mode: "light",
  size: 19,
  leading: "normal",
  width: "normal",
  justify: false,
  look: "auto",
  tones: {
    pocket: { light: "white", dark: "black", eyesafe: "amber" },
    studio: { light: "white", dark: "night", eyesafe: "ember" },
    app: { light: "white", dark: "night", eyesafe: "amber" },
  },
  font: { pocket: "spectral", studio: "spectral" },
  dim: 0,
  colors: [...DEFAULT_COLORS],
  ...DEFAULT_READING,
  ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false },
  layouts: defaultLayouts(),
  updatedAt: 0,
};

/** The ten highlight colour ids; canonColor() also knows old names that now mean one of them. */
export const COLOR_IDS = HL_COLORS.map((c) => c.id);
export { canonColor };
/** A colour id that is safe to store and to put into markup: one of COLOR_IDS (after aliases), else yellow. */
export const safeColor = (id: unknown) => {
  const c = typeof id === "string" ? canonColor(id) : "";
  return COLOR_IDS.includes(c) ? c : "yellow";
};

// ── Helpers ───────────────────────────────────────────────────────────
/** A timestamp newer than both now and the row's last one, so an edit always wins over what it replaces. */
export const stamp = (prev?: number) => Math.max(Date.now(), (prev || 0) + 1);

/** The fields of `x` that this version doesn't know: a later one wrote them, and they go along unchanged. */
const unknown = (x: Record<string, any>, known: object, optional: string[] = []) =>
  Object.fromEntries(Object.entries(x).filter(([k]) => !(k in known) && !optional.includes(k)));

/** Every field of a Doc, with safe defaults for anything missing or the wrong type. */
export function normalizeDoc(x: unknown): Doc {
  const d = obj(x);
  const kinds = ["article", "pdf", "book", "web-summary"];
  const us = obj(d.userSet);
  const doc: Doc = {
    id: str(d.id),
    kind: kinds.includes(d.kind) ? d.kind : "article",
    title: str(d.title),
    author: str(d.author),
    siteName: str(d.siteName),
    url: str(d.url),
    sourceKey: str(d.sourceKey),
    html: str(d.html),
    text: str(d.text),
    words: num(d.words),
    leadImage: str(d.leadImage),
    published: str(d.published),
    summary: str(d.summary),
    genre: str(d.genre),
    tags: Array.isArray(d.tags) ? d.tags.filter((t: unknown) => typeof t === "string") : [],
    userSet: Object.fromEntries(Object.entries(us).filter(([, v]) => typeof v === "boolean")),
    previewOnly: bool(d.previewOnly),
    folderId: str(d.folderId),
    extractor: str(d.extractor),
    addedAt: num(d.addedAt),
    openedAt: num(d.openedAt),
    progress: Math.max(0, Math.min(1, num(d.progress))),
    done: bool(d.done),
    updatedAt: num(d.updatedAt),
    deleted: bool(d.deleted),
  };
  // A row from before the lock existed says nothing of it, and an edit must not turn that into "switched off".
  if (typeof d.noAi === "boolean") doc.noAi = d.noAi;
  Object.assign(doc, unknown(d, doc, ["noAi", "goal", "lang", "apart"]));
  // The reading goal (Studio's goal card). Not in types.ts yet, so it rides along as an optional extra.
  if (typeof d.goal === "string") (doc as Doc & { goal?: string }).goal = d.goal;
  if (typeof d.lang === "string" && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(d.lang)) doc.lang = d.lang;
  if (d.apart === true) doc.apart = true;
  return doc;
}

export function normalizeFolder(x: unknown): Folder {
  const f = obj(x);
  const out = { id: str(f.id), name: str(f.name), parentId: str(f.parentId), created: num(f.created), updatedAt: num(f.updatedAt), deleted: bool(f.deleted) };
  return { ...out, ...unknown(f, out) };
}

export function normalizeNote(x: unknown): Note {
  const n = obj(x);
  const doc = n.doc && typeof n.doc === "object" ? n.doc : EMPTY_NOTE_DOC;
  const strs = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()))] : []);
  const out = { id: str(n.id), title: str(n.title), doc, text: str(n.text), pinned: bool(n.pinned), docId: str(n.docId), tags: strs(n.tags), quotes: strs(n.quotes), created: num(n.created), updatedAt: num(n.updatedAt), deleted: bool(n.deleted) };
  return { ...out, ...unknown(n, out) };
}

export function normalizeHighlight(x: unknown): Highlight {
  const h = obj(x);
  const out: Highlight = {
    id: str(h.id),
    docId: str(h.docId),
    color: safeColor(h.color),
    note: str(h.note),
    start: num(h.start),
    end: num(h.end),
    text: str(h.text),
    prefix: str(h.prefix),
    suffix: str(h.suffix),
    created: num(h.created),
    updatedAt: num(h.updatedAt),
    deleted: bool(h.deleted),
  };
  if (typeof h.section === "string") out.section = h.section;
  // As with the lock: a row without tags stays without, until tags are given to it.
  if (Array.isArray(h.tags)) out.tags = [...new Set(h.tags.filter((t: unknown): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean))] as string[];
  if (h.lookup && typeof h.lookup === "object") out.lookup = { meaning: str(h.lookup.meaning), sentence: str(h.lookup.sentence) };
  return Object.assign(out, unknown(h, out, ["section", "tags", "lookup"]));
}

/** A place set aside (Position.other). */
function otherPlace(x: unknown): Position["other"] {
  const { offset, snippet, progress, by, updatedAt } = normalizePosition({ ...obj(x), other: undefined });
  return { offset, snippet, ...(progress === undefined ? {} : { progress }), ...(by ? { by } : {}), updatedAt };
}

export function normalizePosition(x: unknown): Position {
  const p = obj(x);
  const out = {
    docId: str(p.docId), offset: Math.max(0, Math.round(num(p.offset))), snippet: str(p.snippet),
    ...(typeof p.progress === "number" && Number.isFinite(p.progress) ? { progress: Math.max(0, Math.min(1, p.progress)) } : {}),
    ...(num(p.openedAt) > 0 ? { openedAt: num(p.openedAt) } : {}),
    ...(str(p.by) ? { by: str(p.by).slice(0, 40) } : {}),
    ...(p.other ? { other: otherPlace(p.other) } : {}),
    ...(p.restart === true ? { restart: true } : {}),
    updatedAt: num(p.updatedAt),
  };
  return { ...out, ...unknown(p, out, ["progress", "openedAt", "by", "other", "restart"]) };
}

/** Saved settings over the defaults (nested page colours and fonts merged field by field). */
export function mergeSettings(base: Settings, patch: unknown): Settings {
  const p = obj(patch);
  const pick = <T,>(v: unknown, ok: (v: any) => boolean, d: T): T => (ok(v) ? (v as T) : d);
  const tone = (view: "pocket" | "studio" | "app") => {
    const t = obj(obj(p.tones)[view]);
    const b = base.tones[view];
    return { light: str(t.light, b.light) || b.light, dark: str(t.dark, b.dark) || b.dark, eyesafe: str(t.eyesafe, b.eyesafe) || b.eyesafe };
  };
  const f = obj(p.font);
  const colors = Array.isArray(p.colors) ? [...new Set(p.colors.filter((c: unknown) => typeof c === "string").map(canonColor))].filter((c) => COLOR_IDS.includes(c as string)).slice(0, MAX_COLORS) as string[] : null;
  return {
    mode: pick(p.mode, (v) => ["light", "dark", "eyesafe", "auto"].includes(v), base.mode),
    size: pick(p.size, (v) => typeof v === "number" && v >= 10 && v <= 40, base.size),
    leading: pick(p.leading, (v) => ["tight", "normal", "loose"].includes(v), base.leading),
    width: pick(p.width, (v) => ["narrow", "normal", "wide"].includes(v), base.width),
    justify: pick(p.justify, (v) => typeof v === "boolean", base.justify),
    look: pick(p.look, (v) => ["auto", "pocket", "studio"].includes(v), base.look),
    tones: { pocket: tone("pocket"), studio: tone("studio"), app: tone("app") },
    font: { pocket: str(f.pocket, base.font.pocket) || base.font.pocket, studio: str(f.studio, base.font.studio) || base.font.studio },
    dim: pick(p.dim, (v) => typeof v === "number" && v >= 0 && v <= 1, base.dim),
    colors: colors && colors.length ? colors : [...base.colors],
    meanings: validMeanings(p.meanings) ?? base.meanings,
    modes: mergeModes(base.modes, p.modes),
    preset: str(p.preset, base.preset).slice(0, 80),
    comfort: mergeComfort(base.comfort, p.comfort),
    voice: mergeVoice(base.voice, p.voice),
    goal: mergeGoal(base.goal, p.goal),
    recall: mergeRecall(base.recall, p.recall),
    needs: validNeeds(p.needs) ?? base.needs,
    setupAt: pick(p.setupAt, (v) => typeof v === "number" && v >= 0, base.setupAt),
    keys: validNames(p.keys) ?? base.keys,
    gestures: validNames(p.gestures) ?? base.gestures,
    ai: mergeAi(base.ai, p.ai),
    layouts: mergeLayouts(base.layouts ?? defaultLayouts(), p.layouts),
    ...highlightSettings(base, p),
    ...chosenSettings(base, p),
    updatedAt: pick(p.updatedAt, (v) => typeof v === "number" && Number.isFinite(v), base.updatedAt),
  };
}

function highlightSettings(base: Settings, p: Record<string, unknown>): Pick<Settings, "atOnce" | "daily"> {
  const atOnce = typeof p.atOnce === "boolean" ? p.atOnce : base.atOnce, daily = typeof p.daily === "number" && p.daily >= 0 && p.daily <= 10 ? Math.round(p.daily) : base.daily;
  return { ...(atOnce !== undefined && { atOnce }), ...(daily !== undefined && { daily }) };
}

/** Saved questions, cleaned: the first 12 that say something, each id once. */
function validQuestions(v: unknown): SavedQuestion[] | null {
  if (!Array.isArray(v)) return null;
  const out = new Map<string, SavedQuestion>();
  for (const q of v.map(obj)) {
    const id = str(q.id).slice(0, 80), name = str(q.name).trim().slice(0, 60), ask = str(q.ask).trim().slice(0, 500);
    if (id && name && ask && !out.has(id) && out.size < 12) out.set(id, { id, name, ask, ...(q.inToolbar === true && { inToolbar: true }) });
  }
  return [...out.values()];
}
/** The choices that are left out until the person makes them. */
function chosenSettings(base: Settings, p: Record<string, unknown>): Pick<Settings, "questions" | "translateTo" | "lookUp" | "paidVoice"> {
  const questions = validQuestions(p.questions) ?? base.questions, translateTo = typeof p.translateTo === "string" ? p.translateTo.trim().slice(0, 40) : base.translateTo;
  const lookUp = typeof p.lookUp === "boolean" ? p.lookUp : base.lookUp, paidVoice = typeof p.paidVoice === "boolean" ? p.paidVoice : base.paidVoice;
  return { ...(questions && { questions }), ...(translateTo !== undefined && { translateTo }), ...(lookUp !== undefined && { lookUp }), ...(paidVoice !== undefined && { paidVoice }) };
}

/** Saved layouts over the base, one screen size and one field at a time; anything unknown or out of range is dropped. */
export function mergeLayouts(base: NonNullable<Settings["layouts"]>, patch: unknown): NonNullable<Settings["layouts"]> {
  const all = obj(patch);
  const out = {} as NonNullable<Settings["layouts"]>;
  for (const size of SIZES) {
    const b = base[size] ?? defaultLayouts()[size];
    const l = obj(all[size]);
    const one = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
    const frac = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
    const list = (v: unknown, ok: readonly string[], d: string[], max = ok.length) =>
      Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ok.includes(x)))].slice(0, max) : [...d];
    const tabs = list(l.tabs, TAB_IDS, b.tabs) as typeof b.tabs;
    const preset = one(l.preset, ["default", "focus", "research", "notes", "custom"] as const, b.preset);
    out[size] = {
      preset,
      look: size === "phone" ? "auto" : one(l.look, ["auto", "pocket", "studio"] as const, b.look),
      panel: one(l.panel, PANEL_CHOICES[size], b.panel),
      side: frac(l.side, 0.2, 0.45, b.side),
      below: frac(l.below, 0.25, 0.7, b.below),
      sheet: one(l.sheet, ["half", "full"] as const, b.sheet),
      onOpen: one(l.onOpen, size === "phone" ? (["closed"] as const) : (["closed", "open", "last"] as const), b.onOpen),
      textWidth: one(l.textWidth, ["", "narrow", "normal", "wide"] as const, b.textWidth),
      tabs: tabs.length ? tabs : [...b.tabs],
      // A saved layout nobody changed by hand gets the buttons its preset has now, new ones included.
      bar: preset !== "custom" && l.preset === preset ? presetLayout(size, preset).bar : list(l.bar, BAR_CHOICES[size], b.bar, size === "phone" ? PHONE_BAR_MAX : undefined),
      hideBars: typeof l.hideBars === "boolean" ? l.hideBars : b.hideBars,
      contents: typeof l.contents === "boolean" ? l.contents : b.contents,
      minimap: typeof l.minimap === "boolean" ? l.minimap : b.minimap,
    };
  }
  return out;
}

function mergeAi(base: Settings["ai"], patch: unknown): Settings["ai"] {
  const a = obj(patch);
  const one = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  return {
    enabled: typeof a.enabled === "boolean" ? a.enabled : base.enabled,
    engine: "openai",
    model: one(a.model, ["quick", "deeper"] as const, base.model),
    effort: one(a.effort, ["auto", "none", "low", "medium", "high"] as const, base.effort),
    country: typeof a.country === "string" && /^([A-Za-z]{2})?$/.test(a.country) ? a.country.toUpperCase() : base.country,
    share: one(a.share, ["passage", "part", "all"] as const, base.share),
    // Settings saved before this was a choice are from a time when the AI always sorted what was added.
    sort: typeof a.sort === "boolean" ? a.sort : typeof a.enabled === "boolean" ? true : base.sort,
  };
}

/** Runs a write (one transaction): a full disk gets one more try with the reserve, then is a ReaderError("quota"). Tells sync there's something to push. */
export async function write<T>(fn: (d: ReaderDB) => Promise<T>, spare = false): Promise<T> {
  let out: T;
  try {
    const d = db();
    assertCurrentVersion(d);
    out = spare ? await fn(d) : await withRoom(d, () => fn(d));
  } catch (e) {
    throw mapStorageError(e);
  }
  notifyLocalWrite();
  return out;
}
/** Queues a row for sync (call inside a transaction that includes d.outbox). */
export function queue(d: ReaderDB, table: SyncTable, id: string) {
  return d.outbox.put({ key: `${table}:${id}`, table, id, v: outboxVersion() });
}
/** Marks the docs table changed, so the search cache knows to rebuild (call inside a transaction with d.meta). */
export async function bumpDocsRev(d: ReaderDB) {
  const r = await d.meta.get("docsRev");
  await d.meta.put({ key: "docsRev", value: (typeof r?.value === "number" ? r.value : 0) + 1 });
}

// ── Docs ──────────────────────────────────────────────────────────────
/** Every live item, newest first. A long item has only the start of its text here: use getDoc for all of it. */
export async function listDocs(): Promise<Doc[]> {
  const all = await db().docs.orderBy("addedAt").reverse().toArray();
  return all.filter((d) => !d.deleted);
}

type Place = Pick<Doc, "id" | "title" | "folderId" | "noAi" | "deleted" | "tags" | "lang">;
let places: { db: ReaderDB; rev: unknown; all: Promise<Place[]> } | null = null;
/** The title and folder of every item, whether it is kept away from AI and whether it is in Trash. Reading each row takes a quarter of a second with 2,000 items, so one
 *  look serves every count and list that needs no more than this, until an item changes in any tab (see bumpDocsRev).
 *  It reads one row at a time, so no article text is kept. */
export async function docPlaces(): Promise<Place[]> {
  const d = db(), rev = (await d.meta.get("docsRev"))?.value ?? 0;
  if (!places || places.db !== d || places.rev !== rev) {
    const out: Place[] = [], look = { db: d, rev, all: Promise.resolve(d.docs.each((x) => { out.push({ id: x.id, title: x.title ?? "", folderId: x.folderId ?? "", noAi: x.noAi, deleted: x.deleted, tags: x.tags ?? [], lang: x.lang }); })).then(() => out) };
    places = look;
    look.all.catch(() => { if (places === look) places = null; });
  }
  return places.all;
}
/** The items that aren't in Trash, for lists that show no more of them than their title. */
export const docTitles = async (): Promise<Pick<Doc, "id" | "title" | "noAi" | "lang">[]> => (await docPlaces()).filter((x) => !x.deleted).map(({ id, title, noAi, lang }) => ({ id, title, noAi, lang }));
/** What is kept away from AI, those in Trash too: a lock holds there as well, and for quotes and notepads elsewhere. */
export const docLocks = async (): Promise<Pick<Doc, "id" | "noAi">[]> => (await docPlaces()).map(({ id, noAi }) => ({ id, noAi }));
/** Which folder each item is in, for the counts in the sidebar. */
export const docFolders = async (): Promise<Pick<Doc, "id" | "folderId">[]> => (await docPlaces()).filter((x) => !x.deleted).map(({ id, folderId }) => ({ id, folderId }));

export async function getDoc(id: string): Promise<Doc | undefined> {
  const d = await db().docs.get(id);
  return d && !d.deleted ? wholeDoc(db(), d) : undefined;
}

export async function findBySource(sourceKey: string): Promise<Doc | undefined> {
  if (!sourceKey) return undefined;
  const rows = await db().docs.where("sourceKey").equals(sourceKey).toArray();
  return rows.filter((d) => !d.deleted).sort((a, b) => b.addedAt - a.addedAt)[0];
}

/** What the person had set for an item that is saved again: it comes back with it, unless this save sets it anew. */
function chosenBefore(old: Doc, input: NewDoc): Partial<Doc> {
  const marks = Object.keys(old.userSet ?? {}) as (keyof Doc["userSet"])[];
  const own = marks.filter((k) => old.userSet[k] && !input.userSet?.[k]);
  return {
    ...unknown(old, normalizeDoc({}), ["noAi", "goal", "lang", "apart"]),
    ...Object.fromEntries(own.map((k) => [k, old[k]])),
    userSet: { ...input.userSet, ...Object.fromEntries(own.map((k) => [k, true])) },
    // Left out only when neither says anything of it (see normalizeDoc).
    ...(old.noAi === undefined && input.noAi === undefined ? {} : { noAi: !!(old.noAi || input.noAi) }),
    ...(old.goal !== undefined && input.goal === undefined ? { goal: old.goal } : {}),
  };
}

/** The item of this key that was removed last, with its text: saving the same key again would bring it back. */
export async function findRemoved(sourceKey: string): Promise<Doc | undefined> {
  const gone = (await db().docs.where("sourceKey").equals(sourceKey).toArray()).filter((d) => d.deleted).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return gone && wholeDoc(db(), gone);
}

/**
 * Saves a new item. If a removed item has the same sourceKey it comes back with the same id (so its
 * highlights, progress and place come back too). With an id that already exists, that item's content is
 * replaced and its reading state kept. A live item with the same sourceKey is NOT checked here: use
 * findBySource first to warn about duplicates.
 */
export function saveDoc(input: NewDoc): Promise<Doc> {
  return write((d) =>
    d.transaction("rw", [d.docs, d.folders, d.contents, d.outbox, d.meta], async () => {
      let old: Doc | undefined = input.id ? await d.docs.get(input.id) : undefined;
      if (!old && input.sourceKey) {
        const gone = (await d.docs.where("sourceKey").equals(input.sourceKey).toArray()).filter((x) => x.deleted);
        old = gone.sort((a, b) => b.updatedAt - a.updatedAt)[0];
      }
      const now = Date.now();
      // A removed item that is added again without a folder picked goes back to its own, if that is still there.
      const folderId = old?.deleted
        ? input.folderId || ((await d.folders.get(old.folderId))?.deleted === false ? old.folderId : "")
        : input.folderId ?? old?.folderId ?? "";
      const doc = normalizeDoc({
        ...input,
        ...(old ? chosenBefore(old, input) : { noAi: !!input.noAi }),
        id: old?.id || input.id || crypto.randomUUID(),
        folderId,
        addedAt: old && !old.deleted ? old.addedAt : now,
        openedAt: old?.openedAt ?? 0,
        progress: old?.progress ?? 0,
        done: old?.done ?? false,
        updatedAt: stamp(old?.updatedAt),
        deleted: false,
        apart: undefined, // what is saved here is a whole item
      });
      if (old) await d.meta.delete(grantKey(doc.id));
      await putDoc(d, doc);
      await queue(d, "docs", doc.id);
      await bumpDocsRev(d);
      return doc;
    }),
  );
}

export function updateDoc(id: string, patch: Partial<Doc>): Promise<Doc> {
  return write((d) =>
    d.transaction("rw", [d.docs, d.contents, d.positions, d.outbox, d.meta], async () => {
      const row = await d.docs.get(id);
      if (!row || row.deleted) throw new Error("That item isn't in your library any more.");
      // Only a change to the text itself needs the whole text.
      const old = patch.html !== undefined || patch.text !== undefined ? await wholeDoc(d, row) : row;
      // Taking the lock off is said as "false", so that the other devices hear of it.
      const lock = "noAi" in patch ? { noAi: !!patch.noAi } : {};
      const doc = normalizeDoc({ ...old, ...patch, ...lock, id, apart: old.apart, updatedAt: stamp(old.updatedAt) });
      if (doc.noAi || doc.deleted || old.goal !== doc.goal || old.text !== doc.text || old.html !== doc.html) await d.meta.delete(grantKey(id));
      await putDoc(d, doc);
      await queue(d, "docs", id);
      await bumpDocsRev(d);
      // The place carries the progress to the other devices: keep it in step. Marked as not started (progress 0),
      // the item opens at its beginning until it is read again; where they were stays in the row.
      const place = patch.progress === undefined ? undefined : await d.positions.get(id);
      const restart = patch.progress === 0;
      if (place && (restart || (place.progress !== undefined && place.progress !== doc.progress))) {
        const next = { ...place, progress: doc.progress, ...(restart ? { restart: true } : {}), updatedAt: stamp(place.updatedAt) };
        if (restart) delete next.other;
        await d.positions.put(next);
        await queue(d, "positions", id);
      }
      return doc;
    }),
  );
}

/** Move to Trash. Keep the full article and its annotations so it can be restored. */
export function removeDoc(id: string): Promise<void> {
  return write((d) =>
    d.transaction("rw", d.docs, d.outbox, d.meta, d.files, async () => {
      const old = await d.docs.get(id);
      if (!old || old.deleted) return;
      await d.meta.delete(grantKey(id));
      // Sound made from it (study.ts) can be made again, and takes a lot of room.
      await d.files.where("docId").startsWith(`sound:${id}:`).delete();
      await d.docs.put({ ...old, deleted: true, updatedAt: stamp(old.updatedAt) });
      await queue(d, "docs", id);
      await bumpDocsRev(d);
    }),
  );
}

// ── Folders ───────────────────────────────────────────────────────────
/** Live folders, sorted by name. */
export async function listFolders(): Promise<Folder[]> {
  const all = await db().folders.toArray();
  return all.filter((f) => !f.deleted).sort((a, b) => compareNames(a.name, b.name));
}

function cleanName(name: string): string {
  const r = checkFolderName(name);
  if ("error" in r) throw new Error(r.error);
  return r.name;
}

/** Throws when a live sibling (other than `except`) already has this name (ignoring case). */
async function checkSibling(d: ReaderDB, parentId: string, name: string, except = "") {
  const siblings = (await d.folders.where("parentId").equals(parentId).toArray()).filter((f) => !f.deleted && f.id !== except);
  if (siblings.some((f) => compareNames(f.name, name) === 0)) throw new Error(`There’s already a folder called “${name}” here.`);
}

async function liveParent(d: ReaderDB, parentId: string) {
  if (!parentId) return;
  const p = await d.folders.get(parentId);
  if (!p || p.deleted) throw new Error("That folder isn’t there any more.");
}

/** Makes a folder, at the top level ("") or inside another folder. */
export async function createFolder(name: string, parentId = ""): Promise<Folder> {
  const clean = cleanName(name);
  return write((d) =>
    d.transaction("rw", d.folders, d.outbox, async () => {
      await liveParent(d, parentId);
      await checkSibling(d, parentId, clean);
      const now = Date.now();
      const f: Folder = { id: crypto.randomUUID(), name: clean, parentId, created: now, updatedAt: now, deleted: false };
      await d.folders.put(f);
      await queue(d, "folders", f.id);
      return f;
    }),
  );
}

export async function renameFolder(id: string, name: string): Promise<Folder> {
  const clean = cleanName(name);
  return write((d) =>
    d.transaction("rw", d.folders, d.outbox, async () => {
      const old = await d.folders.get(id);
      if (!old || old.deleted) throw new Error("That folder isn’t there any more.");
      await checkSibling(d, old.parentId, clean, id);
      const f = { ...old, name: clean, updatedAt: stamp(old.updatedAt) };
      await d.folders.put(f);
      await queue(d, "folders", id);
      return f;
    }),
  );
}

/** Moves a folder (with everything in it) into another folder, or to the top level with "". */
export function moveFolder(id: string, parentId: string): Promise<Folder> {
  return write((d) =>
    d.transaction("rw", d.folders, d.outbox, async () => {
      const old = await d.folders.get(id);
      if (!old || old.deleted) throw new Error("That folder isn’t there any more.");
      if (old.parentId === parentId) return old;
      await liveParent(d, parentId);
      if (parentId && subtree(buildTree(await d.folders.toArray()), id).has(parentId)) throw new Error("A folder can’t go inside itself.");
      await checkSibling(d, parentId, old.name, id);
      const f = { ...old, parentId, updatedAt: stamp(old.updatedAt) };
      await d.folders.put(f);
      await queue(d, "folders", id);
      return f;
    }),
  );
}

/**
 * Deletes a folder. Nothing inside is lost: its items and subfolders move up into the folder it was in
 * (or the top level). A subfolder whose name is taken there gets " (2)" added.
 */
export function removeFolder(id: string): Promise<{ items: number; folders: number }> {
  return write((d) =>
    d.transaction("rw", [d.folders, d.docs, d.outbox, d.meta], async () => {
      const old = await d.folders.get(id);
      if (!old || old.deleted) return { items: 0, folders: 0 };
      const up = old.parentId;
      const all = (await d.folders.toArray()).filter((f) => !f.deleted);
      const taken = new Set(all.filter((f) => f.parentId === up && f.id !== id).map((f) => f.name.toLowerCase()));
      const kids = all.filter((f) => f.parentId === id).sort((a, b) => compareNames(a.name, b.name));
      for (const k of kids) {
        let name = k.name;
        for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${k.name} (${i})`;
        taken.add(name.toLowerCase());
        await d.folders.put({ ...k, name, parentId: up, updatedAt: stamp(k.updatedAt) });
        await queue(d, "folders", k.id);
      }
      const docs = (await d.docs.toArray()).filter((x) => x.folderId === id);
      for (const x of docs) {
        await d.docs.put({ ...x, folderId: up, updatedAt: stamp(x.updatedAt) });
        await queue(d, "docs", x.id);
      }
      if (docs.length) await bumpDocsRev(d);
      await d.folders.put({ ...old, deleted: true, updatedAt: stamp(old.updatedAt) });
      await queue(d, "folders", id);
      return { items: docs.filter((x) => !x.deleted).length, folders: kids.length };
    }),
  );
}

/** Files items in a folder ("" = no folder). Returns how many changed. */
export function moveDocs(ids: string[], folderId: string): Promise<number> {
  return write((d) =>
    d.transaction("rw", [d.folders, d.docs, d.outbox, d.meta], async () => {
      await liveParent(d, folderId);
      let n = 0;
      for (const id of new Set(ids)) {
        const old = await d.docs.get(id);
        if (!old || old.deleted || (old.folderId || "") === folderId) continue;
        await d.docs.put({ ...old, folderId, updatedAt: stamp(old.updatedAt) });
        await queue(d, "docs", id);
        n++;
      }
      if (n) await bumpDocsRev(d);
      return n;
    }),
  );
}

// ── Highlights and saved words ────────────────────────────────────────
// A saved word is a highlight row with a `lookup`. The highlight lists leave words out, and the word lists hold only words.
const inTextOrder = (a: Highlight, b: Highlight) => a.start - b.start || a.created - b.created;

/** A highlight by its id alone, whichever item it is in now; nothing once removed. */
export async function getHighlight(id: string): Promise<Highlight | undefined> {
  const h = await db().highlights.get(id);
  return h && !h.deleted ? h : undefined;
}

export async function listHighlights(docId: string): Promise<Highlight[]> {
  const rows = await db().highlights.where("docId").equals(docId).toArray();
  return rows.filter((h) => !h.deleted && !h.lookup).sort(inTextOrder);
}

/** The words saved in one item, in reading order. Save and remove them with putHighlight and removeHighlight. */
export async function listWords(docId: string): Promise<Highlight[]> {
  const rows = await db().highlights.where("docId").equals(docId).toArray();
  return rows.filter((h) => !h.deleted && h.lookup).sort(inTextOrder);
}

/** A highlight as it is stored, over what is there under its id. */
function stored(h: Highlight, old: Highlight | undefined): Highlight {
  // A new highlight has a list of tags. One stored without stays without, unless this change names them:
  // named but empty takes them off (Undo of a first tag); not named leaves what is there.
  const row = normalizeHighlight({ ...h, tags: "tags" in h ? h.tags ?? [] : old ? old.tags : [], created: h.created || (old ? old.created : Date.now()), updatedAt: stamp(old?.updatedAt), deleted: false });
  if (!row.id || !row.docId) throw new Error("A highlight needs an id and a docId.");
  return row;
}

/** Nothing more is written on an item that was deleted for good: a tab that still shows it says so instead. */
async function refuseErased(d: ReaderDB, docIds: string[]): Promise<void> {
  if ((await d.docs.bulkGet([...new Set(docIds)])).some(isGone)) throw new Error("That item isn’t in your library any more.");
}

/**
 * One highlight or saved word, as the reader has it. Refused where it was deleted for good: an Undo, or a tab that
 * still shows it, doesn't bring it back. `spare`: a try in the background, which gives up nothing kept back when
 * the disk is full.
 */
export function putHighlight(h: Highlight, opts: { spare?: boolean } = {}): Promise<void> {
  return write((d) =>
    d.transaction("rw", d.highlights, d.docs, d.outbox, async () => {
      await refuseErased(d, [h.docId]);
      const old = await d.highlights.get(h.id);
      if (isGone(old)) throw new Error(GONE);
      const row = stored(h, old);
      await d.highlights.put(row);
      await queue(d, "highlights", row.id);
    }),
    opts.spare,
  );
}

export function removeHighlight(id: string): Promise<void> {
  return removeHighlights([id]);
}

/** So many rows are written in one request, after which whoever counts is told. */
export const AT_ONCE = 250;
const queueAll = (d: ReaderDB, ids: string[]) => d.outbox.bulkPut(ids.map((id) => ({ key: `highlights:${id}`, table: "highlights" as const, id, v: outboxVersion() })));

/** Saves many highlights in one transaction: all of them or none, and everything that watches looks only once. */
export function putHighlights(list: Highlight[], wrote?: (n: number) => void): Promise<void> {
  return write((d) =>
    d.transaction("rw", d.highlights, d.docs, d.outbox, async () => {
      await refuseErased(d, list.map((h) => h.docId));
      for (let i = 0; i < list.length; i += AT_ONCE) {
        const some = list.slice(i, i + AT_ONCE), old = await d.highlights.bulkGet(some.map((h) => h.id));
        const rows = some.map((h, k) => stored(h, old[k]));
        await d.highlights.bulkPut(rows);
        await queueAll(d, rows.map((r) => r.id));
        wrote?.(some.length);
      }
    }),
  );
}

/**
 * Puts highlights back as they were, for an Undo: all but those deleted for good meanwhile, in another tab or on
 * another device. Returns the ids of those.
 */
export async function putBackHighlights(list: Highlight[], wrote?: (n: number) => void): Promise<Set<string>> {
  let gone = new Set<string>();
  await inOneGo(async () => {
    const now = await db().highlights.bulkGet(list.map((h) => h.id));
    gone = new Set(list.filter((_, i) => isGone(now[i])).map((h) => h.id));
    await putHighlights(gone.size ? list.filter((h) => !gone.has(h.id)) : list, wrote);
  });
  return gone;
}

export function removeHighlights(ids: string[], wrote?: (n: number) => void): Promise<void> {
  return write((d) =>
    d.transaction("rw", d.highlights, d.outbox, async () => {
      for (let i = 0; i < ids.length; i += AT_ONCE) {
        const some = ids.slice(i, i + AT_ONCE);
        const rows = (await d.highlights.bulkGet(some)).flatMap((old) => (old && !old.deleted ? [{ ...old, deleted: true, updatedAt: stamp(old.updatedAt) }] : []));
        await d.highlights.bulkPut(rows);
        await queueAll(d, rows.map((r) => r.id));
        wrote?.(some.length);
      }
    }),
  );
}

/** Highlights, cards and actions changed together: what `work` writes is all saved or none of it is. */
export const inOneGo = (work: () => Promise<void>): Promise<void> => write((d) => d.transaction("rw", d.highlights, d.docs, d.cards, d.tasks, d.outbox, work));

/** Every live highlight, newest first. */
export async function allHighlights(): Promise<Highlight[]> {
  const rows = await db().highlights.toArray();
  return rows.filter((h) => !h.deleted && !h.lookup).sort((a, b) => b.created - a.created);
}

/** Every live saved word, newest first. */
export async function allWords(): Promise<Highlight[]> {
  const rows = await db().highlights.toArray();
  return rows.filter((h) => !h.deleted && h.lookup).sort((a, b) => b.created - a.created);
}

// ── Positions ─────────────────────────────────────────────────────────
export function getPosition(docId: string): Promise<Position | undefined> {
  return db().positions.get(docId);
}

/**
 * Shows on the item what its place says about the reading (how far, and when it was opened). Only on this
 * device: the item isn't queued for sync, because the place goes to the other devices and says the same there.
 * Call inside a transaction with d.docs and d.meta. True when the item changed.
 */
export async function showReading(d: ReaderDB, p: Position): Promise<boolean> {
  if (p.progress === undefined && p.openedAt === undefined) return false;
  const doc = await d.docs.get(p.docId);
  if (!doc || isGone(doc)) return false;
  const progress = p.progress ?? doc.progress, openedAt = Math.max(doc.openedAt, p.openedAt ?? 0);
  if (progress === doc.progress && openedAt === doc.openedAt) return false;
  await d.docs.put({ ...doc, progress, openedAt });
  await bumpDocsRev(d);
  return true;
}
/** An item from another device or a file, with the reading state that is already known for it here. */
export function withReading(doc: Doc, p: Position | undefined): Doc {
  return p ? { ...doc, progress: p.progress ?? doc.progress, openedAt: Math.max(doc.openedAt, p.openedAt ?? 0) } : doc;
}
/** Progress is worth saving in steps of 1%, and when the end is reached. */
const movedOn = (from: number | undefined, to: number) => from === undefined || Math.abs(to - from) >= 0.01 || (to >= 0.98 && from < 0.98);

/** A name for this browser, to tell its own places from another device's. Random, and says nothing about you. */
export function deviceName(): string {
  try {
    let id = localStorage.getItem("reader:device");
    if (!id) localStorage.setItem("reader:device", (id = crypto.randomUUID().slice(0, 8)));
    return id;
  } catch { return ""; }
}

/** A stored place without what a marker left on it: an item brought back is being read again. */
function here(old: Position | undefined): Position | undefined {
  if (!old) return old;
  const { gone: _, deleted: __, of: ___, ...place } = old as Position & { gone?: unknown; deleted?: unknown; of?: unknown };
  return place;
}

/** Saves where the person is, and with `progress` how far that is. */
export function setPosition(p: Position): Promise<void> {
  return write((d) =>
    d.transaction("rw", [d.positions, d.docs, d.outbox, d.meta], async () => {
      if (isGone(await d.docs.get(p.docId))) return;
      const old = await d.positions.get(p.docId);
      const moved = p.progress !== undefined && movedOn(old?.progress, p.progress);
      const row = normalizePosition({ ...here(old), ...p, openedAt: p.openedAt ?? old?.openedAt, progress: moved ? p.progress : old?.progress, by: p.by ?? deviceName(), updatedAt: stamp(old?.updatedAt) });
      delete row.restart; // being read again: this is the place now
      // Read that far (or further): the place set aside has nothing more to say.
      if (row.other && row.offset >= row.other.offset - PLACE_APART) delete row.other;
      await d.positions.put(row);
      await queue(d, "positions", p.docId);
      if (moved) await showReading(d, row);
    }),
  );
}

/** "Stay here": the place from another device that was offered isn't offered again. */
export function dropOtherPlace(docId: string): Promise<void> {
  return write((d) =>
    d.transaction("rw", [d.positions, d.outbox, d.meta], async () => {
      const row = await d.positions.get(docId);
      if (!row?.other) return;
      delete row.other;
      await d.positions.put(row);
      await queue(d, "positions", docId);
    }),
  );
}

/**
 * The item was opened now. The place keeps its own time (when you were last there), so opening something
 * here never beats a newer place that another device is still sending.
 */
export function markOpened(docId: string, at = Date.now()): Promise<void> {
  return write((d) =>
    d.transaction("rw", [d.positions, d.docs, d.outbox, d.meta], async () => {
      const row = normalizePosition({ docId, offset: 0, snippet: "", updatedAt: 0, ...here(await d.positions.get(docId)), openedAt: at });
      await d.positions.put(row);
      await queue(d, "positions", docId);
      await showReading(d, row);
    }),
  );
}

// ── Settings ──────────────────────────────────────────────────────────
// Most settings belong to one device. What you decided about your reading (what the colours mean, your goal, how you
// revise, how many passages come back each day, what you find hard) and about what the AI may see goes with the library instead. Each of them has its own row
// in the `kept` table, so a choice made on one device never takes back another one made elsewhere.
export const SHARED = ["meanings", "goal", "recall", "needs", "setupAt", "privacy", "daily", "questions", "translateTo", "lookUp", "paidVoice"] as const;
const sharedOf = (s: Settings) => ({ meanings: s.meanings, goal: s.goal, recall: s.recall, needs: s.needs, setupAt: s.setupAt, privacy: { share: s.ai.share, sort: s.ai.sort }, daily: s.daily, questions: s.questions, translateTo: s.translateTo, lookUp: s.lookUp, paidVoice: s.paidVoice });
const sharedId = (key: string) => `library:settings:${key}`;
/** What a shared setting is before anybody changes it. */
export const usualShared = (key: string): unknown => (sharedOf(DEFAULT_SETTINGS) as Record<string, unknown>)[key];
/** The part of the settings that is this device's own. What goes with the library, and the time of the row, are left out. */
const ownOf = ({ meanings: _m, goal: _g, recall: _r, needs: _n, setupAt: _s, daily: _d, questions: _q, translateTo: _t, lookUp: _l, paidVoice: _p, updatedAt: _u, ai: { share: _a, sort: _o, ...ai }, ...own }: Settings) => ({ ...own, ai });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const plain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * A backup's settings brought into this device's, one value at a time: what still is as usual here is taken from
 * the file, what the person changed here stays. `differs` when both were changed, to different things.
 */
function bringBack(here: unknown, file: unknown, usual: unknown): { value: unknown; differs: boolean } {
  if (plain(here) && plain(file)) {
    let differs = false;
    const value = Object.fromEntries([...new Set([...Object.keys(here), ...Object.keys(file)])].map((k) => {
      const one = bringBack(here[k], file[k], plain(usual) ? usual[k] : undefined);
      differs ||= one.differs;
      return [k, one.value];
    }));
    return { value, differs };
  }
  if (same(here, file) || same(file, usual)) return { value: here, differs: false };
  return same(here, usual) ? { value: file, differs: false } : { value: here, differs: true };
}

/** This device takes the look a backup came with. What goes with the library, and what the AI may do, stays. */
export function takeLook(look: Settings): Promise<void> {
  return write((d) =>
    d.transaction("rw", d.settings, d.outbox, async () => {
      const row = await d.settings.get("me");
      const cur = mergeSettings(DEFAULT_SETTINGS, row);
      const { ai: _, ...own } = ownOf(mergeSettings(DEFAULT_SETTINGS, look));
      await d.settings.put({ ...cur, ...own, updatedAt: stamp(row?.updatedAt), key: "me" });
      await queue(d, "settings", "me");
    }),
  );
}
/**
 * A number of daily passages chosen before the choice went with the library. Called once everything from the server
 * is here: when no other device has said a number, this device's becomes the one for all. Its time is the oldest there
 * is, so it never beats a choice made on purpose. A device that never chose says nothing.
 */
export async function shareOwnDaily(d: ReaderDB): Promise<void> {
  await d.transaction("rw", d.settings, d.kept, d.outbox, async () => {
    const own = (await d.settings.get("me"))?.daily, id = sharedId("daily");
    if (own === undefined || (await d.kept.get(id))) return;
    await d.kept.put({ id, docId: "", kind: "settings", key: "daily", data: own, by: "", created: Date.now(), updatedAt: 1, deleted: false });
    await queue(d, "kept", id);
  });
}
const readSettings = async (d: ReaderDB): Promise<Settings> => {
  const [row, kept] = await Promise.all([d.settings.get("me"), d.kept.bulkGet(SHARED.map(sharedId))]), own = mergeSettings(DEFAULT_SETTINGS, row);
  const { privacy, ...shared } = Object.fromEntries(kept.flatMap((k) => (k && !k.deleted ? [[k.key, k.data]] : [])));
  return mergeSettings(own, { ...shared, ...(privacy ? { ai: { ...own.ai, ...obj(privacy) } } : {}) });
};
export const getSettings = (): Promise<Settings> => readSettings(db());

export function setSettings(patch: Partial<Settings>): Promise<Settings> {
  return write((d) =>
    d.transaction("rw", d.settings, d.kept, d.outbox, d.meta, async () => {
      const row = await d.settings.get("me");
      const cur = await readSettings(d);
      const p = obj(patch);
      // Page colours and fonts can be patched one view at a time.
      const merged = mergeSettings(cur, {
        ...p,
        tones: p.tones ? { pocket: { ...cur.tones.pocket, ...obj(p.tones).pocket }, studio: { ...cur.tones.studio, ...obj(p.tones).studio }, app: { ...cur.tones.app, ...obj(p.tones).app } } : cur.tones,
        font: p.font ? { ...cur.font, ...obj(p.font) } : cur.font,
        ai: p.ai ? { ...cur.ai, ...obj(p.ai) } : cur.ai,
        // Layouts can be patched one screen size (and one field) at a time.
        layouts: p.layouts && cur.layouts ? Object.fromEntries(SIZES.map((k) => [k, { ...cur.layouts![k], ...obj(obj(p.layouts)[k]) }])) : cur.layouts,
        updatedAt: stamp(row?.updatedAt),
      });
      if (p.ai && (!merged.ai.enabled || cur.ai.share !== merged.ai.share)) await clearGrants(d);
      // Only a change of this device's own settings writes its row: a choice that goes with the library has its own.
      const changed = !same(ownOf(cur), ownOf(merged));
      if (changed) {
        await d.settings.put({ ...merged, key: "me" });
        await queue(d, "settings", "me");
      } else merged.updatedAt = cur.updatedAt;
      const was = sharedOf(cur), now = sharedOf(merged);
      for (const k of SHARED) {
        if (JSON.stringify(was[k]) === JSON.stringify(now[k])) continue;
        const old = await d.kept.get(sharedId(k));
        await d.kept.put({ id: sharedId(k), docId: "", kind: "settings", key: k, data: now[k], by: "", created: old?.created || Date.now(), updatedAt: stamp(old?.updatedAt), deleted: false });
        await queue(d, "kept", sharedId(k));
      }
      return merged;
    }),
  );
}

// ── Search ────────────────────────────────────────────────────────────
// The docs' folded text is kept in memory between searches and rebuilt only when a doc changed
// (meta "docsRev", bumped by every doc write in any tab), so typing in the search box stays quick.
let cache: { db: ReaderDB; rev: unknown; rows: { doc: Doc; hay: string }[] } | null = null;
async function searchRows(): Promise<{ doc: Doc; hay: string }[]> {
  const d = db();
  const rev = (await d.meta.get("docsRev"))?.value ?? 0;
  if (cache && cache.db === d && cache.rev === rev) return cache.rows;
  const rows: { doc: Doc; hay: string }[] = [];
  await d.docs.each((doc) => {
    if (doc.deleted) return;
    // Keep the doc without its html/text in memory; only the search text is needed.
    const { html: _h, text: _t, ...rest } = doc;
    // A long text isn't kept in memory either: searchAll reads it when the words aren't in the title or author.
    rows.push({ doc: { ...rest, html: "", text: "" } as Doc, hay: fold(`${doc.title}\n${doc.author}\n${doc.apart ? "" : doc.text}`) });
  });
  cache = { db: d, rev, rows };
  return rows;
}

/**
 * Search that ignores case and accents. Every word must appear (in a doc's title, author or text; in a
 * highlight's text or note); words in "double quotes" stay together. Docs whose title matches come first, then
 * newest added. Returned docs carry empty html/text (load the full one with getDoc). Highlights are newest first.
 * (searchTexts in search.ts also says where in each text the words are.)
 */
export async function searchAll(q: string): Promise<{ docs: Doc[]; highlights: Highlight[]; notes: Note[] }> {
  const words = searchWords(q);
  if (!words.length) return { docs: [], highlights: [], notes: [] };
  const has = (folded: string) => words.every((t) => folded.includes(t));
  const found: Doc[] = [];
  for (const r of await searchRows()) {
    if (has(r.hay)) found.push(r.doc);
    else if (r.doc.apart) {
      const c = await db().contents.get(r.doc.id);
      if (c && has(`${r.hay}\n${fold(c.text)}`)) found.push(r.doc);
    }
  }
  const docs = found
    .sort((a, b) => Number(has(fold(b.title))) - Number(has(fold(a.title))) || b.addedAt - a.addedAt);
  const highlights = (await allHighlights()).filter((h) => has(fold(`${h.text}\n${h.note}`)));
  const notes = (await listNotes()).filter((n) => has(fold(`${n.title}\n${n.text}\n${n.tags.join(" ")}`)));
  return { docs, highlights, notes };
}

// ── Notes (the Notes tab) ─────────────────────────────────────────────
/** An empty editor document. */
export const EMPTY_NOTE_DOC = { type: "doc", content: [{ type: "paragraph" }] };

/** What the editor hands over when saving. */
export type NoteDraft = Pick<Note, "id" | "title" | "doc" | "text"> & Partial<Pick<Note, "docId" | "quotes">>;

/** Live notes (standalone and article notepads): pinned first, then the most recently edited. */
export async function listNotes(): Promise<Note[]> {
  return (await db().notes.toArray())
    .map(normalizeNote)
    .filter((n) => !n.deleted)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
}

export async function getNote(id: string): Promise<Note | undefined> {
  const n = await db().notes.get(id);
  return n && !n.deleted ? normalizeNote(n) : undefined;
}

/** The row of a note, also one in Trash, or undefined when there never was one. */
export async function noteRow(id: string): Promise<Note | undefined> {
  const n = await db().notes.get(id);
  return n ? normalizeNote(n) : undefined;
}

/** The notepad of an article (the newest live one if two devices each made one offline), or undefined. */
export async function getArticleNote(docId: string): Promise<Note | undefined> {
  if (!docId) return undefined;
  const all = (await db().notes.where("docId").equals(docId).toArray()).map(normalizeNote);
  const rows = all.filter((n) => !n.deleted);
  // A deleted notepad keeps its row (Trash), so its id must not be handed out again: see newArticleNote.
  if (all.length > rows.length) retiredNotepads.add(docId);
  return rows.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** Articles whose usual notepad id (notepad:<docId>) belongs to a deleted row; their next notepad gets a fresh id. */
const retiredNotepads = new Set<string>();

/**
 * A new, empty notepad for an article. Not stored until saveNote is called with something in it.
 * Normally its id is notepad:<docId> (two devices that each start one offline then merge into one), but when a
 * notepad of this article was deleted (seen by getArticleNote or removeNote) it gets a fresh id, because saving
 * into the deleted row would be refused. getArticleNote(docId) finds it by docId whatever its id.
 */
export function newArticleNote(docId: string): Note {
  return { ...newNote(), id: retiredNotepads.has(docId) ? `notepad:${docId}:${crypto.randomUUID()}` : `notepad:${docId}`, docId };
}

/** Sets a note's tags (trimmed, no duplicates). */
export const setNoteTags = (id: string, tags: string[]) => patchNote(id, { tags: [...new Set(tags.map((t) => t.trim()).filter(Boolean))] });

/** Highlight ids quoted in any live note, for the "In notes" marker. */
export async function quotedHighlightIds(): Promise<Set<string>> {
  return new Set((await listNotes()).flatMap((n) => n.quotes));
}

/** A new, empty note. It isn't stored until saveNote is called with something in it. */
export function newNote(): Note {
  return { id: crypto.randomUUID(), title: "", doc: EMPTY_NOTE_DOC, text: "", pinned: false, docId: "", tags: [], quotes: [], created: 0, updatedAt: 0, deleted: false };
}

/**
 * Adds or updates a note (by id). A note that doesn't exist yet and has nothing in it isn't kept
 * (returns undefined). A save into a note that was deleted meanwhile (another tab trashed it, or it was
 * deleted while its editor stayed open) is never dropped: when it has content it is stored as a new
 * "Recovered: …" note and that note is returned (a different id from the draft's, as for a stale editor).
 * `empty` says the document has no content at all (a table or a divider counts as content even without text).
 */
export function saveNote(draft: NoteDraft, opts: { empty?: boolean; expectedDoc?: unknown } = {}): Promise<Note | undefined> {
  return write((d) =>
    d.transaction("rw", d.notes, d.outbox, d.revisions, async () => {
      const raw = await d.notes.get(draft.id);
      const old = raw ? normalizeNote(raw) : undefined;
      const empty = opts.empty ?? !draft.text.trim();
      if (!draft.id || (!old && empty)) return undefined;
      const quotes = draft.quotes ?? old?.quotes ?? [];
      if (old?.deleted) {
        if (empty) return undefined; // nothing typed: nothing to rescue
        const now = Date.now(); const id = crypto.randomUUID();
        const recovered: Note = { id, title: `Recovered: ${draft.title || old.title || "Untitled note"}`, doc: draft.doc, text: draft.text, pinned: false, docId: "", tags: old.tags, quotes, created: now, updatedAt: now, deleted: false };
        await d.notes.put(recovered); await queue(d, "notes", id);
        return recovered;
      }
      if (old && opts.expectedDoc !== undefined && JSON.stringify(old.doc) !== JSON.stringify(opts.expectedDoc) && JSON.stringify(old.doc) !== JSON.stringify(draft.doc)) {
        // An open editor may be older than a just-pulled cloud version. Preserve its draft as a
        // separate note instead of allowing a current server revision to mask this content conflict.
        const now = Date.now(); const id = crypto.randomUUID();
        const recovered: Note = { ...old, ...draft, id, title: `Recovered: ${draft.title || "Untitled note"}`, docId: "", quotes, created: now, updatedAt: now, deleted: false };
        await d.notes.put(recovered); await queue(d, "notes", id);
        return recovered;
      }
      if (old && old.title === draft.title && old.text === draft.text && JSON.stringify(old.doc) === JSON.stringify(draft.doc) && JSON.stringify(old.quotes) === JSON.stringify(quotes)) return old;
      const now = stamp(old?.updatedAt);
      if (old) await keepRevision(d, "notes", old, "edit");
      const next: Note = { ...old, id: draft.id, title: draft.title, doc: draft.doc, text: draft.text, pinned: old?.pinned ?? false, docId: old?.docId ?? draft.docId ?? "", tags: old?.tags ?? [], quotes, created: old?.created || now, updatedAt: now, deleted: false };
      await d.notes.put(next);
      await queue(d, "notes", next.id);
      return next;
    }),
  );
}

/** The stored note goes into its history now, whenever the last version was: an AI's words are about to take its place. */
export function keepNoteVersion(id: string): Promise<void> {
  return write((d) => d.transaction("rw", d.notes, d.revisions, async () => {
    const row = await d.notes.get(id);
    if (row && !row.deleted) await keepRevision(d, "notes", row, "ai");
  }));
}

async function patchNote(id: string, patch: Partial<Note>, opts: { deleted?: boolean } = {}): Promise<Note | undefined> {
  return write((d) =>
    d.transaction("rw", d.notes, d.outbox, async () => {
      const raw = await d.notes.get(id);
      const old = raw ? normalizeNote(raw) : undefined;
      if (!old || old.deleted !== !!opts.deleted) return undefined;
      const next = { ...old, ...patch, id, updatedAt: stamp(old.updatedAt) };
      if (patch.deleted && old.docId) retiredNotepads.add(old.docId);
      await d.notes.put(next);
      await queue(d, "notes", id);
      return next;
    }),
  );
}

export const pinNote = (id: string, pinned: boolean) => patchNote(id, { pinned });
/** Soft delete. The content is kept on this device so restoreNote can undo it. */
export const removeNote = async (id: string): Promise<void> => { await patchNote(id, { deleted: true }); };
/** Undo for removeNote. */
export const restoreNote = (id: string) => patchNote(id, { deleted: false }, { deleted: true });

/**
 * Merges rows into the current database: a row is written when it is new or its updatedAt is newer.
 * Written rows keep their updatedAt and are queued for sync. Used by the importers. Counts only live rows.
 */
export interface Merged {
  docs: number; highlights: number; notes: number;
  /** Items the file has that are in Trash here, and so stayed there. */
  inTrash?: number;
  /** The file's settings, when its look differs from one the person chose here. */
  look?: Settings;
}
/** The row here that a file's row is weighed against. A marker is no rival: what the file holds takes its place. */
function givingWay<T extends { updatedAt: number }>(x: { updatedAt: number }, old: T | undefined): T | undefined {
  if (!old || !isGone(old)) return old;
  x.updatedAt = Math.max(x.updatedAt, old.updatedAt + 1);
  return undefined;
}

export function mergeRows(input: { docs: Doc[]; highlights: Highlight[]; positions: Position[]; settings: Settings | null; folders?: Folder[]; notes?: Note[]; revisions?: Revision[] } & { [T in StudyTable]?: StudyRows[T][] }): Promise<Merged> {
  return write((d) =>
    d.transaction("rw", [d.docs, d.contents, d.folders, d.highlights, d.positions, d.settings, d.notes, d.outbox, d.meta, d.revisions, ...STUDY_TABLES.map((t) => d[t])], async () => {
      let docs = 0, highlights = 0, notes = 0, inTrash = 0, docChanged = false, look: Settings | undefined;
      for (const raw of input.folders || []) {
        const x = normalizeFolder(raw);
        if (!x.id) continue;
        const old = await d.folders.get(x.id);
        if (old && old.updatedAt >= x.updatedAt) continue;
        await d.folders.put(x);
        await queue(d, "folders", x.id);
      }
      for (const raw of input.docs) {
        const x = normalizeDoc(raw);
        delete x.apart; // a file holds whole items; only this device's own rows point to a text kept apart
        if (!x.id || isGone(x)) continue;
        let old = await d.docs.get(x.id);
        if (old && isGone(old)) { x.updatedAt = Math.max(x.updatedAt, old.updatedAt + 1); old = undefined; }
        if (old && old.updatedAt >= x.updatedAt) {
          if (old.deleted && !x.deleted) inTrash++;
          continue;
        }
        if (old) await d.meta.delete(grantKey(x.id));
        await putDoc(d, withReading(old ? keepUnsaid("docs", x, old, raw) : x, await d.positions.get(x.id)));
        await queue(d, "docs", x.id);
        docChanged = true;
        if (!x.deleted) docs++;
      }
      if (docChanged) await bumpDocsRev(d);
      for (const raw of input.highlights) {
        const x = normalizeHighlight(raw);
        if (!x.id || !x.docId || isGone(x)) continue;
        const old = givingWay(x, await d.highlights.get(x.id));
        if (old && old.updatedAt >= x.updatedAt) continue;
        await d.highlights.put(old ? keepUnsaid("highlights", x, old, raw) : x);
        await queue(d, "highlights", x.id);
        if (!x.deleted) highlights++;
      }
      for (const raw of input.positions) {
        const x = normalizePosition(raw);
        if (!x.docId || isGone(x)) continue;
        const old = givingWay(x, await d.positions.get(x.docId));
        if (old && old.updatedAt >= x.updatedAt) continue;
        await d.positions.put(x);
        await queue(d, "positions", x.docId);
        await showReading(d, x);
      }
      if (input.settings) {
        const x = mergeSettings(DEFAULT_SETTINGS, input.settings);
        const old = await d.settings.get("me");
        const here = mergeSettings(DEFAULT_SETTINGS, old);
        // The time of a row says nothing here: a browser that was only just set up would always be the newer one.
        const { updatedAt: _, ...file } = x, { updatedAt: __, ...mine } = here, { updatedAt: ___, ...usual } = DEFAULT_SETTINGS;
        const back = bringBack(mine, file, usual);
        if (!old || !same(back.value, mine)) {
          const updatedAt = same(back.value, file) ? Math.max(x.updatedAt, here.updatedAt) : stamp(old?.updatedAt);
          await clearGrants(d);
          await d.settings.put({ ...(back.value as Omit<Settings, "updatedAt">), updatedAt, key: "me" });
          await queue(d, "settings", "me");
        }
        const { ai: _a, ...fileLook } = ownOf(x), { ai: _b, ...hereLook } = ownOf(here), { ai: _c, ...usualLook } = ownOf(DEFAULT_SETTINGS);
        if (bringBack(hereLook, fileLook, usualLook).differs) look = x;
      }
      for (const raw of input.notes || []) {
        const x = normalizeNote(raw);
        if (!x.id || isGone(x)) continue;
        const old = givingWay(x, await d.notes.get(x.id));
        if (old && old.updatedAt >= x.updatedAt) continue;
        if (old) await keepRevision(d, "notes", old, "restore");
        await d.notes.put(x);
        await queue(d, "notes", x.id);
        if (!x.deleted) notes++;
      }
      for (const table of STUDY_TABLES) {
        for (const raw of input[table] || []) {
          const x = normalizeStudy(table, raw) as { id: string; updatedAt: number };
          if (!x.id || isGone(x)) continue;
          const old = givingWay(x, await d[table].get(x.id));
          if (old && old.updatedAt >= x.updatedAt) continue;
          if (table === "kept" && x.id === sharedId("privacy")) await clearGrants(d);
          await (d[table] as { put(row: unknown): Promise<unknown> }).put(x);
          await queue(d, table, x.id);
        }
      }
      for (const revision of input.revisions || []) if (!await d.revisions.get(revision.id)) await d.revisions.put(revision);
      return { docs, highlights, notes, ...(inTrash ? { inTrash } : {}), ...(look ? { look } : {}) };
    }),
  );
}
