import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, openUserDB, setCurrentUser } from "./db";
import { createFolder, getDoc, getNote, getSettings, listDocs, listFolders, listHighlights, listNotes, putHighlight, removeDoc, removeHighlight, saveDoc, saveNote, setSettings, updateDoc, type NewDoc } from "./repo";
import { createRecoverySnapshot, keepRevision, listRevisions, migratePreviousLibrary, pickSnapshots, requestPersistentStorage, restoreRevision, restoreSnapshot, safetySnapshot, snapshotLibrary, snapshotProblem, startRecovery } from "./recovery";
import { listTrash, restoreFromTrash } from "./trash";
import { bringBack, keepAsNow, listClashes, shows } from "./clashes";
import { addCard, addTask, removeCard, removeTask } from "./study";
import { ReaderError } from "./types";

const docOf = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const note = (text: string) => ({ id: "note", title: text, text, doc: docOf(text) });
const texts = async () => (await db().snapshots.orderBy("createdAt").toArray()).map((s) => JSON.parse(s.json).notes[0].text);
const full = () => Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError" });
/** No copy can be written: the one way left for a copy to fail. */
const noCopies = () => vi.spyOn(db().snapshots, "put").mockRejectedValue(full());
/** More than the 32 MB that used to be the most a library could have and still be copied. */
const bigLibrary = async () => { for (let i = 0; i < 180; i++) await saveDoc(article(`Long read ${i}`, { text: `${i} ${"x".repeat(190_000)}`, html: "" })); };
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

  it("copies a library of any size, without its texts", async () => {
    await bigLibrary();
    expect(await snapshotLibrary(true)).toEqual({ saved: true });
    const [copy] = await db().snapshots.toArray();
    expect(copy.size).toBeLessThan(1024 * 1024);
    expect(JSON.parse(copy.json).docs.every((d: any) => d.html === "" && d.text === "" && d.apart)).toBe(true);
  }, 60_000);

  it("a copy holds no item texts; restoring and downloading it give them back", async () => {
    const doc = await saveDoc(article("Short", { html: "<p>the words of it</p>", text: "the words of it" }));
    await snapshotLibrary(true);
    const [copy] = await db().snapshots.toArray();
    expect(copy.json).not.toContain("the words of it");
    const { snapshotFiles } = await import("./exporter");
    const file = JSON.parse(await (await snapshotFiles(copy.json))[0].text());
    expect(file.docs[0]).toMatchObject({ html: "<p>the words of it</p>", text: "the words of it" });
    expect(file.docs[0].apart).toBeUndefined();
    await updateDoc(doc.id, { title: "Renamed" });
    await removeDoc(doc.id);
    expect(await restoreSnapshot(copy.id)).toEqual({ restored: 1, trashed: 0 });
    expect(await getDoc(doc.id)).toMatchObject({ title: "Short", html: "<p>the words of it</p>", text: "the words of it" });
    expect((await getDoc(doc.id))!.apart).toBeUndefined();
  });

  it("restoring a version is not blocked when no copy can be made", async () => {
    await saveNote(note("First")); await saveNote(note("Second"));
    const [version] = await listRevisions("notes", "note");
    noCopies();
    expect(await safetySnapshot()).toMatchObject({ saved: false, warning: expect.any(String) });
    await restoreRevision(version.id);
    expect((await getNote("note"))?.text).toBe("First");
  });

  it("maps a full disk to the quota error in snapshots, restores and Trash", async () => {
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

describe("a full disk", () => {
  it("gives up the oldest copy and the reserve, and the removal goes through", async () => {
    const doc = await saveDoc(article("Big one"));
    await snapshotLibrary(true);
    await updateDoc(doc.id, { title: "Bigger one" });
    await snapshotLibrary(true);
    expect(await db().meta.get("room-reserve")).toBeDefined();
    const [oldest, newest] = await db().snapshots.orderBy("createdAt").toArray();
    // Full until something is given up.
    const put = db().docs.put.bind(db().docs);
    const tries = vi.spyOn(db().docs, "put").mockImplementationOnce(() => { throw full(); }).mockImplementation(put);
    await removeDoc(doc.id);
    expect(tries).toHaveBeenCalledTimes(2);
    expect(await getDoc(doc.id)).toBeUndefined();
    expect((await db().snapshots.toArray()).map((c) => c.id)).toEqual([newest.id]);
    expect(oldest.id).not.toBe(newest.id);
    expect(await db().meta.get("room-reserve")).toBeUndefined();
  });

  it("says what really frees room when there is nothing left to give up", async () => {
    const doc = await saveDoc(article("Stays"));
    await db().meta.delete("room-reserve");
    vi.spyOn(db().docs, "put").mockImplementation(() => { throw full(); });
    await expect(removeDoc(doc.id)).rejects.toMatchObject({ code: "quota", message: expect.stringMatching(/saved pictures.*old voice recordings/) });
    expect((await getDoc(doc.id))?.title).toBe("Stays");
  });
});

describe("a clash between devices", () => {
  const mine = { id: "h", docId: "d", color: "yellow", note: "My remark", start: 0, end: 3, text: "abc", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false };
  const lose = (table: "highlights" | "cards" | "kept", row: any) => db().transaction("rw", db().revisions, () => keepRevision(db(), table, row, "sync-conflict"));

  it("is shown with what was left out only, and that alone comes back", async () => {
    await lose("highlights", mine);
    await db().highlights.put({ ...mine, color: "mint", note: "", updatedAt: 2 });
    const [clash] = await listClashes();
    expect(clash.differs).toEqual([{ field: "note", label: "Remark", value: "My remark" }, { field: "color", label: "Colour", value: "Yellow" }]);
    await bringBack(clash.id, "note");
    expect(await db().highlights.get("h")).toMatchObject({ note: "My remark", color: "mint" });
    expect((await listClashes())[0].differs.map((x) => x.field)).toEqual(["color"]);
  });

  it("shows the words that were lost with a half-written explanation, and brings them back", async () => {
    const row = (kind: string, data: object) => ({ id: "d:recall:", docId: "d", kind, key: "0-9", data, by: "", created: 1, updatedAt: 1, deleted: false });
    for (const kind of ["recall-draft", "recall-note"]) {
      await Promise.all([db().revisions.clear(), db().kept.clear()]);
      await lose("kept", row(kind, { text: "Sleep files memories", start: 0 }));
      await db().kept.put(row(kind, { text: "Something else", start: 0 }));
      const [clash] = await listClashes();
      expect(clash.differs).toEqual([{ field: "data", label: "What you wrote", value: "Sleep files memories" }]);
      await bringBack(clash.id, "data");
      expect((await db().kept.get("d:recall:"))?.data).toMatchObject({ text: "Sleep files memories" });
    }
  });

  it("is only announced when there is something to show", () => {
    const kept = (kind: string, key: string, data: unknown) => ({ kind, key, data });
    expect(shows("kept", kept("learn", "state", { on: true }), kept("learn", "state", { on: false }))).toBe(false);
    expect(shows("kept", kept("recall-draft", "0-9", { text: "" }), kept("recall-draft", "0-9", { text: "Mine" }))).toBe(false);
    expect(shows("kept", kept("settings", "needs", ["a"]), kept("settings", "needs", ["b"]))).toBe(true);
  });

  const clashed = (table: "highlights" | "notes" | "cards", lost: any, won: any) => db().transaction("rw", db().revisions, () => keepRevision(db(), table, lost, "sync-conflict", Object.keys({ ...lost, ...won }).filter((k) => JSON.stringify(lost[k]) !== JSON.stringify(won[k]))));
  const won = { ...mine, color: "mint", note: "", updatedAt: 2 };

  it("stays dealt with: editing what was brought back is not a new clash, nor is removing", async () => {
    await clashed("highlights", mine, won);
    await db().highlights.put(won);
    const [clash] = await listClashes();
    await bringBack(clash.id, "note");
    await db().highlights.update("h", { note: "Asked her. She said rest." });
    expect((await listClashes())[0].differs.map((x) => x.field)).toEqual(["color"]);
    await keepAsNow(clash.id, ["color"]);
    await db().highlights.update("h", { color: "blue", deleted: true });
    expect(await listClashes()).toEqual([]);
    expect(await db().revisions.get(clash.id)).toMatchObject({ row: { note: "My remark" }, settled: ["note", "color"] });
  });

  it("can be kept as it is now, without losing the version, also when the same was lost twice", async () => {
    await clashed("highlights", mine, won);
    await clashed("highlights", mine, won);
    await db().highlights.put(won);
    const [clash, ...others] = await listClashes();
    expect(others).toEqual([]);
    await keepAsNow(clash.id, clash.differs.map((x) => x.field));
    expect(await listClashes()).toEqual([]);
    expect(await db().highlights.get("h")).toMatchObject({ note: "", color: "mint" });
    expect((await db().revisions.toArray()).map((r) => r.row.note)).toEqual(["My remark", "My remark"]);
  });

  it("still lists what was left out after the winning side is changed again, until the person decides", async () => {
    await clashed("highlights", mine, won);
    await db().highlights.put(won);
    // The other device words its remark again, and that arrives here as an ordinary sync.
    await db().highlights.put({ ...won, note: "Their remark, reworded", color: "blue", updatedAt: 3 });
    expect((await listClashes())[0].differs).toEqual([{ field: "note", label: "Remark", value: "My remark" }, { field: "color", label: "Colour", value: "Yellow" }]);
  });

  it("can be asked about again after \"Keep it as it is now\", only for what that press put away", async () => {
    await clashed("highlights", mine, won);
    await clashed("highlights", mine, won);
    await db().highlights.put(won);
    await bringBack((await listClashes())[0].id, "color");
    const [clash] = await listClashes();
    const undo = await keepAsNow(clash.id, clash.differs.map((x) => x.field));
    expect(await listClashes()).toEqual([]);
    await undo();
    expect((await listClashes()).map((c) => c.differs.map((x) => x.field))).toEqual([["note"]]);
    expect((await db().revisions.toArray()).filter((r) => r.reason === "sync-conflict").map((r) => r.settled)).toEqual([["color"], ["color"]]);
  });

  it("shows the place where a long text differs, not only how it starts", async () => {
    const same = "The same opening words of a long note. ".repeat(8);
    await saveNote(note(`${same}Today's end`));
    const now = (await getNote("note"))!;
    await clashed("notes", { ...now, text: `${same}LOST END` }, now);
    const value = (await listClashes())[0].differs.find((x) => x.field === "text")!.value;
    expect(value).toMatch(/^….*LOST END$/);
    expect(value.length).toBeLessThan(170);
  });

  it("shows a gap card's gap as a blank, without the marks round its hidden words", async () => {
    const card = { id: "c", docId: "", front: "{{Working memory}} holds the last line", back: "", updatedAt: 1, deleted: false };
    await clashed("cards", card, { ...card, front: "What holds the last line?" });
    await db().cards.put({ ...card, front: "What holds the last line?" } as any);
    const [clash] = await listClashes();
    expect(clash.differs).toEqual([{ field: "front", label: "Question", value: "_____ holds the last line (hidden: Working memory)" }]);
    await db().cards.put({ ...card, deleted: true } as any);
    expect((await listTrash()).map((x) => x.title)).toEqual(["_____ holds the last line"]);
  });

  it("never takes the lock off when what was left out says nothing of it", async () => {
    const d = await saveDoc(article("Locked"));
    await updateDoc(d.id, { noAi: true });
    const { noAi: _, ...former } = (await db().docs.get(d.id))!;
    await db().transaction("rw", db().revisions, () => keepRevision(db(), "docs", { ...former, title: "Old title" }, "sync-conflict"));
    const [clash] = await listClashes();
    expect(clash.differs.map((x) => x.field)).toEqual(["title"]);
    await bringBack(clash.id, "title");
    expect(await getDoc(d.id)).toMatchObject({ title: "Old title", noAi: true });
  });

  it("brings one colour name back without the others", async () => {
    const row = (data: unknown) => ({ id: "library:settings:meanings", docId: "", kind: "settings", key: "meanings", data, by: "", created: 1, updatedAt: 1, deleted: false });
    await lose("kept", row({ yellow: { label: "Central", does: "important" } }));
    await db().kept.put(row({ mint: { label: "To do", does: "action" } }) as any);
    const [clash] = await listClashes();
    expect(clash.name).toBe("Highlight colours");
    await bringBack(clash.id, "data.yellow");
    expect((await db().kept.get("library:settings:meanings"))!.data).toEqual({ yellow: { label: "Central", does: "important" }, mint: { label: "To do", does: "action" } });
  });

  it("is not pushed out by the everyday versions that follow", async () => {
    await saveNote(note("v0"));
    const now = (await getNote("note"))!;
    await db().transaction("rw", db().revisions, () => keepRevision(db(), "notes", { ...now, title: "Lost title" }, "sync-conflict"));
    for (let i = 0; i < 30; i++) await db().transaction("rw", db().revisions, () => keepRevision(db(), "notes", now, "restore"));
    expect((await listRevisions("notes", "note")).length).toBe(25);
    expect((await listClashes()).map((c) => c.differs[0].value)).toEqual(["Lost title"]);
  });

  it("travels in a backup for flashcards too", async () => {
    await lose("cards", { id: "c", docId: "", front: "Q", back: "My answer", updatedAt: 1, deleted: false });
    await db().cards.put({ id: "c", docId: "", front: "Q", back: "Old", updatedAt: 2, deleted: false } as any);
    const { exportAll, importAll } = await import("./exporter");
    const file = new File([await exportAll()], "backup.json");
    setCurrentUser(`recovery-${crypto.randomUUID()}`);
    await importAll(file);
    expect((await listClashes())[0].differs).toEqual([{ field: "back", label: "Answer", value: "My answer" }]);
  });
});

describe("Trash", () => {
  const h = { id: "h", docId: "d", color: "blue" as const, note: "", start: 0, end: 3, text: "abc", prefix: "", suffix: "", created: 1, updatedAt: 0, deleted: false };

  it("brings a highlight back with its card, and a card alone", async () => {
    await putHighlight(h);
    await addCard({ id: "h:card", front: "Q from the highlight", back: "A", highlightId: "h" });
    await addTask({ id: "h:task", text: "Removed long before", highlightId: "h" });
    await addCard({ id: "own", front: "My own card", back: "A" });
    await removeTask("h:task");
    await db().tasks.update("h:task", { updatedAt: Date.now() - 60_000 });
    await removeHighlight("h");
    await removeCard("h:card");
    await removeCard("own");
    expect((await listTrash()).map((x) => x.title).sort()).toEqual(["My own card", "Removed long before", "abc"]);
    await restoreFromTrash("highlights", "h");
    expect((await db().cards.get("h:card"))!.deleted).toBe(false);
    expect((await db().tasks.get("h:task"))!.deleted).toBe(true); // it was removed on its own, earlier
    await restoreFromTrash("cards", "own");
    expect((await db().cards.get("own"))!.deleted).toBe(false);
  });
});

describe("a library that had grown past the old limit", () => {
  it("can still go back to an earlier copy, also one that holds its texts", async () => {
    const early = await saveDoc(article("Early"));
    const { exportAll } = await import("./exporter");
    await db().snapshots.put({ id: "old", createdAt: 1, json: await (await exportAll()).text() });
    await bigLibrary();
    await removeDoc(early.id);
    expect(await restoreSnapshot("old")).toEqual({ restored: 1, trashed: 180 });
    expect((await getDoc(early.id))?.title).toBe("Early");
  }, 120_000);
});

describe("startRecovery", () => {
  it("tells the person that no copy can be made once, not on every try, and Recovery can say why", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    try {
      await saveNote(note("v1"));
      noCopies();
      const onError = vi.fn();
      startRecovery(onError);
      await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(snapshotProblem()).toBe("this device’s storage is full");
      for (let i = 0; i < 6; i++) { vi.advanceTimersByTime(5 * 60_000); await new Promise((r) => setTimeout(r, 5)); }
      expect(onError).toHaveBeenCalledTimes(1);
      expect(await db().snapshots.count()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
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

  it("still merges when no copy can be made, and reports it", async () => {
    const legacyId = `legacy-${crypto.randomUUID()}`;
    const legacy = openUserDB(legacyId);
    await legacy.docs.put({ id: "legacy-doc", kind: "article", title: "From the old library", html: "", text: "old", addedAt: 1, updatedAt: 2, deleted: false } as any);
    legacy.close();
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "reader-auth" ? JSON.stringify({ user: { id: legacyId } }) : null) });
    await saveNote(note("Current library"));
    noCopies();
    expect(await migratePreviousLibrary()).toMatchObject({ warning: expect.stringMatching(/storage is full/) });
    expect((await db().docs.get("legacy-doc"))?.title).toBe("From the old library");
  });
});

describe("restoring what the former version wrote", () => {
  const former = async (id: string) => { const { noAi: _, ...row } = (await db().docs.get(id))!; return row; };

  it("keeps the lock as it is now, for a version and for a snapshot", async () => {
    const d = await saveDoc(article("Private"));
    const old = { ...(await former(d.id)), title: "Before" };
    await db().transaction("rw", db().revisions, () => keepRevision(db(), "docs", old, "restore"));
    await db().docs.put(old);
    await createRecoverySnapshot(true);
    await updateDoc(d.id, { noAi: true, title: "After" });
    await restoreRevision((await listRevisions("docs", d.id))[0].id);
    expect(await getDoc(d.id)).toMatchObject({ title: "Before", noAi: true });
    await updateDoc(d.id, { title: "After" });
    const [snapshot] = await db().snapshots.orderBy("createdAt").toArray();
    await restoreSnapshot(snapshot.id);
    expect(await getDoc(d.id)).toMatchObject({ title: "Before", noAi: true });
  });

  it("puts the former version's place back without today's progress beside it", async () => {
    const d = await saveDoc(article("Book"));
    const at = async (offset: number, progress: number) => {
      await updateDoc(d.id, { progress });
      await db().positions.put({ docId: d.id, offset, snippet: "s", updatedAt: offset });
    };
    await at(100, 0.1);
    const old = (await db().positions.get(d.id))!;
    await db().transaction("rw", db().revisions, () => keepRevision(db(), "positions", old, "restore"));
    await createRecoverySnapshot(true);
    const [snapshot] = await db().snapshots.toArray();
    for (const restore of [() => restoreSnapshot(snapshot.id), async () => restoreRevision((await listRevisions("positions", d.id)).at(-1)!.id)]) {
      await at(900, 0.9);
      await db().positions.update(d.id, { progress: 0.9 });
      await restore();
      const place = (await db().positions.get(d.id))!;
      expect(place.offset).toBe(100);
      expect(place.progress).toBeUndefined();
    }
  });

  it("still takes the lock off when the version says it was off", async () => {
    const d = await saveDoc(article("Open"));
    const open = (await db().docs.get(d.id))!;
    await db().transaction("rw", db().revisions, () => keepRevision(db(), "docs", open, "restore"));
    await updateDoc(d.id, { noAi: true });
    await restoreRevision((await listRevisions("docs", d.id))[0].id);
    expect((await getDoc(d.id))!.noAi).toBe(false);
  });
});
