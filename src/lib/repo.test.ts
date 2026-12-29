import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { db, dbNameFor, isQuotaError, mapStorageError, onLocalWrite, QUOTA_MESSAGE, setCurrentUser } from "./db";
import {
  DEFAULT_SETTINGS, allHighlights, allWords, docFolders, findBySource, getDoc, getPosition, getSettings, listDocs, listHighlights, listWords,
  createFolder, dropOtherPlace, moveDocs, putHighlight, removeDoc, removeHighlight, saveDoc, searchAll, setPosition, setSettings, updateDoc, type NewDoc,
} from "./repo";
import { restoreSnapshot, snapshotLibrary } from "./recovery";
import { restoreFromTrash } from "./trash";
import { ReaderError, type Highlight } from "./types";

let n = 0;
beforeEach(() => setCurrentUser(`test-${Date.now()}-${n++}`)); // a fresh database per test

function newDoc(over: Partial<NewDoc> = {}): NewDoc {
  return {
    kind: "article", title: "The Quiet Web", author: "Ada Lane", siteName: "Example", url: "https://example.com/quiet",
    sourceKey: "url:example.com/quiet", html: "<p>Small sounds matter.</p>", text: "Small sounds matter.", words: 3,
    leadImage: "", published: "", summary: "", genre: "Reading & Writing", tags: ["reading"], userSet: {}, previewOnly: false,
    extractor: "test", ...over,
  };
}
const hl = (over: Partial<Highlight> = {}): Highlight => ({
  id: crypto.randomUUID(), docId: "d1", color: "yellow", note: "", start: 0, end: 5, text: "Small", prefix: "", suffix: " sounds",
  created: Date.now(), updatedAt: 0, deleted: false, ...over,
});
const outboxKeys = async () => (await db().outbox.toArray()).map((e) => e.key).sort();

describe("docs", () => {
  it("lists only where each item is filed, without removed ones", async () => {
    const a = await saveDoc(newDoc({ sourceKey: "url:a", folderId: "f1" }));
    const b = await saveDoc(newDoc({ sourceKey: "url:b" }));
    const gone = await saveDoc(newDoc({ sourceKey: "url:c" }));
    await removeDoc(gone.id);
    const places = await docFolders();
    expect(places).toHaveLength(2);
    expect(places).toEqual(expect.arrayContaining([{ id: a.id, folderId: "f1" }, { id: b.id, folderId: b.folderId }]));
  });

  it("saves, lists newest first, gets and updates", async () => {
    const a = await saveDoc(newDoc({ title: "A", sourceKey: "url:a" }));
    await new Promise((r) => setTimeout(r, 2));
    const b = await saveDoc(newDoc({ title: "B", sourceKey: "url:b" }));
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).toMatchObject({ progress: 0, done: false, deleted: false, openedAt: 0 });
    expect(a.updatedAt).toBeGreaterThan(0);
    expect((await listDocs()).map((d) => d.title)).toEqual(["B", "A"]);
    expect((await getDoc(a.id))?.title).toBe("A");
    const before = (await getDoc(b.id))!.updatedAt;
    const u = await updateDoc(b.id, { progress: 0.5, done: true, id: "ignored" } as any);
    expect(u).toMatchObject({ id: b.id, progress: 0.5, done: true });
    expect(u.updatedAt).toBeGreaterThan(before);
    expect(await outboxKeys()).toEqual([`docs:${a.id}`, `docs:${b.id}`].sort());
  });

  it("keeps a given id", async () => {
    const d = await saveDoc(newDoc({ id: "my-id" }));
    expect(d.id).toBe("my-id");
    const again = await saveDoc(newDoc({ id: "my-id", title: "Changed" }));
    expect(again.addedAt).toBe(d.addedAt);
    expect((await listDocs()).length).toBe(1);
  });

  it("keeps the optional reading goal", async () => {
    const d = await saveDoc(newDoc());
    await updateDoc(d.id, { goal: "Find the main claim" } as any);
    expect(((await getDoc(d.id)) as any).goal).toBe("Find the main claim");
    expect(((await saveDoc(newDoc({ title: "No goal", sourceKey: "x" }))) as any).goal).toBeUndefined();
  });

  it("updateDoc on a missing or removed item throws", async () => {
    await expect(updateDoc("nope", { title: "x" })).rejects.toThrow(/isn't in your library/);
    const d = await saveDoc(newDoc());
    await removeDoc(d.id);
    await expect(updateDoc(d.id, { title: "x" })).rejects.toThrow();
  });

  it("removes softly: hidden from the library, full text and highlights kept, queued", async () => {
    const d = await saveDoc(newDoc());
    await putHighlight(hl({ docId: d.id }));
    await db().outbox.clear();
    await removeDoc(d.id);
    expect(await getDoc(d.id)).toBeUndefined();
    expect(await listDocs()).toEqual([]);
    expect(await findBySource(d.sourceKey)).toBeUndefined();
    const row = await db().docs.get(d.id);
    expect(row).toMatchObject({ deleted: true, html: "<p>Small sounds matter.</p>", text: "Small sounds matter.", title: "The Quiet Web" });
    expect(row!.updatedAt).toBeGreaterThan(d.updatedAt);
    expect((await listHighlights(d.id)).length).toBe(1);
    expect(await outboxKeys()).toEqual([`docs:${d.id}`]);
    await removeDoc(d.id); // twice is fine
  });

  it("takes a first tag off again on an older highlight, and leaves it when the change says nothing of tags", async () => {
    const d = await saveDoc(newDoc());
    const old = hl({ docId: d.id }); // no list of tags, as the former version stored it
    await putHighlight(old);
    await putHighlight({ ...old, tags: ["exam"] });
    await putHighlight({ ...old, note: "Longer" });
    expect((await listHighlights(d.id))[0].tags).toEqual(["exam"]);
    await putHighlight({ ...old, tags: undefined }); // what Undo hands over
    expect((await listHighlights(d.id))[0].tags).toEqual([]);
  });

  it("revives a removed item with the same sourceKey: same id, highlights and progress back", async () => {
    const d = await saveDoc(newDoc());
    await updateDoc(d.id, { progress: 0.4 });
    await putHighlight(hl({ docId: d.id, note: "keep me" }));
    await removeDoc(d.id);
    const back = await saveDoc(newDoc({ html: "<p>New copy</p>", text: "New copy" }));
    expect(back.id).toBe(d.id);
    expect(back).toMatchObject({ deleted: false, progress: 0.4, text: "New copy" });
    expect(back.addedAt).toBeGreaterThanOrEqual(d.addedAt);
    expect((await listHighlights(back.id))[0].note).toBe("keep me");
    expect((await listDocs()).length).toBe(1);
  });

  it("findBySource finds live items only", async () => {
    const d = await saveDoc(newDoc());
    expect((await findBySource("url:example.com/quiet"))?.id).toBe(d.id);
    expect(await findBySource("url:other")).toBeUndefined();
    expect(await findBySource("")).toBeUndefined();
  });
});

describe("highlights and positions", () => {
  it("adds, updates, lists in text order, removes softly", async () => {
    const a = hl({ start: 20, end: 25, color: "green" });
    const b = hl({ start: 2, end: 6 });
    await putHighlight(a);
    await putHighlight(b);
    expect((await listHighlights("d1")).map((h) => h.id)).toEqual([b.id, a.id]);
    expect((await db().highlights.get(a.id))!.color).toBe("mint"); // old name
    await putHighlight({ ...a, note: "A note" });
    const got = await db().highlights.get(a.id);
    expect(got!.note).toBe("A note");
    expect(got!.created).toBe(a.created);
    await removeHighlight(a.id);
    expect((await listHighlights("d1")).map((h) => h.id)).toEqual([b.id]);
    expect((await allHighlights()).map((h) => h.id)).toEqual([b.id]);
    expect((await db().highlights.get(a.id))!.deleted).toBe(true);
    expect(await outboxKeys()).toEqual([`highlights:${a.id}`, `highlights:${b.id}`].sort());
  });

  it("re-putting a removed highlight brings it back", async () => {
    const a = hl();
    await putHighlight(a);
    await removeHighlight(a.id);
    await putHighlight(a);
    expect((await listHighlights("d1")).length).toBe(1);
  });

  it("saves the reading position", async () => {
    expect(await getPosition("d1")).toBeUndefined();
    await setPosition({ docId: "d1", offset: 120.6, snippet: "next words", updatedAt: 0 });
    const p = await getPosition("d1");
    expect(p).toMatchObject({ docId: "d1", offset: 121, snippet: "next words" });
    expect(p!.updatedAt).toBeGreaterThan(0);
    expect(await outboxKeys()).toEqual(["positions:d1"]);
  });
});

describe("an item marked as not started", () => {
  it("begins at its beginning again, and keeps no place from elsewhere", async () => {
    const d = await saveDoc(newDoc({ title: "A long book" }));
    await setPosition({ docId: d.id, offset: 9000, snippet: "far on", progress: 0.99, updatedAt: 0, other: { offset: 20000, snippet: "further", progress: 1, updatedAt: 1, by: "phone" } });
    await updateDoc(d.id, { done: false, progress: 0 });
    const row = await db().positions.get(d.id);
    expect(row).toMatchObject({ offset: 9000, snippet: "far on", progress: 0, restart: true });
    expect(row?.other).toBeUndefined();
    await setPosition({ docId: d.id, offset: 40, snippet: "again", progress: 0, updatedAt: 0 });
    expect((await db().positions.get(d.id))?.restart).toBeUndefined();
  });
});

describe("the further place kept beside a position", () => {
  const other = { offset: 9000, snippet: "far on", progress: 0.9, updatedAt: 1, by: "phone" };
  it("goes once this place has reached it, or when someone stays here", async () => {
    await setPosition({ docId: "d1", offset: 2000, snippet: "here", updatedAt: 0, other });
    expect((await getPosition("d1"))!.other).toMatchObject({ offset: 9000 });
    await dropOtherPlace("d1");
    expect((await getPosition("d1"))!.other).toBeUndefined();
    await setPosition({ docId: "d1", offset: 8500, snippet: "nearly", updatedAt: 0, other });
    expect((await getPosition("d1"))!.other).toBeUndefined();
  });
});

describe("saved words", () => {
  const lookup = { meaning: "A quiet noise.", sentence: "Small sounds matter." };

  it("keeps the meaning, and keeps words and highlights in separate lists", async () => {
    const doc = await saveDoc(newDoc());
    const late = hl({ docId: doc.id, start: 30, end: 36, text: "sounds", lookup, created: 1 });
    const early = hl({ docId: doc.id, start: 3, end: 8, text: "Small", lookup, created: 2 });
    const other = hl({ docId: "d2", text: "Small", lookup, created: 3 });
    const mark = hl({ docId: doc.id, start: 10, end: 15, text: "Small", created: 4 });
    for (const h of [late, early, other, mark]) await putHighlight(h);
    expect((await listWords(doc.id)).map((h) => h.id)).toEqual([early.id, late.id]);
    expect((await listWords(doc.id))[0].lookup).toEqual(lookup);
    expect((await allWords()).map((h) => h.id)).toEqual([other.id, early.id, late.id]);
    expect((await listHighlights(doc.id)).map((h) => h.id)).toEqual([mark.id]);
    expect((await allHighlights()).map((h) => h.id)).toEqual([mark.id]);
    expect((await searchAll("small")).highlights.map((h) => h.id)).toEqual([mark.id]);
    expect(await db().highlights.get(mark.id)).not.toHaveProperty("lookup");
  });

  it("stores only text in the meaning and sentence", async () => {
    const odd = hl({ lookup: { meaning: 5, sentence: "Kept.", extra: "dropped" } as any });
    await putHighlight(odd);
    expect((await listWords("d1"))[0].lookup).toEqual({ meaning: "", sentence: "Kept." });
  });

  it("brings a removed word back from Trash with its meaning", async () => {
    const word = hl({ lookup });
    await putHighlight(word);
    await removeHighlight(word.id);
    expect(await listWords("d1")).toEqual([]);
    expect(await allWords()).toEqual([]);
    await restoreFromTrash("highlights", word.id);
    expect((await listWords("d1"))[0]).toMatchObject({ id: word.id, lookup });
  });

  it("comes back with its meaning when a recovery snapshot is restored", async () => {
    const word = hl({ lookup });
    await putHighlight(word);
    expect((await snapshotLibrary(true)).saved).toBe(true);
    const [snapshot] = await db().snapshots.toArray();
    await putHighlight({ ...word, lookup: { ...lookup, meaning: "Changed" } });
    await restoreSnapshot(snapshot.id);
    expect((await listWords("d1"))[0]).toMatchObject({ id: word.id, lookup });
  });
});

describe("settings", () => {
  it("defaults when nothing is saved", async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("starts with the six highlight colours that have a meaning", async () => {
    const s = await getSettings();
    expect(s.colors).toEqual(["yellow", "blue", "coral", "mint", "purple", "orange"]);
    expect(s.colors.map((c) => s.meanings[c].does)).toEqual(["important", "new", "confusing", "action", "idea", "word"]);
  });

  it("merges patches, nested page colours and fonts one field at a time", async () => {
    const s1 = await setSettings({ mode: "dark", size: 21 });
    expect(s1).toMatchObject({ mode: "dark", size: 21, leading: "normal" });
    const s2 = await setSettings({ tones: { pocket: { dark: "gray" } } as any, font: { studio: "fraunces" } as any });
    expect(s2.mode).toBe("dark");
    expect(s2.tones.pocket).toEqual({ light: "white", dark: "gray", eyesafe: "amber" });
    expect(s2.tones.studio).toEqual(DEFAULT_SETTINGS.tones.studio);
    expect(s2.font).toEqual({ pocket: "spectral", studio: "fraunces" });
    expect(s2.updatedAt).toBeGreaterThan(s1.updatedAt);
    expect(await getSettings()).toEqual(s2);
    expect(await outboxKeys()).toEqual(["settings:me"]);
  });

  it("rejects bad values and cleans the colour list", async () => {
    const s = await setSettings({ mode: "neon" as any, size: 400, colors: ["green", "mint", "bogus", "coral", "yellow", "blue", "pink", "lime", "teal"] });
    expect(s.mode).toBe("light");
    expect(s.size).toBe(19);
    expect(s.colors).toEqual(["mint", "coral", "yellow", "blue", "pink", "lime"]);
  });
});

describe("one library per person", () => {
  it("keeps each person's data in their own database", async () => {
    setCurrentUser("owner");
    const mine = await saveDoc(newDoc({ title: "Owner's" }));
    await setSettings({ mode: "dark" });
    expect(db().name).toBe("reader-owner");
    setCurrentUser("sister");
    expect(db().name).toBe("reader-sister");
    expect(await listDocs()).toEqual([]);
    expect(await getDoc(mine.id)).toBeUndefined();
    expect((await getSettings()).mode).toBe("light");
    expect((await searchAll("owner")).docs).toEqual([]);
    await saveDoc(newDoc({ title: "Sister's" }));
    setCurrentUser("owner");
    expect((await listDocs()).map((d) => d.title)).toEqual(["Owner's"]);
    setCurrentUser(null);
    expect(db().name).toBe("reader-local");
    expect(dbNameFor(null)).toBe("reader-local");
    expect(await listDocs()).toEqual([]);
  });


});

describe("searchAll", () => {
  it("finds docs by title, author and text, and highlights by text and note, ignoring case", async () => {
    const a = await saveDoc(newDoc({ title: "Gardens of Stone", author: "Mira Holt", text: "Moss grows slowly on the north side.", sourceKey: "a" }));
    const b = await saveDoc(newDoc({ title: "On Moss", author: "Kit Reyes", text: "Nothing about stones here.", sourceKey: "b" }));
    await putHighlight(hl({ docId: a.id, text: "Moss grows slowly", note: "" }));
    await putHighlight(hl({ docId: b.id, text: "Nothing about", note: "Compare with the GARDEN essay" }));
    expect((await searchAll("MIRA")).docs.map((d) => d.id)).toEqual([a.id]);
    expect((await searchAll("north side")).docs.map((d) => d.id)).toEqual([a.id]);
    const moss = await searchAll("moss");
    expect(moss.docs.map((d) => d.id)).toEqual([b.id, a.id]); // title match first
    expect(moss.docs[0].html).toBe("");
    expect(moss.highlights.map((h) => h.docId)).toEqual([a.id]);
    expect((await searchAll("garden")).highlights.map((h) => h.docId)).toEqual([b.id]);
    expect(await searchAll("   ")).toEqual({ docs: [], highlights: [], notes: [] });
    expect((await searchAll("zebra")).docs).toEqual([]);
  });

  it("sees changes since the last search, and hides removed items", async () => {
    const a = await saveDoc(newDoc({ title: "First", sourceKey: "a" }));
    expect((await searchAll("first")).docs.length).toBe(1);
    await updateDoc(a.id, { title: "Renamed" });
    expect((await searchAll("first")).docs.length).toBe(0);
    expect((await searchAll("renamed")).docs.length).toBe(1);
    await removeDoc(a.id);
    expect((await searchAll("renamed")).docs.length).toBe(0);
  });

  it("is quick enough for a few thousand docs", async () => {
    const text = "lorem ipsum dolor sit amet ".repeat(400);
    await db().docs.bulkPut(Array.from({ length: 3000 }, (_, i) => ({ ...newDoc({ title: `Doc ${i}`, text: i === 2999 ? text + " needle" : text }), id: `d${i}`, folderId: "", addedAt: i, openedAt: 0, progress: 0, done: false, updatedAt: 1, deleted: false })));
    await db().meta.put({ key: "docsRev", value: 99 });
    await searchAll("warm-up");
    const t = performance.now();
    for (let i = 0; i < 5; i++) expect((await searchAll("NEEDLE")).docs.map((d) => d.id)).toEqual(["d2999"]);
    expect((performance.now() - t) / 5).toBeLessThan(150);
  });
});

describe("storage full", () => {
  it("recognises quota errors however they are wrapped", () => {
    expect(isQuotaError(Object.assign(new Error("x"), { name: "QuotaExceededError" }))).toBe(true);
    expect(isQuotaError({ name: "AbortError", message: "aborted", inner: { name: "QuotaExceededError", message: "" } })).toBe(true);
    expect(isQuotaError({ name: "OpenFailedError", message: "QuotaExceededError: The quota has been exceeded." })).toBe(true);
    expect(isQuotaError(new Error("something else"))).toBe(false);
    const e = new Error("other");
    expect(mapStorageError(e)).toBe(e);
  });

  it("turns a full disk into ReaderError('quota') on writes", async () => {
    const d = db();
    vi.spyOn(d.docs, "put").mockRejectedValueOnce(Object.assign(new Error("full"), { name: "QuotaExceededError" }));
    const err = await saveDoc(newDoc()).catch((e) => e);
    expect(err).toBeInstanceOf(ReaderError);
    expect(err.code).toBe("quota");
    expect(err.message).toBe(QUOTA_MESSAGE);
    vi.spyOn(d.highlights, "put").mockRejectedValueOnce({ name: "AbortError", message: "Transaction aborted", inner: { name: "QuotaExceededError" } });
    await expect(putHighlight(hl())).rejects.toMatchObject({ code: "quota" });
    vi.restoreAllMocks();
  });

  it("tells sync after each write", async () => {
    const f = vi.fn();
    const off = onLocalWrite(f);
    await saveDoc(newDoc());
    await setSettings({ dim: 0.2 });
    off();
    await setSettings({ dim: 0.3 });
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("an item added again", () => {
  it("comes back kept away from AI, with the title, author, tags, summary and goal the person gave it", async () => {
    const file = newDoc({ sourceKey: "file:abc", title: "letter-from-the-clinic", author: "", tags: ["memory"] });
    const first = await saveDoc(file);
    await updateDoc(first.id, { title: "My blood results", author: "Dr Rao", tags: ["health"], summary: "Mine.", noAi: true, goal: "Know the numbers", userSet: { title: true, author: true, tags: true, summary: true } });
    await removeDoc(first.id);
    const back = await saveDoc(file);
    expect(back).toMatchObject({ id: first.id, title: "My blood results", author: "Dr Rao", tags: ["health"], summary: "Mine.", noAi: true, goal: "Know the numbers", deleted: false });
    expect(back.userSet).toEqual({ title: true, author: true, tags: true, summary: true });
  });

  it("goes back to the folder it was in when none is picked, if that folder is still there", async () => {
    const file = newDoc({ sourceKey: "file:abc" });
    const health = await createFolder("Health"), work = await createFolder("Work");
    const first = await saveDoc(file);
    await moveDocs([first.id], health.id);
    await removeDoc(first.id);
    // The screens that save always hand a folder over, "" when none was picked.
    expect((await saveDoc({ ...file, folderId: "" })).folderId).toBe(health.id);
    await removeDoc(first.id);
    expect((await saveDoc({ ...file, folderId: work.id })).folderId).toBe(work.id);
    await removeDoc(first.id);
    await db().folders.update(work.id, { deleted: true });
    expect((await saveDoc({ ...file, folderId: "" })).folderId).toBe("");
  });

  it("says so when the lock is taken off, however the screen words it", async () => {
    const a = await saveDoc(newDoc());
    expect(a.noAi).toBe(false);
    await updateDoc(a.id, { noAi: true });
    expect((await updateDoc(a.id, { noAi: undefined })).noAi).toBe(false);
  });

  it("takes what this save sets anew, and what was never set by hand from the file", async () => {
    const first = await saveDoc(newDoc({ sourceKey: "file:abc" }));
    await updateDoc(first.id, { title: "Old name", userSet: { title: true } });
    await removeDoc(first.id);
    const back = await saveDoc(newDoc({ sourceKey: "file:abc", title: "New name", author: "B", userSet: { title: true } }));
    expect(back).toMatchObject({ title: "New name", author: "B", noAi: false });
  });
});
