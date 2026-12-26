// What a clash between devices threw away. Sync keeps the whole losing row (revisions, "sync-conflict"); here it
// is held against the row there is today, so that the person reads only what differs and can bring just that back.
import { assertCurrentVersion, db, mapStorageError, notifyLocalWrite, withRoom, type ReaderDB, type Revision, type SyncTable } from "./db";
import { putDoc, wholeDoc } from "./content";
import { normalizeRow } from "./normalizeRow";
import { keepRevision } from "./recovery";
import { bumpDocsRev, queue } from "./repo";
import { HL_COLORS } from "./palette";

export interface Difference { field: string; label: string; value: string }
export interface Clash {
  /** The revision that holds what lost. */
  id: string;
  table: SyncTable;
  rowId: string;
  /** Which item or card it is, in the person's own words. */
  name: string;
  savedAt: number;
  differs: Difference[];
}

/** A part of a row the person wrote or chose: the fields that go together, and how to say its value. */
type Part = { field: string; label: string; keys: string[]; say?: (v: any, row: any, folders: Map<string, string>) => string };
const part = (field: string, label: string, say?: Part["say"], keys: string[] = [field]): Part => ({ field, label, keys, say });
const yes = (v: unknown) => (v ? "Yes" : "No");
const onOff = (v: unknown) => (v ? "On" : "Off");
const list = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : "None");
const day = (v: number) => (v ? new Date(v).toLocaleDateString() : "No date");
const colour = (id: string) => HL_COLORS.find((c) => c.id === id)?.name || id;
const removed = part("deleted", "In Trash", yes);
const tags = part("tags", "Tags", list);

const PARTS: Partial<Record<SyncTable, Part[]>> = {
  docs: [part("title", "Title"), part("author", "Author"), part("summary", "Summary"), part("published", "Date"), part("leadImage", "Cover", () => "The other picture"),
    part("genre", "Genre"), tags, part("done", "Finished", yes), part("noAi", "Keep away from AI", onOff),
    part("folderId", "Folder", (v, _, folders) => folders.get(v) || "No folder"), part("text", "Text", undefined, ["html", "text", "words"]), removed],
  highlights: [part("note", "Remark"), part("color", "Colour", colour), tags, removed],
  cards: [part("front", "Question"), part("back", "Answer"), part("suspended", "Paused", yes), removed],
  tasks: [part("text", "Action"), part("done", "Done", yes, ["done", "doneAt"]), part("due", "Due", day), part("repeat", "Repeats", (v) => v || "Never"), part("remind", "Reminder", (v) => v || "None"), removed],
  notes: [part("title", "Title"), part("text", "Text", undefined, ["doc", "text", "quotes"]), tags, part("pinned", "Pinned", yes), removed],
  folders: [part("name", "Name"), part("parentId", "Inside", (v, _, folders) => folders.get(v) || "The library"), removed],
  presets: [part("name", "Name"), part("note", "When to use it"), part("start", "How it reads", () => "The other settings", ["start", "modes", "comfort", "minutes", "questions", "panel"]), removed],
  bookmarks: [part("note", "Remark"), removed],
  feeds: [part("title", "Name"), removed],
};

/** The choices that go with the library (see setSettings): what each is called, and how its value reads. */
const CHOICES: Record<string, { name: string; say: (data: any) => string }> = {
  meanings: { name: "Highlight colours", say: (m) => m?.label || (m?.does && m.does !== "none" ? m.does : "Just the colour") },
  goal: { name: "Daily goal", say: (g) => (g?.minutes ? `${g.minutes} min` : "No goal") },
  recall: { name: "Practice", say: (r) => `${r?.plan === "adaptive" ? "Waits that fit each card" : "Fixed days"}, up to ${r?.perDay} cards, ${r?.questions ? "with" : "without"} questions` },
  needs: { name: "What you find hard", say: list },
  privacy: { name: "What the AI may see", say: (p) => `${{ passage: "The passage", part: "The part you’re on", all: "The whole item" }[p?.share as string] || "The whole item"}${p?.sort ? ", and it may sort new items" : ""}` },
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const short = (s: unknown, n = 160) => { const t = String(s ?? "").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** The row there is today and the one that lost, both in order, with whole texts where the losing one has its own. */
async function both(d: ReaderDB, revision: Revision) {
  const stored = await (d[revision.table] as any).get(revision.rowId);
  if (!stored) return null;
  const lost = normalizeRow(revision.table, revision.row);
  // A losing item without its text had the same text as today's.
  const now = normalizeRow(revision.table, revision.table === "docs" && !lost.apart ? await wholeDoc(d, stored) : stored);
  return { stored, lost, now };
}

/** The parts that differ, each with what the losing row had. */
function compare(table: SyncTable, lost: any, now: any, folders: Map<string, string>): (Difference & { keys: string[] })[] {
  if (table === "kept") {
    const choice = lost.kind === "settings" ? CHOICES[lost.key] : undefined;
    if (!choice) return [];
    if (lost.key !== "meanings") return same(lost.data, now.data) ? [] : [{ field: "data", label: choice.name, value: choice.say(lost.data), keys: ["data"] }];
    // Colour by colour, so that one name comes back without the others.
    const a = (lost.data || {}) as Record<string, unknown>, b = (now.data || {}) as Record<string, unknown>;
    return Object.keys({ ...a, ...b }).filter((c) => !same(a[c], b[c])).map((c) => ({ field: `data.${c}`, label: colour(c), value: a[c] ? choice.say(a[c]) : "As usual", keys: [c] }));
  }
  return (PARTS[table] || []).filter((p) => {
    if (p.field === "text" && table === "docs" && lost.apart) return false;
    return p.keys.some((k) => !same(lost[k], now[k]));
  }).map((p) => ({ field: p.field, label: p.label, keys: p.keys, value: p.say ? p.say(lost[p.field], lost, folders) : short(lost[p.field]) || "Empty" }));
}

async function nameOf(d: ReaderDB, table: SyncTable, row: any): Promise<string> {
  if (table === "kept") return CHOICES[row.key]?.name || "Settings";
  if (table === "highlights") {
    const doc = await d.docs.get(row.docId);
    return `“${short(row.text, 80)}”${doc?.title ? ` in ${doc.title}` : ""}`;
  }
  return short(row.title || row.name || row.front || row.text || row.snippet, 100) || "Untitled";
}

const folderNames = async (d: ReaderDB) => new Map((await d.folders.toArray()).map((f) => [f.id, f.name]));

/** Every clash that still differs from what is here, newest first. */
export async function listClashes(noteId = ""): Promise<Clash[]> {
  const d = db();
  const rows = (await d.revisions.toArray()).filter((r) => r.reason === "sync-conflict" && (!noteId || (r.table === "notes" && r.rowId === noteId))).sort((a, b) => b.savedAt - a.savedAt);
  if (!rows.length) return [];
  const folders = await folderNames(d), out: Clash[] = [], seen = new Set<string>();
  for (const revision of rows) {
    const found = await both(d, revision);
    if (!found) continue;
    const differs = compare(revision.table, found.lost, found.now, folders)
      // Two clashes that lost the very same thing are said once.
      .filter((x) => { const key = `${revision.table}:${revision.rowId}:${x.field}:${x.value}`; if (seen.has(key)) return false; seen.add(key); return true; })
      .map(({ field, label, value }) => ({ field, label, value }));
    if (differs.length) out.push({ id: revision.id, table: revision.table, rowId: revision.rowId, name: await nameOf(d, revision.table, found.now), savedAt: revision.savedAt, differs });
  }
  return out;
}

/** Puts one part of what lost back; everything else stays as it is today, and what is replaced is kept in history. */
export async function bringBack(revisionId: string, field: string): Promise<void> {
  const d = db(); assertCurrentVersion(d);
  try {
    await withRoom(d, async () => {
      const revision = await d.revisions.get(revisionId);
      if (!revision) throw new Error("That version isn't available on this device.");
      const table = d[revision.table] as any;
      await d.transaction("rw", [table, d.docs, d.contents, d.folders, d.revisions, d.outbox, d.meta], async () => {
        const found = await both(d, revision);
        if (!found) return;
        const { stored, lost, now } = found;
        const picked = compare(revision.table, lost, now, new Map()).find((x) => x.field === field);
        if (!picked) return;
        // Only the text itself needs the whole item.
        const base = revision.table === "docs" && field !== "text" ? stored : now;
        const next = { ...base, updatedAt: Math.max(Date.now(), (stored.updatedAt || 0) + 1) };
        if (field.startsWith("data.")) {
          const data = { ...(now.data as Record<string, unknown>) }, c = picked.keys[0], was = (lost.data as Record<string, unknown>)?.[c];
          if (was === undefined) delete data[c]; else data[c] = was;
          next.data = data;
        } else for (const k of picked.keys) next[k] = lost[k];
        await keepRevision(d, revision.table, now, "restore");
        if (revision.table === "docs") await putDoc(d, next);
        else await table.put(next);
        await queue(d, revision.table, revision.rowId);
        if (revision.table === "docs") await bumpDocsRev(d);
      });
    });
  } catch (e) { throw mapStorageError(e); }
  notifyLocalWrite();
}
