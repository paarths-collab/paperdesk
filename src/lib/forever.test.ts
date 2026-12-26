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
import { listDocs, listNotes, newNote, putHighlight, removeDoc, removeHighlight, saveDoc, saveNote, setPosition, updateDoc, docPlaces, allHighlights, type NewDoc } from "./repo";
import { addCard, saveSession, addTask, allCards, filesSize, getKept, keep, putFile } from "./study";
import { synchronize, type Transport } from "./syncEngine";
import { COLLECTIONS, type Change, type SyncRequest } from "./syncProtocol";
import { listTrash, restoreFromTrash } from "./trash";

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
    return { library: "one", changes: changes.slice(0, 100), more: changes.length > 100, collections: [...COLLECTIONS] };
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
    await removeDoc(doc.id);
    await snapshotLibrary(true);
    expect(await whatGoes([{ table: "docs", id: doc.id }])).toEqual({ names: ["On rest"], items: 1, highlights: 1, notes: 1, cards: 1, actions: 1 });
    await deleteForGood([{ table: "docs", id: doc.id }]);
    expect(await holds(db())).not.toContain("SECRETWORD");
    expect(says((await db().docs.get(doc.id))!)).toEqual(["deleted", "gone", "id", "kind", "updatedAt"]);
    expect(says((await db().highlights.get("h1"))!)).toEqual(["color", "deleted", "gone", "id", "updatedAt"]);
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
    await removeDoc(doc.id);
    await snapshotLibrary(true);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    const backup = await (await exportAll()).text();
    expect(backup).not.toContain(doc.id);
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
    await removeDoc(doc.id);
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
  it("wins over what a device that was away wrote, and says so once", async () => {
    const { send, rows } = server();
    const here = `gone-mac-${n}`, away = `gone-phone-${n}`;
    setCurrentUser(here);
    const doc = await library();
    await synchronize(db(), send);
    const phone = openUserDB(away);
    await synchronize(phone, send);
    expect((await phone.docs.get(doc.id))?.title).toBe("On rest");

    setCurrentUser(away);
    await mark("late", doc.id, "SECRETWORD written while away");
    await updateDoc(doc.id, { title: "SECRETWORD renamed while away" });

    setCurrentUser(here);
    await removeDoc(doc.id);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    await synchronize(db(), send);
    for (const key of [`docs:${doc.id}`, "highlights:h1", "cards:c1"]) expect(rows.has(key)).toBe(true);

    setCurrentUser(away);
    const first = await synchronize(db(), send);
    expect(first.lost).toEqual(["SECRETWORD renamed while away"]);
    expect((await synchronize(db(), send)).lost).toBeUndefined();
    expect(await holds(db())).not.toContain("SECRETWORD");
    expect(isGone(await db().highlights.get("late"))).toBe(true);

    setCurrentUser(here);
    await synchronize(db(), send);
    expect(isGone(await db().docs.get(doc.id))).toBe(true);
    expect(await holds(db())).not.toContain("SECRETWORD");
  });

  it("takes along words a third device sent before it heard", async () => {
    const { send } = server();
    setCurrentUser(`gone-a-${n}`);
    const doc = await library();
    await synchronize(db(), send);
    const third = `gone-c-${n}`;
    setCurrentUser(third);
    await synchronize(db(), send);
    await mark("late", doc.id, "SECRETWORD");
    await synchronize(db(), send);
    setCurrentUser(`gone-a-${n}`);
    await removeDoc(doc.id);
    await deleteForGood([{ table: "docs", id: doc.id }]);
    await synchronize(db(), send);
    expect(isGone(await db().highlights.get("late"))).toBe(true);
    expect(await holds(db())).not.toContain("SECRETWORD");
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
});
