// Flashcards, actions, sessions, bookmarks, presets and kept results.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "./db";
import { exportAll, importAll } from "./exporter";
import { daysLater } from "./recall";
import { docFolders, removeDoc, saveDoc, setSettings, getSettings } from "./repo";
import { restoreSnapshot, snapshotLibrary } from "./recovery";
import { restoreFromTrash } from "./trash";
import {
  addBookmark, addCard, addCards, addFeed, addTask, cardsFor, dueCards, filesSize, getFile, getKept, gradeCard, keep, listBookmarks, listCards, listFeeds, listKept, listPresets, listSessions, listTasks,
  putFile, removeCard, removeFeed, removeFile, removeKept, removePreset, savePreset, saveSession, undoGrade, updateCard, updateTask,
} from "./study";

beforeEach(() => setCurrentUser(`study-${crypto.randomUUID()}`));
const now = new Date(2026, 2, 10, 12).getTime(), DAY = 86_400_000;
const book = (id: string) => saveDoc({ id, kind: "book", title: id, author: "", siteName: "", url: "", sourceKey: `t:${id}`, html: "", text: id, words: 1, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test" });
const queued = async () => (await db().outbox.toArray()).map((e) => e.key).sort();

describe("flashcards", () => {
  it("asks a new card tomorrow, then later and later", async () => {
    const c = await addCard({ front: "Capital of France?", back: "Paris" });
    expect(c).toMatchObject({ kind: "basic", source: "me", step: 0, reviews: 0, deleted: false });
    expect(await dueCards()).toEqual([]);
    const [d] = await addCards([{ front: "Q", back: "A" }], now);
    expect(d.due).toBe(daysLater(now, 1));
    expect((await dueCards(now + 2 * DAY)).map((x) => x.id)).toContain(d.id);
    const r = (await gradeCard(d.id, "good", now + DAY))!;
    expect(r.after).toMatchObject({ step: 1, reviews: 1, right: 1, due: daysLater(now + DAY, 3) });
    expect((await listCards()).find((x) => x.id === d.id)).toEqual(r.after);
    await undoGrade(r.before);
    expect((await listCards()).find((x) => x.id === d.id)).toMatchObject({ step: 0, reviews: 0, history: [] });
    expect(await queued()).toEqual([`cards:${c.id}`, `cards:${d.id}`].sort());
  });

  it("hides cards and actions of an item in Trash, and removed or paused ones", async () => {
    await book("b1"); await book("b2");
    const a = await addCard({ front: "1", back: "", docId: "b1", highlightId: "h1", due: 1 }), b = await addCard({ front: "2", back: "", docId: "b2", due: 2 }), loose = await addCard({ front: "3", back: "", due: 3 });
    await addTask({ text: "Do it", docId: "b1" });
    expect((await dueCards(now)).map((c) => c.id)).toEqual([a.id, b.id, loose.id]);
    expect((await cardsFor("h1")).map((c) => c.id)).toEqual([a.id]);
    await removeDoc("b1");
    expect((await dueCards(now)).map((c) => c.id)).toEqual([b.id, loose.id]);
    expect(await listTasks()).toEqual([]);
    expect((await listCards("b1")).map((c) => c.id)).toEqual([a.id]); // still there when asked for by item
    await updateCard(b.id, { suspended: true });
    await removeCard(loose.id);
    expect(await dueCards(now)).toEqual([]);
    expect((await listCards()).map((c) => c.id)).toEqual([b.id]);
    expect((await db().cards.get(loose.id))!.deleted).toBe(true); // soft: the other devices must hear about it
    await expect(removeCard("nothing")).resolves.toBeUndefined();
    expect(await gradeCard("nothing", "good")).toBeUndefined();
  });

  it("hides the cards and actions of an item in Trash, and keeps those of an item too large to sync", async () => {
    await book("here"); await book("binned");
    await addCards(["here", "binned", "elsewhere", ""].map((docId) => ({ front: docId || "loose", back: "", docId })));
    await removeCard((await addCard({ front: "removed", back: "", docId: "here" })).id);
    for (const docId of ["here", "binned", "elsewhere", ""]) await addTask({ text: docId || "loose", docId });
    const shown = async () => {
      const cards = (await listCards()).map((c) => c.front).sort();
      expect((await listTasks()).map((t) => t.text).sort()).toEqual(cards);
      return cards;
    };
    expect(await shown()).toEqual(["binned", "elsewhere", "here", "loose"]);
    await removeDoc("binned");
    expect(await shown()).toEqual(["elsewhere", "here", "loose"]);
    await restoreFromTrash("docs", "binned");
    expect(await shown()).toEqual(["binned", "elsewhere", "here", "loose"]);
  });

  it("looks through the library once for many lists, and again when an item has changed", async () => {
    await book("one"); await book("two");
    await addCards([{ front: "a", back: "", docId: "one" }, { front: "b", back: "", docId: "two" }]);
    await addTask({ text: "t", docId: "one" });
    const each = vi.spyOn(db().docs, "each");
    await Promise.all([listCards(), listTasks(), listBookmarks(), dueCards(), docFolders()]);
    expect(each.mock.calls.length).toBeLessThanOrEqual(1);
    await listCards();
    expect(each.mock.calls.length).toBeLessThanOrEqual(1);
    await removeDoc("two");
    expect((await listCards()).map((c) => c.front)).toEqual(["a"]);
    expect((await docFolders()).map((x) => x.id)).not.toContain("two");
    expect(each.mock.calls.length).toBeLessThanOrEqual(2);
    each.mockRestore();
  });

  it("cleans what it is given", async () => {
    const c = await addCard({ front: "x", back: "y", kind: "nonsense" as never, step: 99, history: [{ at: 1, grade: "good" }, { at: 2, grade: "nope" as never }] });
    expect(c).toMatchObject({ kind: "basic", step: 20, history: [{ at: 1, grade: "good" }] });
  });
});

describe("actions, sessions, bookmarks and sources", () => {
  it("lists open actions first, by date", async () => {
    const later = await addTask({ text: "later", due: 20 }), soon = await addTask({ text: "soon", due: 10 }), any = await addTask({ text: "any time" });
    await updateTask(soon.id, { done: true, doneAt: 5 });
    expect((await listTasks()).map((t) => t.text)).toEqual(["later", "any time", "soon"]);
    expect(await addTask({ text: "Walk", repeat: "daily", remind: "25:99", log: [3, NaN] as never })).toMatchObject({ repeat: "daily", remind: "", log: [3] });
    expect(later.created).toBeGreaterThan(0); expect(any.due).toBe(0);
  });

  it("adds to a session as it goes on", async () => {
    await saveSession({ id: "s1", docId: "b", start: now, end: now + 1000, ms: 1000, words: 4 });
    await saveSession({ id: "s1", end: now + 5000, ms: 4000, words: 15, understood: 9 });
    await saveSession({ id: "s0", start: now - DAY, ms: 10 });
    expect(await listSessions(now - 5)).toMatchObject([{ id: "s1", docId: "b", start: now, ms: 4000, words: 15, understood: 5 }]);
    expect((await listSessions()).map((s) => s.id)).toEqual(["s0", "s1"]);
  });

  it("keeps bookmarks in reading order and follows a source once", async () => {
    await addBookmark({ docId: "b", offset: 90, snippet: "ninety" }); await addBookmark({ docId: "b", offset: 5, snippet: "five" }); await addBookmark({ docId: "c", offset: 1, snippet: "other" });
    expect((await listBookmarks("b")).map((b) => b.snippet)).toEqual(["five", "ninety"]);
    const f = await addFeed({ url: "https://example.com/feed", kind: "rss", title: "One" });
    await removeFeed(f.id);
    expect(await listFeeds()).toEqual([]);
    const again = await addFeed({ url: "https://example.com/feed", kind: "rss", title: "Two" });
    expect(again.id).toBe(f.id);
    expect((await listFeeds()).map((x) => x.title)).toEqual(["Two"]);
  });
});

describe("presets, kept results and files", () => {
  it("saves a preset with safe values", async () => {
    const p = await savePreset({ name: "Evening", start: "listen", modes: { spotlight: true, wpm: 5000 } as never, minutes: 10 });
    expect(p).toMatchObject({ name: "Evening", start: "listen", minutes: 10, comfort: null, modes: { guide: "off", spotlight: true, wpm: 900 } });
    await savePreset({ id: p.id, name: "Late evening" });
    expect((await listPresets()).map((x) => [x.name, x.start])).toEqual([["Late evening", "listen"]]);
    await removePreset(p.id);
    expect(await listPresets()).toEqual([]);
  });

  it("keeps one result per question", async () => {
    await keep("b", "digest", "0", { text: "first" }, "model");
    const second = await keep("b", "digest", "0", { text: "second" });
    expect(await getKept<{ text: string }>("b", "digest", "0")).toMatchObject({ data: { text: "second" }, by: "" });
    expect(await listKept("b", "digest")).toEqual([second]);
    await removeKept(second.id);
    expect(await getKept("b", "digest", "0")).toBeUndefined();
  });

  it("keeps original files on this device only", async () => {
    await putFile({ docId: "b", name: "book.epub", type: "application/epub+zip", blob: new Blob(["12345"]) });
    expect(await getFile("b")).toMatchObject({ name: "book.epub", size: 5 });
    expect(await filesSize()).toEqual({ files: 1, bytes: 5 });
    expect(await queued()).toEqual([]);
    expect(JSON.parse(await (await exportAll()).text())).not.toHaveProperty("files");
    await removeFile("b");
    expect(await getFile("b")).toBeUndefined();
  });
});

describe("what goes with the library", () => {
  it("backs up and brings back everything for learning", async () => {
    await book("b");
    const card = await addCard({ front: "Q", back: "A", docId: "b" });
    const task = await addTask({ text: "Do it", docId: "b" });
    await saveSession({ id: "s", start: 5, ms: 6 }); await addBookmark({ docId: "b", offset: 1, snippet: "x" }); await savePreset({ name: "Mine" }); await keep("b", "digest", "", "short");
    await setSettings({ goal: { minutes: 25 }, needs: ["focus"], setupAt: 9, meanings: { yellow: { label: "Quotes", does: "none" } } });
    const file = new File([await (await exportAll()).text()], "b.json");
    setCurrentUser(`study-${crypto.randomUUID()}`);
    expect(await importAll(file)).toMatchObject({ docs: 1 });
    expect(await listCards()).toEqual([card]);
    expect(await listTasks()).toEqual([task]);
    expect((await listSessions()).length + (await listBookmarks()).length + (await listPresets()).length + (await listKept("b")).length).toBe(4);
    expect(await getSettings()).toMatchObject({ goal: { minutes: 25 }, needs: ["focus"], setupAt: 9, meanings: { yellow: { label: "Quotes", does: "none" } } });
    const broken = JSON.parse(await file.text());
    delete broken.integrity; broken.cards = [{ front: "no id" }];
    await expect(importAll(new File([JSON.stringify(broken)], "b.json"))).rejects.toThrow("invalid cards");
  });

  it("puts cards and actions back with a snapshot, and leaves the reading history alone", async () => {
    const kept = await addCard({ front: "Kept", back: "" });
    await snapshotLibrary(true);
    const [snap] = await db().snapshots.toArray();
    await updateCard(kept.id, { front: "Changed" });
    const added = await addTask({ text: "Added since" });
    await saveSession({ id: "s", start: 5, ms: 6 });
    expect(await restoreSnapshot(snap.id)).toEqual({ restored: 0, trashed: 0 }); // items, notes and highlights only
    expect((await listCards()).map((c) => c.front)).toEqual(["Kept"]);
    expect((await db().tasks.get(added.id))!.deleted).toBe(true);
    expect(await listSessions()).toHaveLength(1);
    // A snapshot from before cards existed says nothing about them.
    const old = JSON.parse(snap.json);
    delete old.integrity; for (const t of ["cards", "tasks", "sessions", "bookmarks", "feeds", "presets", "kept"]) delete old[t];
    await db().snapshots.put({ id: "old", createdAt: 1, json: JSON.stringify(old) });
    await restoreSnapshot("old");
    expect(await listCards()).toHaveLength(1);
  });

  it("shares what you decided about your reading, not how this screen looks", async () => {
    await setSettings({ size: 22 });
    expect(await queued()).toEqual(["settings:me"]);
    await setSettings({ goal: { minutes: 40 }, size: 23 });
    // Each choice travels by itself, so one made here can't take back another one made elsewhere.
    expect(await queued()).toEqual(["kept:library:settings:goal", "settings:me"]);
    const row = (await db().kept.get("library:settings:goal"))!;
    expect(row).toMatchObject({ kind: "settings", key: "goal", data: { minutes: 40 } });
    // The row from another device wins over this device's own copy.
    await db().kept.put({ ...row, data: { minutes: 5 } });
    expect(await getSettings()).toMatchObject({ goal: { minutes: 5 }, size: 23 });
    // Saying the same thing again sends nothing.
    await db().outbox.clear();
    await setSettings({ goal: { minutes: 5 } });
    expect(await queued()).toEqual([]);
    // Nor does a shared choice make this screen's own row newer.
    const own = (await db().settings.get("me"))!.updatedAt;
    await setSettings({ goal: { minutes: 7 } });
    expect(await queued()).toEqual(["kept:library:settings:goal"]);
    expect((await db().settings.get("me"))!.updatedAt).toBe(own);
  });

  it("takes what the AI may see to every device, but not whether this one uses it", async () => {
    await setSettings({ ai: { ...(await getSettings()).ai, share: "passage", enabled: false, model: "deeper" } });
    expect((await db().kept.get("library:settings:privacy"))!.data).toEqual({ share: "passage", sort: false });
    // Another device: its own settings row doesn't exist yet, the shared row has come.
    await db().settings.clear();
    expect((await getSettings()).ai).toMatchObject({ share: "passage", enabled: true, model: "quick" });
  });

  it("goes on sorting with AI for someone whose settings are from before that was a choice, and for nobody else", async () => {
    expect((await getSettings()).ai.sort).toBe(false);
    const { sort: _, ...before } = (await getSettings()).ai;
    await db().settings.put({ ...(await getSettings()), ai: before as never, key: "me" });
    expect((await getSettings()).ai.sort).toBe(true);
    await setSettings({ ai: { ...(await getSettings()).ai, sort: false } });
    expect((await getSettings()).ai.sort).toBe(false);
  });
});
