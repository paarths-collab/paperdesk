// Long texts kept apart from the list, and the reading state that travels with the place.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { APART_FROM, EXCERPT } from "./content";
import { db, setCurrentUser } from "./db";
import { exportAll, importAll, snapshotFiles } from "./exporter";
import { getDoc, getPosition, listDocs, markOpened, moveDocs, removeDoc, saveDoc, searchAll, setPosition, updateDoc, type NewDoc } from "./repo";
import { restoreSnapshot, restoreRevision, listRevisions, keepRevision, snapshotLibrary } from "./recovery";
import { listTrash, restoreFromTrash } from "./trash";

beforeEach(() => setCurrentUser(`content-${crypto.randomUUID()}`));
const item = (over: Partial<NewDoc> = {}): NewDoc => ({
  kind: "book", title: "A short thing", author: "Ada Lane", siteName: "", url: "", sourceKey: `t:${crypto.randomUUID()}`, html: "<p>Short.</p>", text: "Short.", words: 1,
  leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...over,
});
const long = "Chapter one. " + "All the quiet rooms were lit. ".repeat(4000) + "The needle was in the last line.";
const book = (over: Partial<NewDoc> = {}) => item({ title: "A long book", html: `<p>${long}</p>`, text: long, words: 24000, ...over });
const file = async (blob: Blob) => new File([await blob.text()], "backup.json", { type: "application/json" });

describe("long texts", () => {
  it("keeps a long text apart: lists get the start, getDoc gets all of it", async () => {
    expect(long.length * 2).toBeGreaterThan(APART_FROM);
    const saved = await saveDoc(book());
    expect(saved).toMatchObject({ html: `<p>${long}</p>`, text: long });
    expect(saved.apart).toBeUndefined();
    const [row] = await listDocs();
    expect(row).toMatchObject({ html: "", apart: true, words: 24000, title: "A long book" });
    expect(row.text).toBe(long.slice(0, EXCERPT));
    const whole = (await getDoc(saved.id))!;
    expect(whole).toEqual(saved);
    // A short one stays in its row.
    const short = await saveDoc(item());
    expect((await listDocs()).find((d) => d.id === short.id)).toEqual(short);
    expect(await db().contents.toCollection().primaryKeys()).toEqual([saved.id]);
  });

  it("changes details, folders and Trash without losing the text", async () => {
    const { id } = await saveDoc(book());
    await updateDoc(id, { title: "Renamed", done: true });
    await db().folders.put({ id: "f", name: "Books", parentId: "", created: 1, updatedAt: 1, deleted: false });
    await moveDocs([id], "f");
    await removeDoc(id);
    expect(await listTrash()).toMatchObject([{ id, canRestore: true }]);
    await restoreFromTrash("docs", id);
    const d = (await getDoc(id))!;
    expect(d).toMatchObject({ title: "Renamed", done: true, folderId: "f", text: long, html: `<p>${long}</p>` });
    // Adding the same thing again brings back the same item, with its new text.
    await removeDoc(id);
    const again = await saveDoc(book({ sourceKey: d.sourceKey, text: long + " More." }));
    expect(again.id).toBe(id);
    expect((await getDoc(id))!.text).toBe(long + " More.");
  });

  it("replaces the text on purpose, and moves it back into the row when it is short again", async () => {
    const { id } = await saveDoc(book());
    await updateDoc(id, { text: long.replace("quiet", "loud") });
    expect((await getDoc(id))!).toMatchObject({ html: `<p>${long}</p>`, text: long.replace("quiet", "loud") });
    await updateDoc(id, { html: "<p>Cut.</p>", text: "Cut." });
    expect((await listDocs())[0]).toMatchObject({ html: "<p>Cut.</p>", text: "Cut." });
    expect((await listDocs())[0].apart).toBeUndefined();
    expect(await db().contents.count()).toBe(0);
  });

  it("is found by words anywhere in the text", async () => {
    const { id } = await saveDoc(book());
    await saveDoc(item());
    expect((await searchAll("needle last")).docs.map((d) => d.id)).toEqual([id]);
    expect((await searchAll("ADA quiet")).docs.map((d) => d.id)).toEqual([id]);
    expect((await searchAll("needle haystack")).docs).toEqual([]);
  });

  it("goes whole into a backup, and comes back whole", async () => {
    const saved = await saveDoc(book());
    const backup = await file(await exportAll());
    expect(JSON.parse(await backup.text()).docs[0]).toEqual(saved);
    setCurrentUser(`content-${crypto.randomUUID()}`);
    expect(await importAll(backup)).toMatchObject({ docs: 1 });
    expect(await getDoc(saved.id)).toEqual(saved);
    expect((await listDocs())[0].apart).toBe(true);
  });

  it("stays out of snapshots, which still restore everything and download as a whole backup", async () => {
    const saved = await saveDoc(book());
    expect(await snapshotLibrary(true)).toEqual({ saved: true });
    const [snap] = await db().snapshots.toArray();
    expect(snap.size).toBeLessThan(long.length);
    await updateDoc(saved.id, { title: "Changed" });
    await saveDoc(item({ title: "Added since" }));
    const downloaded = await file((await snapshotFiles(snap.json))[0]);
    expect(await restoreSnapshot(snap.id)).toEqual({ restored: 1, trashed: 1 });
    expect(await getDoc(saved.id)).toMatchObject({ title: "A long book", text: long, html: `<p>${long}</p>` });
    // Nothing left to do the second time.
    expect(await restoreSnapshot(snap.id)).toEqual({ restored: 0, trashed: 0 });
    setCurrentUser(`content-${crypto.randomUUID()}`);
    expect(await importAll(downloaded)).toMatchObject({ docs: 1 });
    expect((await getDoc(saved.id))!.text).toBe(long);
  });

  it("restores a snapshot from before texts were kept apart", async () => {
    const saved = await saveDoc(book());
    await db().snapshots.put({ id: "old", createdAt: 1, json: await (await exportAll()).text() });
    expect(await restoreSnapshot("old")).toEqual({ restored: 0, trashed: 0 }); // the same book, stored differently
    await updateDoc(saved.id, { text: "Short now.", html: "" });
    expect(await restoreSnapshot("old")).toEqual({ restored: 1, trashed: 0 });
    expect(await getDoc(saved.id)).toMatchObject({ text: long, html: `<p>${long}</p>` });
  });

  it("keeps the text there is when a snapshot's long text was replaced by a short one since", async () => {
    const saved = await saveDoc(book());
    await snapshotLibrary(true);
    const [snap] = await db().snapshots.toArray();
    await updateDoc(saved.id, { text: "Short now.", html: "<p>Short now.</p>", title: "New title" });
    await restoreSnapshot(snap.id);
    expect(await getDoc(saved.id)).toMatchObject({ title: "A long book", text: "Short now.", html: "<p>Short now.</p>" });
  });

  it("restores an earlier version of a long item, whole or without its text", async () => {
    const saved = await saveDoc(book());
    await db().transaction("rw", db().revisions, async () => { await keepRevision(db(), "docs", { ...saved, title: "Earlier", text: "old", html: "" }, "sync-conflict"); });
    await restoreRevision((await listRevisions("docs", saved.id))[0].id);
    expect(await getDoc(saved.id)).toMatchObject({ title: "Earlier", text: "old", html: "" });
    // The long text it replaced is in the history, so it can come back too.
    const before = (await listRevisions("docs", saved.id)).find((r) => r.reason === "restore")!;
    expect(before.row.text).toBe(long);
    await restoreRevision(before.id);
    expect(await getDoc(saved.id)).toMatchObject({ title: "A long book", text: long });
  });
});

describe("the reading state", () => {
  it("travels with the place, so reading doesn't queue the item itself", async () => {
    const { id } = await saveDoc(book());
    await db().outbox.clear();
    await markOpened(id, 5000);
    await setPosition({ docId: id, offset: 40, snippet: "All the quiet", progress: 0.2, updatedAt: 0 });
    expect(await getDoc(id)).toMatchObject({ progress: 0.2, openedAt: 5000 });
    expect((await listDocs())[0]).toMatchObject({ progress: 0.2, openedAt: 5000, apart: true });
    expect(await getPosition(id)).toMatchObject({ offset: 40, progress: 0.2, openedAt: 5000 });
    expect((await db().outbox.toArray()).map((e) => e.key)).toEqual([`positions:${id}`]);
  });

  it("notes progress in steps of one percent, and when the end is reached", async () => {
    const { id } = await saveDoc(item());
    const at = async (progress: number) => { await setPosition({ docId: id, offset: 1, snippet: "", progress, updatedAt: 0 }); return (await getDoc(id))!.progress; };
    expect(await at(0.5)).toBe(0.5);
    expect(await at(0.505)).toBe(0.5);
    expect(await at(0.512)).toBe(0.512);
    expect(await at(0.975)).toBe(0.975);
    expect(await at(0.981)).toBe(0.981); // the end counts even when it is a small step
    expect(await at(0.1)).toBe(0.1); // going back counts too
  });

  it("opening an item doesn't pretend you moved, and a change to its progress by hand reaches the place", async () => {
    const { id } = await saveDoc(item());
    await markOpened(id, 100);
    expect((await getPosition(id))!.updatedAt).toBe(0);
    await setPosition({ docId: id, offset: 3, snippet: "rt", progress: 0.6, updatedAt: 0 });
    const place = (await getPosition(id))!;
    await markOpened(id, 200);
    expect(await getPosition(id)).toEqual({ ...place, openedAt: 200 });
    await updateDoc(id, { progress: 0, done: false });
    expect(await getPosition(id)).toMatchObject({ progress: 0, offset: 3 });
  });
});
