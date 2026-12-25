// A library made by the version before flashcards, presets and separate long texts opens with everything in
// place: items, highlights, notes, places, history, snapshots and what was still waiting to sync.
import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it } from "vitest";
import { db, setCurrentUser, STUDY_TABLES } from "./db";
import { APART_FROM, moveLongTexts } from "./content";
import { getDoc, getNote, getPosition, getSettings, listDocs, listHighlights, searchAll, setPosition, updateDoc } from "./repo";
import { restoreSnapshot } from "./recovery";

afterEach(() => setCurrentUser(null));
const text = "Once upon a time. ".repeat(APART_FROM / 10);
const doc = (id: string, over = {}) => ({
  id, kind: "book", title: id, author: "", siteName: "", url: "", sourceKey: "t:" + id, html: "<p>Hello there.</p>", text: "Hello there.", words: 2, leadImage: "", published: "", summary: "", genre: "", tags: ["x"],
  userSet: {}, previewOnly: false, folderId: "f", extractor: "test", addedAt: 5, openedAt: 6, progress: 0.4, done: false, updatedAt: 7, deleted: false, ...over,
});
const highlight = { id: "h", docId: "long", color: "pink", note: "why?", start: 5, end: 9, text: "upon", prefix: "Once ", suffix: " a time", created: 3, updatedAt: 4, deleted: false };
const note = { id: "n", title: "Note", doc: { type: "doc", content: [] }, text: "words", pinned: false, docId: "", tags: [], quotes: ["h"], created: 1, updatedAt: 2, deleted: false };

/** The database exactly as version 6 had it. */
async function oldLibrary(id: string, colors: string[]) {
  const old = new Dexie(`reader-${id}`);
  old.version(6).stores({
    docs: "id, sourceKey, updatedAt, addedAt", highlights: "id, docId, updatedAt", positions: "docId, updatedAt", settings: "key", outbox: "key, table", meta: "key", folders: "id, parentId, updatedAt",
    notes: "id, updatedAt, docId", revisions: "id, [table+rowId], savedAt", snapshots: "id, createdAt", dictations: "id, noteId, createdAt",
  });
  await old.table("docs").bulkPut([doc("short"), doc("long", { html: `<p>${text}</p>`, text }), doc("gone", { deleted: true })]);
  await old.table("highlights").put(highlight);
  await old.table("notes").put(note);
  await old.table("positions").put({ docId: "long", offset: 1200, snippet: "Once", updatedAt: 8 });
  await old.table("settings").put({ key: "me", mode: "dark", size: 22, colors, ai: { enabled: false, engine: "openai", model: "deeper", effort: "auto", country: "IN" }, updatedAt: 9 });
  await old.table("outbox").put({ key: "docs:long", table: "docs", id: "long", v: "1" });
  await old.table("meta").put({ key: "docsRev", value: 3 });
  await old.table("revisions").put({ id: "r", table: "notes", rowId: "n", savedAt: 1, reason: "edit", row: note });
  await old.table("snapshots").put({ id: "s", createdAt: 1, json: JSON.stringify({ app: "paperdesk", version: 1, exportedAt: 1, docs: [doc("short", { title: "Earlier" }), doc("long", { html: `<p>${text}</p>`, text })], highlights: [highlight], notes: [note], folders: [], positions: [] }) });
  old.close();
  setCurrentUser(id);
}

it("opens with every item, highlight, note, place and setting as it was", async () => {
  await oldLibrary(`up-${crypto.randomUUID()}`, ["yellow", "mint", "blue", "pink", "purple"]);
  expect(db().verno === undefined || (await db().open()).verno).toBe(7);
  expect((await listDocs()).map((d) => d.id).sort()).toEqual(["long", "short"]);
  expect(await getDoc("long")).toEqual(doc("long", { html: `<p>${text}</p>`, text }));
  expect(await listHighlights("long")).toEqual([highlight]); // a colour that is no longer in the menu stays
  expect(await getNote("n")).toEqual(note);
  expect(await getPosition("long")).toEqual({ docId: "long", offset: 1200, snippet: "Once", updatedAt: 8 });
  expect((await db().outbox.toArray()).map((e) => e.key)).toEqual(["docs:long"]);
  expect(await db().revisions.count()).toBe(1);
  for (const t of STUDY_TABLES) expect(await db()[t].count()).toBe(0);
  // Settings are kept; the untouched five colours become the six with a meaning, and AI choices stay as they were.
  expect(await getSettings()).toMatchObject({
    mode: "dark", size: 22, colors: ["yellow", "blue", "coral", "mint", "purple", "orange"], ai: { enabled: false, model: "deeper", country: "IN", share: "all" },
    modes: { guide: "off", spotlight: false }, setupAt: 0,
  });
  expect((await searchAll("upon time")).docs.map((d) => d.id)).toEqual(["long"]);
});

it("keeps a colour menu that someone chose, moves a long text over when it is changed, and restores old snapshots", async () => {
  await oldLibrary(`up-${crypto.randomUUID()}`, ["yellow", "lime"]);
  expect((await getSettings()).colors).toEqual(["yellow", "lime"]);
  expect((await db().docs.get("long"))!.apart).toBeUndefined();
  await setPosition({ docId: "long", offset: 1300, snippet: "time", progress: 0.5, updatedAt: 0 });
  expect(await getDoc("long")).toMatchObject({ progress: 0.5, text });
  await updateDoc("long", { title: "Longer" });
  expect((await db().docs.get("long"))!).toMatchObject({ apart: true, html: "", title: "Longer" });
  expect(await getDoc("long")).toMatchObject({ title: "Longer", text, html: `<p>${text}</p>`, progress: 0.5 });
  expect(await restoreSnapshot("s")).toEqual({ restored: 2, trashed: 0 });
  expect(await getDoc("short")).toMatchObject({ title: "Earlier" });
  expect(await getDoc("long")).toMatchObject({ title: "long", text });
});

it("moves the long texts out of the rows later, once, and changes nothing else", async () => {
  await oldLibrary(`up-${crypto.randomUUID()}`, ["yellow"]);
  const whole = async () => Promise.all(["short", "long"].map(getDoc)), before = await whole(), start = Date.now();
  // The first start only notes the time: a tab with the older version may still be open, and it can't read them.
  expect(await moveLongTexts(db(), start)).toBe(0);
  expect(await moveLongTexts(db(), start + 60_000)).toBe(0);
  expect((await db().docs.get("long"))!.apart).toBeUndefined();
  expect(await moveLongTexts(db(), start + 2 * 3_600_000)).toBe(1);
  expect((await db().docs.get("long"))!).toMatchObject({ apart: true, html: "", updatedAt: 7 });
  expect((await db().docs.get("short"))!.apart).toBeUndefined();
  expect(await whole()).toEqual(before);
  expect((await db().outbox.toArray()).map((e) => e.key)).toEqual(["docs:long"]); // only what was waiting already
  expect(await listHighlights("long")).toEqual([highlight]);
  expect(await moveLongTexts(db(), start + 9 * 3_600_000)).toBe(0);
});
