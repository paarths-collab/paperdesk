import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, openUserDB, setCurrentUser } from "./db";
import { createFolder, getDoc, getNote, getSettings, listDocs, listFolders, listHighlights, listNotes, putHighlight, removeDoc, removeHighlight, saveDoc, saveNote, setSettings, updateDoc, type NewDoc } from "./repo";
import { SNAPSHOT_LIMIT_BYTES, createRecoverySnapshot, listRevisions, migratePreviousLibrary, pickSnapshots, requestPersistentStorage, restoreRevision, restoreSnapshot, safetySnapshot, snapshotLibrary, startRecovery } from "./recovery";
import { restoreFromTrash } from "./trash";
import { ReaderError } from "./types";

const docOf = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const note = (text: string) => ({ id: "note", title: text, text, doc: docOf(text) });
const texts = async () => (await db().snapshots.orderBy("createdAt").toArray()).map((s) => JSON.parse(s.json).notes[0].text);
/** More than a snapshot can hold. (Long books don't count: their text is kept apart and stays out of snapshots.) */
const hugeNote = () => saveNote({ id: "huge", title: "Huge", text: "x".repeat(SNAPSHOT_LIMIT_BYTES / 2 + 1), doc: docOf("huge") });
const article = (title: string, over: Partial<NewDoc> = {}): NewDoc => ({ kind: "article", title, author: "", siteName: "", url: "", sourceKey: `test:${title}`, html: `<p>${title}</p>`, text: title, words: 1, leadImage: "", published: "", summary: "", genre: "Other", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...over });
beforeEach(() => setCurrentUser(`recovery-${crypto.randomUUID()}`));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("snapshots", () => {
  it("skips an automatic snapshot when nothing changed since the latest, even after five minutes", async () => {
    await saveNote(note("v1"));
    expect(await snapshotLibrary()).toEqual({ saved: true });
    // Pretend the latest is old enough for another automatic one.
    const [first] = await db().snapshots.toArray();
    await db().snapshots.update(first.id, { createdAt: Date.now() - 10 * 60_000 });
    expect(await snapshotLibrary()).toMatchObject({ saved: false, skipped: "unchanged" });
    expect(await db().snapshots.count()).toBe(1);
    await saveNote(note("v2"));
    expect(await snapshotLibrary()).toEqual({ saved: true });
    expect(await texts()).toEqual(["v1", "v2"]);
  });

  it("recognises unchanged content in a snapshot made before hashes were stored", async () => {
    await saveNote(note("v1"));
    await snapshotLibrary(true);
    const [first] = await db().snapshots.toArray();
    await db().snapshots.put({ id: first.id, createdAt: first.createdAt, json: first.json }); // as an older version wrote it
    expect(await snapshotLibrary(true)).toMatchObject({ skipped: "unchanged" });
    expect(await db().snapshots.count()).toBe(1);
  });

  it("forced snapshots (a burst of them) never push out the newest distinct snapshots", async () => {
    for (let i = 0; i < 12; i++) { await saveNote(note(`v${i}`)); await createRecoverySnapshot(true); }
    const kept = await texts();
    expect(kept.length).toBe(5);
    expect(kept.slice(-2)).toEqual(["v10", "v11"]);
    // The same content forced again changes nothing.
    for (let i = 0; i < 4; i++) await createRecoverySnapshot(true);
    expect(await texts()).toEqual(kept);
  });

  it("spreads copies over time: keeps the newest, then those nearest one hour and one day old", () => {
    const now = 10 * 24 * 3_600_000; const H = 3_600_000;
    const at = (age: number, id: string) => ({ id, createdAt: now - age, size: 10 });
    const existing = [at(5 * 60_000, "5m"), at(10 * 60_000, "10m"), at(15 * 60_000, "15m"), at(20 * 60_000, "20m"), at(70 * 60_000, "70m"), at(7 * H, "7h"), at(26 * H, "26h"), at(3 * 24 * H, "3d")];
    const keep = pickSnapshots(existing, now, 10);
    expect(keep.size).toBe(4); // plus the new snapshot: five
    expect(keep.has("5m")).toBe(true); // the newest existing one always stays
    expect(keep.has("70m")).toBe(true); // ~1 h
    expect(keep.has("7h")).toBe(true); // ~6 h
    expect(keep.has("26h")).toBe(true); // ~1 day
    // Fewer copies than slots: all stay.
    expect(pickSnapshots(existing.slice(0, 2), now, 10).size).toBe(2);
  });

  it("respects the total size cap but always keeps the newest two", () => {
    const now = 1e12; const MB = 1024 * 1024;
    const existing = [0, 1, 2, 3].map((i) => ({ id: `s${i}`, createdAt: now - (i + 1) * 3_600_000, size: 40 * MB }));
    const keep = pickSnapshots(existing, now, 20 * MB);
    expect(keep.has("s0")).toBe(true);
    expect([...keep].length).toBeLessThanOrEqual(2); // 20 + 40 + 40 fits under 96; a third 40 would not
  });

  it("estimates size before serialising, skips a too-large library with a warning and never throws", async () => {
    await hugeNote();
    const exporter = await import("./exporter");
    const exportAll = vi.spyOn(exporter, "exportAll");
    expect(await snapshotLibrary(true)).toMatchObject({ saved: false, skipped: "too-large", warning: expect.stringMatching(/32 MB/) });
    expect(exportAll).not.toHaveBeenCalled(); // the cheap estimate was enough
    await expect(createRecoverySnapshot(true)).resolves.toBeUndefined();
    expect(await safetySnapshot()).toMatchObject({ saved: false, warning: expect.any(String) });
    expect(await db().snapshots.count()).toBe(0);
  }, 60_000);

  it("restoring a version is not blocked by a library too big to snapshot", async () => {
    await saveNote(note("First")); await saveNote(note("Second"));
    await hugeNote();
    const [version] = await listRevisions("notes", "note");
    // What Recovery does: a forced snapshot, then the restore.
    await createRecoverySnapshot(true);
    await restoreRevision(version.id);
    expect((await getNote("note"))?.text).toBe("First");
  }, 60_000);

  it("maps a full disk to the quota error in snapshots, restores and Trash", async () => {
    const full = () => Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError" });
    await saveNote(note("First")); await saveNote(note("Second"));
    const [version] = await listRevisions("notes", "note");
    await db().notes.update("note", { deleted: true });

    const snapshots = db().snapshots;
    vi.spyOn(snapshots, "put").mockRejectedValue(full());
    await expect(createRecoverySnapshot(true)).rejects.toMatchObject({ code: "quota" });
    expect(await safetySnapshot()).toMatchObject({ saved: false, warning: expect.stringMatching(/storage is full/) }); // import proceeds with a warning
    vi.restoreAllMocks();

    vi.spyOn(db().notes, "put").mockRejectedValue(full());
    const error = await restoreRevision(version.id).catch((e) => e);
    expect(error).toBeInstanceOf(ReaderError); expect(error.code).toBe("quota");
    const trashError = await restoreFromTrash("notes", "note").catch((e) => e);
    expect(trashError).toBeInstanceOf(ReaderError); expect(trashError.code).toBe("quota");
  });
});

describe("restoring a snapshot", () => {
  const mark = (docId: string, id: string) => ({ id, docId, color: "yellow" as const, note: "", start: 0, end: 3, text: "abc", prefix: "", suffix: "", created: 1, updatedAt: 0, deleted: false });

  it("puts everything back, keeps what it replaces and moves newer items to Trash", async () => {
    const kept = await saveDoc(article("Kept"));
    const removed = await saveDoc(article("Removed later"));
    await putHighlight(mark(kept.id, "h1"));
    await saveNote(note("before"));
    await snapshotLibrary(true);
    const [snap] = await db().snapshots.toArray();

    await updateDoc(kept.id, { title: "Renamed" });
    await removeDoc(removed.id);
    await removeHighlight("h1");
    await saveNote(note("after"));
    const added = await saveDoc(article("Added later"));
    await saveNote({ ...note("extra"), id: "note-2" });
    const folder = await createFolder("New folder");
    await setSettings({ mode: "dark" });

    expect(await restoreSnapshot(snap.id)).toEqual({ restored: 4, trashed: 2 });
    expect((await listDocs()).map((d) => d.title).sort()).toEqual(["Kept", "Removed later"]);
    expect((await listHighlights(kept.id)).map((h) => h.id)).toEqual(["h1"]);
    expect((await listNotes()).map((n) => n.text)).toEqual(["before"]);
    expect((await listFolders()).some((f) => f.id === folder.id)).toBe(false);
    expect((await getSettings()).mode).toBe("dark");
    // Nothing is lost: the replaced note is in history, newer items are in Trash, and today's library has its own snapshot.
    expect((await listRevisions("notes", "note")).some((r) => r.row.text === "after")).toBe(true);
    await restoreFromTrash("docs", added.id);
    expect((await getDoc(added.id))!.title).toBe("Added later");
    const newest = JSON.parse((await db().snapshots.orderBy("createdAt").last())!.json);
    expect(newest.docs.map((d: any) => d.title)).toContain("Renamed");
    // Going back again changes only what differs.
    await removeDoc(added.id);
    expect(await restoreSnapshot(snap.id)).toEqual({ restored: 0, trashed: 0 });
  });

  it("changes nothing when the snapshot is damaged or the library can't be saved first", async () => {
    await saveNote(note("before"));
    await snapshotLibrary(true);
    const [snap] = await db().snapshots.toArray();
    await saveNote(note("after"));
    await db().snapshots.put({ ...snap, id: "bad", json: snap.json.replace("before", "forged") });
    await expect(restoreSnapshot("bad")).rejects.toThrow("integrity check");
    await expect(restoreSnapshot("missing")).rejects.toThrow("isn't available");
    vi.spyOn(db().snapshots, "put").mockRejectedValue(new Error("disk"));
    await expect(restoreSnapshot(snap.id)).rejects.toThrow("nothing was changed");
    expect((await getNote("note"))!.text).toBe("after");
  });
});

describe("startRecovery", () => {
  it("tells the person about a library too large for snapshots once, not on every try", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    try {
      await hugeNote();
      const onError = vi.fn();
      startRecovery(onError);
      await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(onError.mock.calls[0][0]).toMatch(/32 MB/);
      for (let i = 0; i < 6; i++) { vi.advanceTimersByTime(5 * 60_000); await new Promise((r) => setTimeout(r, 5)); }
      expect(onError).toHaveBeenCalledTimes(1);
      expect(await db().snapshots.count()).toBe(0);
    } finally { vi.useRealTimers(); }
  }, 60_000);
});

describe("requestPersistentStorage", () => {
  it("asks once when supported, remembers it, and never throws", async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal("navigator", { storage: { persist, persisted: async () => false } });
    expect(await requestPersistentStorage()).toBe(true);
    expect(await requestPersistentStorage()).toBeUndefined(); // already asked
    expect(persist).toHaveBeenCalledTimes(1);
    // Already persisted: nothing to ask.
    setCurrentUser(`recovery-${crypto.randomUUID()}`);
    vi.stubGlobal("navigator", { storage: { persist, persisted: async () => true } });
    expect(await requestPersistentStorage()).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the API and swallows its failures", async () => {
    vi.stubGlobal("navigator", {});
    expect(await requestPersistentStorage()).toBeUndefined();
    vi.stubGlobal("navigator", { storage: { persist: async () => { throw new Error("denied"); }, persisted: async () => { throw new Error("nope"); } } });
    expect(await requestPersistentStorage()).toBeUndefined();
  });
});

describe("migratePreviousLibrary", () => {
  it("takes a safety snapshot of the current library before merging the legacy one", async () => {
    const legacyId = `legacy-${crypto.randomUUID()}`;
    const legacy = openUserDB(legacyId);
    await legacy.docs.put({ id: "legacy-doc", kind: "article", title: "From the old library", html: "<p>old</p>", text: "old", addedAt: 1, updatedAt: 2, deleted: false } as any);
    legacy.close();
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "reader-auth" ? JSON.stringify({ user: { id: legacyId } }) : null) });
    await saveNote(note("Current library"));
    const result = await migratePreviousLibrary();
    expect(result).toBeUndefined();
    expect((await db().docs.get("legacy-doc"))?.title).toBe("From the old library");
    const [snap] = await db().snapshots.toArray();
    const saved = JSON.parse(snap.json);
    expect(saved.notes[0].text).toBe("Current library");
    expect(saved.docs.some((d: any) => d.id === "legacy-doc")).toBe(false); // taken before the merge
  });

  it("still merges when the library is too big to snapshot, and reports it", async () => {
    const legacyId = `legacy-${crypto.randomUUID()}`;
    const legacy = openUserDB(legacyId);
    await legacy.docs.put({ id: "legacy-doc", kind: "article", title: "From the old library", html: "", text: "old", addedAt: 1, updatedAt: 2, deleted: false } as any);
    legacy.close();
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "reader-auth" ? JSON.stringify({ user: { id: legacyId } }) : null) });
    await hugeNote();
    expect(await migratePreviousLibrary()).toMatchObject({ warning: expect.stringMatching(/32 MB/) });
    expect((await db().docs.get("legacy-doc"))?.title).toBe("From the old library");
  }, 60_000);
});
