// Deleting for good, on one device and between two. The server here does what the real one does with rows:
// it numbers every write and refuses one made against a row that has changed since.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, openUserDB, setCurrentUser, type ReaderDB } from "./db";
import { checkBackup, exportAll, importAll } from "./exporter";
import { clearCopies, deleteForGood, whatGoes } from "./forever";
import { everythingZip } from "./export/everything";
import { isGone } from "./gone";
import { DEFAULT_MEANINGS } from "./meanings";
import { gather, KINDS } from "./export/base";
import { restoreSnapshot, snapshotLibrary, listRevisions } from "./recovery";
import { listDocs, listNotes, newNote, putHighlight, removeDoc, removeHighlight, removeNote, write, saveDoc, saveNote, setPosition, updateDoc, docPlaces, allHighlights, type NewDoc } from "./repo";
import { addBookmark, addCard, saveSession, addTask, allCards, filesSize, getKept, gradeCard, keep, putFile, removeCard, removeFile, updateBookmark, updateCard } from "./study";
import { synchronize, type Transport } from "./syncEngine";
import { packRow, unpackRow } from "./wire";
import { COLLECTIONS, type Change, type SyncRequest } from "./syncProtocol";
import { listTrash, restoreFromTrash } from "./trash";
import { moveHighlights, MOVE_TABLES } from "./bring/move";
import { keepUnsaved, keptIds } from "./unsavedNotes";

function server(): { send: Transport; rows: Map<string, Change> } {
  const rows = new Map<string, Change>();
  let rev = 0;
  const send = (async (request: SyncRequest) => {
    if (request.action === "push") {
      return { library: "one", revisions: request.writes.map(({ base, ...w }) => {
        const key = `${w.table}:${w.id}`, old = rows.get(key);
        if ((old?.rev ?? 0) !== base) return 0;
        rows.set(key, { ...w, rev: ++rev });
        return rev;
      }) };
    }
    const changes = [...rows.values()].filter((c) => c.rev > request.after).sort((a, b) => a.rev - b.rev);
    return { library: "one", changes: changes.slice(0, 64), more: changes.length > 64, collections: [...COLLECTIONS] };
  }) as Transport;
  return { send, rows };
}

let n = 0;
beforeEach(() => setCurrentUser(`gone-${Date.now()}-${n++}`));
const newDoc = (over: Partial<NewDoc> = {}): NewDoc => ({
  kind: "article", title: "On rest", author: "Ada", siteName: "", url: "https://example.com/rest", sourceKey: "url:rest", html: "<p>SECRETWORD rests.</p>", text: "SECRETWORD rests.", words: 2,
  leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...over,
});
const mark = (id: string, docId: string, note = "") => putHighlight({ id, docId, color: "yellow", note, start: 0, end: 10, text: "SECRETWORD", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });

async function library() {
  const doc = await saveDoc(newDoc());
  await mark("h1", doc.id, "SECRETWORD note");
  await saveNote({ ...newNote(), id: "pad", docId: doc.id, title: "SECRETWORD pad", text: "SECRETWORD", doc: { type: "doc", content: [] } });
  await addCard({ id: "c1", front: "SECRETWORD?", back: "yes", docId: doc.id });
  await addTask({ id: "t1", text: "SECRETWORD task", docId: doc.id });
  await saveSession({ id: "s1", docId: doc.id, kind: "read", ms: 60_000, start: 1, end: 2 });
  await keep(doc.id, "digest", "", { words: "SECRETWORD" });
  await putFile({ docId: doc.id, name: "a.pdf", type: "application/pdf", blob: new Blob(["SECRETWORD"]) });
  await setPosition({ docId: doc.id, offset: 3, snippet: "SECRETWORD", progress: 0.5, updatedAt: 1 });
  await updateDoc(doc.id, { title: "On rest" });
  return doc;
}

/** The item and, chosen with it, the note on it. */
async function removeAll(docId: string) { await removeNote("pad"); await removeDoc(docId); }

/** Everything a device still holds, as one string. */
async function holds(d: ReaderDB): Promise<string> {
  const out: unknown[] = [];
  for (const t of d.tables) out.push(t.name, await t.toArray());
  return JSON.stringify(out);
}
/** The fields of a marker that hold anything at all, the usual starting values aside. */
const says = (row: object) => Object.entries(row).filter(([, v]) => v !== "" && v !== 0 && v !== false && v !== null && !(typeof v === "object" && !Object.keys(v).length)).map(([k]) => k).sort();

describe("delete for good", () => {
  it("names what goes, then leaves only markers", async () => {
    const doc = await library();
    await removeAll(doc.id);
    await snapshotLibrary(true);
    expect(await whatGoes([{ table: "docs", id: doc.id }])).toEqual({ names: ["On rest"], items: 1, highlights: 1, notes: 1, cards: 1, actions: 1, stays: 0, files: true });
    await deleteForGood([{ table: "docs", id: doc.id }]);
    expect(await holds(db())).not.toContain("SECRETWORD");
    expect(says((await db().docs.get(doc.id))!)).toEqual(["deleted", "gone", "id", "kind", "updatedAt"]);
    expect(says((await db().highlights.get("h1"))!)).toEqual(["color", "deleted", "gone", "id", "of", "updatedAt"]);
    expect(await db().files.count()).toBe(0);
    expect(await db().sessions.get("s1")).toMatchObject({ docId: "", ms: 60_000, deleted: false });
    expect(await listTrash()).toEqual([]);
    expect(await listRevisions("docs", doc.id)).toEqual([]);
    await restoreFromTrash("docs", doc.id);
    expect(isGone(await db().docs.get(doc.id))).toBe(true);
    // Every screen that reads all rows still reads them.
    await Promise.all([listDocs(), listNotes(), allHighlights(), allCards(), docPlaces()]);
    expect(await listDocs()).toEqual([]);
  });

  it("leaves no trace in a copy, a file for another app or an older snapshot", async () => {
    const doc = await library();
    await removeAll(doc.id);
    await snapshotLibrary(true);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    const backup = await (await exportAll()).text();
    // Minutes read only remember which marker they went along with, so that a restore can give them back.
    expect(JSON.stringify({ ...JSON.parse(backup), sessions: [] })).not.toContain(doc.id);
    expect(JSON.stringify(await gather({}, KINDS, DEFAULT_MEANINGS))).not.toContain("SECRETWORD");
    const [snapshot] = await db().snapshots.toArray();
    expect(snapshot.json).not.toContain("SECRETWORD");
    await checkBackup(JSON.parse(snapshot.json));
    await restoreSnapshot(snapshot.id);
    expect(isGone(await db().docs.get(doc.id))).toBe(true);
    expect(await holds(db())).not.toContain("SECRETWORD");
  });

  it("takes what the other ways in keep under names of their own: recordings, read pages, a waiting letter, a feed's text", async () => {
    const d = db(), doc = await library();
    const file = (docId: string) => putFile({ docId, name: "x", type: "text/plain", blob: new Blob(["SECRETWORD"]) });
    for (const id of [`audio:${doc.id}:7:0`, `ocr:${doc.id}:meta`, `ocr:${doc.id}:p:1`, `ocr:${doc.id}:img:1`, `sound:${doc.id}:talk`, "ocr:other:img:1"]) await file(id);
    await keep("", "mail-waiting", "letter1", { doc: { id: doc.id, title: "SECRETWORD", text: "SECRETWORD" } });
    await d.meta.put({ key: `loose:${doc.id}`, value: { doc: { ...newDoc(), id: doc.id }, feedId: "f", key: "k" } });
    await d.meta.put({ key: "feed:f", value: { items: [{ docId: doc.id, key: "k", title: "SECRETWORD", summary: "SECRETWORD", authors: [] }] } });
    await d.meta.put({ key: "feedhtml:f", value: { k: "<p>SECRETWORD</p>", other: "<p>stays</p>" } });
    await removeDoc(doc.id);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    expect((await d.files.toCollection().primaryKeys())).toEqual(["ocr:other:img:1"]);
    expect(JSON.stringify([await d.meta.toArray(), await d.kept.toArray()])).not.toContain("SECRETWORD");
    expect((await d.meta.get("feed:f"))!.value).toMatchObject({ items: [{ key: "k", hidden: true }] });
    expect((await d.meta.get("feedhtml:f"))!.value).toEqual({ other: "<p>stays</p>" });
  });

  it("counts photos of pages as files added, not what was read off them, and takes them along when leaving", async () => {
    const doc = await library();
    const file = (docId: string, type = "image/jpeg") => putFile({ docId, name: "x", type, blob: new Blob(["12345"]) });
    for (const id of [`ocr:${doc.id}:meta`, `ocr:${doc.id}:p:1`]) await file(id, "application/json");
    await file(`ocr:${doc.id}:img:1`);
    expect((await filesSize()).files).toBe(2);
    const zip = await everythingZip(DEFAULT_MEANINGS, () => "");
    expect(new TextDecoder().decode(await zip.arrayBuffer())).toContain("On rest photos/page-0001.jpg");
  });

  it("happens whole or not at all, and finishes the copies next time if it was cut off", async () => {
    const doc = await library();
    await removeAll(doc.id);
    await snapshotLibrary(true);
    const before = await holds(db());
    const broken = vi.spyOn(db().contents, "delete").mockImplementation(() => { throw new Error("tab closed"); });
    await expect(deleteForGood([{ table: "docs", id: doc.id }])).rejects.toThrow();
    broken.mockRestore();
    expect(await holds(db())).toBe(before);
    // Cut off after the library was cleared but before the snapshot was: the next look at Recovery finishes it.
    const late = vi.spyOn(db().snapshots, "put").mockImplementationOnce(() => { throw new Error("tab closed"); });
    await expect(deleteForGood([{ table: "docs", id: doc.id }])).rejects.toThrow();
    late.mockRestore();
    expect(isGone(await db().docs.get(doc.id))).toBe(true);
    await clearCopies();
    expect(await holds(db())).not.toContain("SECRETWORD");
  });

  it("gives way to a backup file the person loads on purpose", async () => {
    const doc = await library();
    const file = new File([await (await exportAll()).text()], "backup.json");
    await removeDoc(doc.id);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    await importAll(file);
    const back = (await db().docs.get(doc.id))!;
    expect(back).toMatchObject({ title: "On rest", deleted: false });
    expect("gone" in back).toBe(false);
    expect((await db().highlights.get("h1"))?.note).toBe("SECRETWORD note");
    expect((await getKept(doc.id, "digest"))?.data).toEqual({ words: "SECRETWORD" });
  });

  it("keeps the person's own notes on an item, says so, and keeps them out of its copies being cleared", async () => {
    const doc = await library();
    await saveNote({ ...newNote(), id: "own", title: "My essay", text: "essay", doc: { type: "doc", content: [] }, docId: doc.id });
    await removeDoc(doc.id);
    await snapshotLibrary(true);
    expect(await whatGoes([{ table: "docs", id: doc.id }])).toMatchObject({ notes: 0, cards: 1, stays: 2 });
    await deleteForGood([{ table: "docs", id: doc.id }]);
    expect((await listNotes()).map((x) => x.title).sort()).toEqual(["My essay", "SECRETWORD pad"]);
    const [snapshot] = await db().snapshots.toArray();
    expect(snapshot.json).toContain("My essay");
  });

  it("forgets what this browser held for it, and takes nothing more about it", async () => {
    const stored: Record<string, string> = {};
    const storage = new Proxy(stored, { get: (t, k: string) => k === "getItem" ? (key: string) => t[key] ?? null : k === "setItem" ? (key: string, v: string) => { t[key] = v; } : k === "removeItem" ? (key: string) => { delete t[key]; } : t[k] });
    vi.stubGlobal("localStorage", storage);
    const doc = await library();
    localStorage.setItem(`reader:goal:${doc.id}`, "a goal");
    localStorage.setItem(`reader:typed:${doc.id}:ask`, JSON.stringify("half a question"));
    keepUnsaved("lost", { doc: {}, text: "unsaved", quotes: [], docId: doc.id });
    keepUnsaved("pad", { doc: {}, text: "unsaved on a note that stays", quotes: [], docId: doc.id });
    await removeDoc(doc.id);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    expect(Object.keys(localStorage).filter((k) => k.includes(doc.id))).toEqual([]);
    expect(keptIds()).toEqual(["pad"]);
    await expect(mark("late", doc.id, "typed")).rejects.toThrow("isn’t in your library");
    await expect(keep(doc.id, "digest", "", {})).rejects.toThrow("isn’t in your library");
    expect(await db().highlights.get("late")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("a place saved on an item brought back is a live place", async () => {
    const doc = await library();
    const file = new File([await (await exportAll()).text()], "backup.json");
    await removeFile(doc.id);
    await removeDoc(doc.id);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    await db().docs.put({ ...(await db().docs.get(doc.id))!, deleted: false });
    await setPosition({ docId: doc.id, offset: 9, snippet: "here", progress: 0.7, updatedAt: 1 });
    const place = (await db().positions.get(doc.id)) as unknown as Record<string, unknown>;
    expect([place.gone, place.deleted, place.of]).toEqual([undefined, undefined, undefined]);
    await importAll(file);
  });

  it("deletes one highlight and empties the Trash", async () => {
    const doc = await library();
    await mark("h2", doc.id);
    await removeHighlight("h2");
    await deleteForGood((await listTrash()).map(({ table, id }) => ({ table, id })));
    expect(isGone(await db().highlights.get("h2"))).toBe(true);
    expect((await db().highlights.get("h1"))?.text).toBe("SECRETWORD");
    // Something not in Trash is never touched.
    await deleteForGood([{ table: "docs", id: doc.id }]);
    expect((await db().docs.get(doc.id))?.deleted).toBe(false);
  });
});

describe("between devices", () => {
  /** A library on two devices, both up to date. Ends on the first. */
  async function two(send: Transport) {
    const A = `gone-a-${n}`, B = `gone-b-${n}`;
    setCurrentUser(A);
    const doc = await library();
    await synchronize(db(), send);
    setCurrentUser(B);
    await synchronize(db(), send);
    setCurrentUser(A);
    return { doc, on: (who: "a" | "b") => setCurrentUser(who === "a" ? A : B), sync: () => synchronize(db(), send) };
  }
  const forGood = async (id: string) => { await removeAll(id); await deleteForGood([{ table: "docs", id }]); };
  const recovered = async () => (await listNotes()).filter((x) => x.title.startsWith("Recovered:")).map((x) => x.text);

  it("takes what was chosen from a device that was away, and keeps what was written there", async () => {
    const { send, rows } = server();
    const { doc, on, sync } = await two(send);
    on("b");
    await mark("late", doc.id, "written while away");
    await mark("bare", doc.id);
    await mark("h1", doc.id, "a longer remark, offline");
    on("a");
    await forGood(doc.id);
    await sync();
    for (const key of [`docs:${doc.id}`, "highlights:h1", "cards:c1"]) expect(rows.has(key)).toBe(true);
    on("b");
    const first = await sync();
    expect(await recovered()).toHaveLength(2);
    expect((await sync()).recovered).toBeUndefined();
    expect(isGone(await db().docs.get(doc.id))).toBe(true);
    expect(isGone(await db().highlights.get("h1"))).toBe(true);
    // Never counted by the device that deleted, so never erased.
    for (const id of ["late", "bare"]) expect((await db().highlights.get(id))?.text).toBe("SECRETWORD");
    expect((await recovered()).join()).toContain("written while away");
    expect((await recovered()).join()).toContain("a longer remark, offline");
    on("a");
    await sync();
    expect((await recovered())).toHaveLength(2);
    expect(isGone(await db().docs.get(doc.id))).toBe(true);
  });

  it("keeps a highlight moved into another item before its list was deleted, offline or not", async () => {
    for (const synced of [true, false]) {
      n++;
      const { send } = server();
      const { doc, on, sync } = await two(send);
      const book = await saveDoc(newDoc({ title: "Book", sourceKey: "book" }));
      await sync();
      const h = (await db().highlights.get("h1"))!;
      await write((d) => d.transaction("rw", MOVE_TABLES(d), async () => { await moveHighlights(d, [[h, { start: 0, end: 10, text: h.text, prefix: "", suffix: "", section: "" }]], book.id); }));
      if (synced) await sync();
      await forGood(doc.id);
      await sync();
      on("b");
      await sync();
      expect((await db().highlights.get("h1"))).toMatchObject({ docId: book.id, deleted: false, note: "SECRETWORD note" });
      on("a");
      await sync();
      expect((await db().highlights.get("h1"))).toMatchObject({ docId: book.id, deleted: false });
    }
  });

  it("keeps a move the deleting device never saw, whichever syncs first", async () => {
    for (const first of ["a", "b"] as const) {
      n++;
      const { send } = server();
      const { doc, on, sync } = await two(send);
      const book = await saveDoc(newDoc({ title: "Book", sourceKey: "book" }));
      await sync(); on("b"); await sync();
      const h = (await db().highlights.get("h1"))!;
      await write((d) => d.transaction("rw", MOVE_TABLES(d), async () => { await moveHighlights(d, [[h, { start: 0, end: 10, text: h.text, prefix: "", suffix: "", section: "" }]], book.id); }));
      on("a");
      await forGood(doc.id);
      const other = first === "a" ? "b" as const : "a" as const;
      for (const who of [first, other, first, other]) { on(who); await sync(); }
      for (const who of ["a", "b"] as const) { on(who); expect((await db().highlights.get("h1")), `${first} first, on ${who}`).toMatchObject({ docId: book.id, deleted: false }); }
    }
  });

  it("gives way to a restore it hadn't seen, whichever device syncs first", async () => {
    for (const first of ["a", "b"] as const) {
      n++;
      const { send } = server();
      const { doc, on, sync } = await two(send);
      await removeDoc(doc.id);
      await sync(); on("b"); await sync();
      on("a");
      await deleteForGood([{ table: "docs", id: doc.id }]);
      await new Promise((r) => setTimeout(r, 5));
      on("b");
      await restoreFromTrash("docs", doc.id);
      await mark("h2", doc.id, "a week of work");
      const other = first === "a" ? "b" as const : "a" as const;
      const told: string[] = [];
      for (const who of [first, other, first, other]) { on(who); told.push(...(await sync()).kept ?? []); }
      expect(told).toContain("On rest");
      for (const who of ["a", "b"] as const) {
        on(who);
        expect(await db().docs.get(doc.id), `${first} first, on ${who}`).toMatchObject({ title: "On rest", deleted: false, text: "SECRETWORD rests." });
        expect((await db().highlights.get("h1"))?.note).toBe("SECRETWORD note");
        expect((await db().highlights.get("h2"))).toMatchObject({ note: "a week of work", deleted: false });
        expect((await db().cards.get("c1"))).toMatchObject({ front: "SECRETWORD?", deleted: false, docId: doc.id });
      }
    }
  });

  it("keeps what was written offline on a note or a remark deleted for good elsewhere", async () => {
    const { send } = server();
    const { on, sync } = await two(send);
    on("b");
    const pad = (await db().notes.get("pad"))!;
    await saveNote({ ...pad, text: "three pages written offline" });
    await mark("h1", pad.docId, "a long remark written offline");
    on("a");
    await removeNote("pad");
    await removeHighlight("h1");
    await deleteForGood([{ table: "notes", id: "pad" }, { table: "highlights", id: "h1" }]);
    await sync();
    on("b");
    expect((await sync()).recovered).toHaveLength(2);
    expect(isGone(await db().notes.get("pad"))).toBe(true);
    expect((await recovered()).join()).toContain("three pages written offline");
    expect((await recovered()).join()).toContain("a long remark written offline");
  });

  it("keeps a highlight another device sent before it heard, which was never counted", async () => {
    const { send, rows } = server();
    const { doc, on, sync } = await two(send);
    on("b");
    await mark("late", doc.id);
    await sync();
    on("a");
    await forGood(doc.id);
    await sync();
    expect(await db().highlights.get("late")).toMatchObject({ text: "SECRETWORD", deleted: false });
    expect((await unpackRow(rows.get("highlights:late")!) as { deleted?: boolean }).deleted).toBe(false);
  });

  it("sends an item before what belongs to it, so a backup brought back arrives whole", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    for (let i = 0; i < 80; i++) await addCard({ id: `x${i}`, front: `q${i}`, back: "a", docId: doc.id });
    const file = new File([await (await exportAll()).text()], "backup.json");
    await sync(); on("b"); await sync();
    on("a");
    await forGood(doc.id);
    await sync(); on("b"); await sync();
    on("a");
    await importAll(file);
    const sent: string[] = [];
    let pushes = 0;
    await expect(synchronize(db(), (async (request: SyncRequest) => {
      if (request.action === "push") { if (pushes++) throw new Error("connection lost"); sent.push(...request.writes.map((w) => w.table)); }
      return send(request);
    }) as Transport)).rejects.toThrow("connection lost");
    expect(sent[0]).toBe("docs");
    on("b");
    await sync();
    on("a");
    await sync();
    for (const who of ["a", "b"] as const) {
      on(who); await sync();
      expect((await db().docs.get(doc.id))?.title).toBe("On rest");
      expect((await db().cards.where("docId").equals(doc.id).toArray()).filter((c) => !c.deleted)).toHaveLength(81);
    }
  });

  it("keeps a marker that an older version made into an empty row", async () => {
    const { send, rows } = server();
    const { doc, sync } = await two(send);
    await forGood(doc.id);
    await sync();
    for (const key of [`docs:${doc.id}`, "highlights:h1", "notes:pad"]) {
      const { rev, table, id, ...sentRow } = rows.get(key)!, row = await unpackRow({ ...sentRow, ...({ table, id } as object) }) as Record<string, unknown>;
      await send({ action: "push", library: "one", writes: [{ ...await packRow({ ...row, deleted: false, updatedAt: Date.now() + 10 } as never), table, id, v: crypto.randomUUID(), base: rev }] });
    }
    await sync();
    for (const row of [await db().docs.get(doc.id), await db().highlights.get("h1"), await db().notes.get("pad")]) expect(isGone(row)).toBe(true);
    expect(await unpackRow(rows.get(`docs:${doc.id}`)!)).toMatchObject({ deleted: true, gone: true });
  });

  it("brings a backup's copy back to the other devices too", async () => {
    const { send } = server();
    const a = `gone-r-${n}`, b = `gone-s-${n}`;
    setCurrentUser(a);
    const doc = await library();
    const file = new File([await (await exportAll()).text()], "backup.json");
    await synchronize(db(), send);
    await removeDoc(doc.id);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    await synchronize(db(), send);
    setCurrentUser(b);
    await synchronize(db(), send);
    setCurrentUser(a);
    await importAll(file);
    await synchronize(db(), send);
    setCurrentUser(b);
    await synchronize(db(), send);
    expect((await db().docs.get(doc.id))?.title).toBe("On rest");
    expect((await db().highlights.get("h1"))?.note).toBe("SECRETWORD note");
  });

  // ── Nothing the person did not choose is erased ──
  const settle = async (on: (who: "a" | "b") => void, sync: () => Promise<unknown>, order: ("a" | "b")[] = ["a", "b", "a", "b"]) => { for (const who of order) { on(who); await sync(); } };
  const notes = async () => (await listNotes()).map((x) => x.text).join("\n");
  const bookIn = async (on: (who: "a" | "b") => void, sync: () => Promise<unknown>) => {
    on("a");
    const book = await saveDoc(newDoc({ title: "Book", sourceKey: "book" }));
    await settle(on, sync);
    on("a");
    return book;
  };
  const move = async (to: string) => {
    const h = (await db().highlights.get("h1"))!;
    await write((d) => d.transaction("rw", MOVE_TABLES(d), async () => { await moveHighlights(d, [[h, { start: 0, end: 10, text: h.text, prefix: "", suffix: "", section: "" }]], to); }));
  };

  it("leaves a note that was promised to stay, though another device had since thrown it away", async () => {
    for (const bSyncsFirst of [true, false]) {
      n++;
      const { send } = server();
      const { doc, on, sync } = await two(send);
      await removeDoc(doc.id);
      await settle(on, sync);
      on("b");
      await removeNote("pad");
      if (bSyncsFirst) await sync();
      on("a");
      await deleteForGood([{ table: "docs", id: doc.id }]);
      await settle(on, sync);
      for (const who of ["a", "b"] as const) {
        on(who);
        expect(await db().notes.get("pad"), who).toMatchObject({ title: "SECRETWORD pad", deleted: true });
        expect((await listTrash()).map((x) => x.id)).toEqual(["pad"]);
      }
    }
  });

  it("brings everything back with an item that was retitled elsewhere, on every device", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    on("b");
    await mark("late", doc.id, "added elsewhere");
    await addCard({ id: "late-card", front: "Q", back: "A", docId: doc.id });
    await sync();
    await updateDoc(doc.id, { title: "Retitled" });
    on("a");
    await forGood(doc.id);
    await settle(on, sync);
    for (const who of ["a", "b"] as const) {
      on(who);
      expect(await db().docs.get(doc.id), who).toMatchObject({ title: "Retitled", deleted: false });
      expect((await db().highlights.get("late")), who).toMatchObject({ note: "added elsewhere", deleted: false });
      expect((await db().cards.get("late-card")), who).toMatchObject({ front: "Q", deleted: false });
    }
  });

  it("keeps a highlight moved into a book that another device deletes without knowing", async () => {
    for (const synced of [true, false]) {
      n++;
      const { send } = server();
      const { on, sync } = await two(send);
      const book = await bookIn(on, sync);
      await move(book.id);
      if (synced) await sync();
      on("b");
      await removeDoc(book.id);
      await deleteForGood([{ table: "docs", id: book.id }]);
      await settle(on, sync, ["b", "a", "b", "a"]);
      for (const who of ["a", "b"] as const) {
        on(who);
        expect(await db().highlights.get("h1"), `${who}, moved ${synced ? "and sent" : "offline"}`).toMatchObject({ docId: book.id, note: "SECRETWORD note", deleted: false });
      }
      // Never sent, so certainly never counted: the remark is put in sight as well.
      if (!synced) expect(await recovered()).toHaveLength(1);
    }
  });

  it("keeps what was written offline on a bookmark, a card from a highlight and a card then thrown away", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    await addBookmark({ id: "b1", docId: doc.id, offset: 1, snippet: "there" });
    await addCard({ id: "h1:card", front: "SECRETWORD", back: "", docId: doc.id, highlightId: "h1" });
    await settle(on, sync);
    on("b");
    await updateBookmark("b1", { note: "words on a bookmark" });
    await updateCard("h1:card", { back: "my own long answer" });
    await updateCard("c1", { back: "rewritten, then thrown away" });
    await removeCard("c1");
    on("a");
    await forGood(doc.id);
    await settle(on, sync);
    for (const words of ["words on a bookmark", "my own long answer", "rewritten, then thrown away"]) expect(await notes()).toContain(words);
  });

  it("keeps words another device had sent on a card it then threw away", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    on("b");
    await updateCard("c1", { back: "sent, then thrown away" });
    await removeCard("c1");
    await sync();
    on("a");
    await forGood(doc.id);
    await settle(on, sync);
    expect(await notes()).toContain("sent, then thrown away");
  });

  it("makes no recovered note where nothing was written, and reaches the other device", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    on("b");
    await putHighlight({ ...(await db().highlights.get("h1"))!, color: "blue" });
    await gradeCard("c1", "good");
    on("a");
    await forGood(doc.id);
    await settle(on, sync);
    for (const who of ["a", "b"] as const) {
      on(who);
      expect([isGone(await db().highlights.get("h1")), isGone(await db().cards.get("c1"))]).toEqual([true, true]);
      expect((await db().notes.toArray()).filter((x) => x.id.startsWith("recovered:"))).toEqual([]);
    }
  });

  it("makes no recovered note of chosen words when the sending was cut off half way", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    for (let i = 0; i < 80; i++) await mark(`m${i}`, doc.id, "SECRETWORD remark");
    await settle(on, sync);
    on("a");
    await forGood(doc.id);
    let pushes = 0;
    await expect(synchronize(db(), (async (request: SyncRequest) => {
      if (request.action === "push" && pushes++) throw new Error("connection lost");
      return send(request);
    }) as Transport)).rejects.toThrow("connection lost");
    on("b");
    await sync();
    expect(await recovered()).toEqual([]);
    await settle(on, sync);
    for (const who of ["a", "b"] as const) {
      on(who);
      expect((await db().highlights.toArray()).every(isGone), who).toBe(true);
      expect(await recovered()).toEqual([]);
    }
  });

  it("keeps words written after the item came back and was deleted again", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    const file = new File([await (await exportAll()).text()], "backup.json");
    for (const words of ["first words", "second words"]) {
      on("b");
      await mark("h1", doc.id, words);
      on("a");
      await forGood(doc.id);
      await settle(on, sync);
      expect(await notes(), words).toContain(words);
      on("a");
      await importAll(file);
      await settle(on, sync);
    }
  });

  it("keeps a card's wording that lost a clash and was never seen by the device that deleted", async () => {
    const { send } = server();
    const { doc, on, sync } = await two(send);
    await updateCard("c1", { back: "the mac’s answer" });
    await new Promise((r) => setTimeout(r, 5));
    on("b");
    await updateCard("c1", { back: "the phone’s answer" });
    on("a");
    await sync();
    await new Promise((r) => setTimeout(r, 5));
    await updateCard("c1", { back: "the mac’s last answer" });
    await sync();
    on("b");
    await sync();
    on("a");
    await sync();
    await forGood(doc.id);
    await settle(on, sync);
    on("b");
    expect(await notes()).toContain("the phone’s answer");
  });

  it("erases only what was counted when the question was asked", async () => {
    const doc = await library();
    await removeDoc(doc.id);
    const targets = [{ table: "docs" as const, id: doc.id }];
    await whatGoes(targets);
    // Another device's highlight arrives while the question is open.
    await db().highlights.put({ ...(await db().highlights.get("h1"))!, id: "since", note: "not counted" });
    await deleteForGood(targets);
    expect((await db().highlights.get("since"))?.note).toBe("not counted");
    expect(isGone(await db().highlights.get("h1"))).toBe(true);
  });
});
