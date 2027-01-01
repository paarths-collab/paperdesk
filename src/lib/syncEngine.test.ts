import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { startTestPostgres } from "../../scripts/test-postgres.mjs";
import { initializeDatabase, closeDatabases, takeDatabaseUsage, readDatabaseUsage } from "../../worker/postgres";
import { recordSpend, overview } from "../../worker/aiAccount";
import { handleRequest } from "../../worker";
import { markerOf } from "./forever";
import { openUserDB, setCurrentUser, type ReaderDB } from "./db";
import { edition, grantKey } from "./hermesGrants";
import { normalizeDoc, normalizeFolder, normalizeHighlight, normalizeNote, normalizePosition, queue } from "./repo";
import { readAll, synchronize, waitingTooLong, type Transport } from "./syncEngine";
import type { Page, SyncRequest } from "./syncProtocol";
import { unpackRow } from "./wire";

let mac: ReaderDB, phone: ReaderDB, connection: string;
let cluster: Awaited<ReturnType<typeof startTestPostgres>>;
beforeAll(async () => { cluster = await startTestPostgres(); }, 30000);
afterAll(async () => { await cluster?.stop(); }, 30000);
const key = "test-only-" + "x".repeat(36);
const request = (input: unknown, auth = key, url = connection) => handleRequest(new Request("https://test.example/api/sync", {
  method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + auth }, body: JSON.stringify(input),
}), { READER_ACCESS_KEY: key, NEON_DATABASE_URL: url });
const send: Transport = async input => {
  const response = await request(input);
  if (!response.ok) throw new Error("Sync error " + response.status);
  return response.json();
};
beforeEach(async () => {
  connection = await cluster.createDatabase();
  await initializeDatabase(connection);
  mac = openUserDB(crypto.randomUUID());
  phone = openUserDB(crypto.randomUUID());
});
afterEach(async () => {
  await Promise.all([mac.delete(), phone.delete()]);
  await closeDatabases();
});
async function edit(d: ReaderDB, text: string, deleted = false) {
  const note = normalizeNote({ id: "abc", text, title: text, doc: { type: "doc", content: [{ type: "text", text }] }, updatedAt: Date.now(), deleted });
  await d.notes.put(note);
  await queue(d, "notes", note.id);
}
it("requires private access, checks request shape and refuses writes to another database", async () => {
  const input = { action: "pull", after: 0, library: "" };
  expect((await request(input, "")).status).toBe(401);
  expect((await request(input, "wrong")).status).toBe(401);
  expect((await request({ ...input, after: -1 })).status).toBe(400);
  expect((await request({ action: "push", library: "invalid", writes: [{}] })).status).toBe(400);
  expect((await request({ ...input, library: "other" })).status).toBe(409);
});
it("enrols existing unqueued data, then syncs both ways including deletes and restores", async () => {
  await mac.docs.put(normalizeDoc({ id: "d", title: "Black holes", html: "<p>Sun</p>", updatedAt: 1 }));
  await mac.folders.put(normalizeFolder({ id: "f", name: "Space", updatedAt: 2 }));
  await mac.highlights.put(normalizeHighlight({ id: "h", docId: "d", text: "Sun", updatedAt: 3 }));
  await mac.positions.put(normalizePosition({ docId: "d", offset: 10, updatedAt: 4 }));
  await synchronize(mac, send);
  await edit(phone, "offline");
  await synchronize(phone, send);
  expect((await phone.docs.get("d"))?.html).toBe("<p>Sun</p>");
  expect((await phone.highlights.get("h"))?.text).toBe("Sun");
  expect((await phone.folders.get("f"))?.name).toBe("Space");
  expect((await phone.positions.get("d"))?.offset).toBe(10);
  await synchronize(mac, send);
  expect((await mac.notes.get("abc"))?.text).toBe("offline");
  await edit(mac, "offline", true);
  await synchronize(mac, send);
  await synchronize(phone, send);
  expect((await phone.notes.get("abc"))?.deleted).toBe(true);
  await edit(phone, "restored");
  await synchronize(phone, send);
  await synchronize(mac, send);
  expect((await mac.notes.get("abc"))?.text).toBe("restored");
  expect(await mac.outbox.count()).toBe(0);
});
it("retains both concurrent note edits, including when a stale push races a remote write", async () => {
  await edit(mac, "start");
  await synchronize(mac, send);
  await synchronize(phone, send);
  await edit(mac, "Mac");
  await edit(phone, "Phone");
  let race = true;
  const result = await synchronize(phone, async input => {
    if (input.action === "push" && race) { race = false; await synchronize(mac, send); }
    return send(input);
  });
  expect(result.conflicts).toBe(1);
  expect((await phone.revisions.toArray())[0].row.text).toBe("Phone");
  await synchronize(mac, send);
  for (const d of [phone, mac]) expect((await d.notes.toArray()).map(n => n.text).sort()).toEqual(["Mac", "Phone"]);
});
it("preserves edits made during upload and recovers from a lost acknowledgement", async () => {
  await edit(mac, "original");
  await expect(synchronize(mac, async input => {
    const result = await send(input);
    if (input.action === "push") { await edit(mac, "newer"); throw new Error("connection lost"); }
    return result;
  })).rejects.toThrow("connection lost");
  expect(await mac.outbox.count()).toBe(1);
  await synchronize(mac, send);
  await synchronize(phone, send);
  expect(await phone.notes.count()).toBe(1);
  expect((await phone.notes.get("abc"))?.text).toBe("newer");
});
it("pages large libraries, never commits a corrupt page, and pins its server ID", async () => {
  await mac.notes.bulkPut(Array.from({ length: 85 }, (_, i) => normalizeNote({ id: String(i), text: "Page " + i, updatedAt: 1 })));
  await synchronize(mac, send);
  await expect(synchronize(phone, async (input: SyncRequest) => {
    const page = await send(input) as Page;
    page.changes[2].checksum = "0".repeat(64);
    return page;
  })).rejects.toThrow(/integrity/);
  expect(await phone.notes.count()).toBe(0);
  await synchronize(phone, send);
  expect(await phone.notes.count()).toBe(85);
  const other = await cluster.createDatabase();
  await initializeDatabase(other);
  await expect(synchronize(phone, async input => {
    const response = await request(input, key, other);
    if (response.status === 409) throw new Error("different library");
    return response.json();
  })).rejects.toThrow(/different library/);
});

// ── Saved words, and versions of the app from before they existed ──
const CURSOR = "sync:v1:cursor";
const lookup = { meaning: "Turned down.", sentence: "He was rebuffed." };
async function word(d: ReaderDB, id = "w", over: object = {}) {
  await d.highlights.put(normalizeHighlight({ id, docId: "d", text: "rebuffed", start: 4, end: 12, lookup, updatedAt: 1, ...over }));
  await queue(d, "highlights", id);
}
const savedCursor = async (d: ReaderDB) => (await d.meta.get(CURSOR))?.value as { library: string; after: number; all?: boolean };
/** What older code leaves behind: rows without the meaning, recorded as up to date, and a cursor that says nothing of having read all. */
async function oldPull(d: ReaderDB, alsoDrops: string[] = []) {
  const { library = "", after = 0 } = (await savedCursor(d)) ?? {};
  const page = await send({ action: "pull", library, after }) as Page;
  for (const change of page.changes) {
    const { lookup: _dropped, ...row } = await unpackRow(change) as Record<string, unknown>;
    for (const field of alsoDrops) delete row[field];
    await (d[change.table] as any).put(row);
    await d.meta.put({ key: "sync:v1:row:" + change.table + ":" + change.id, value: { rev: change.rev } });
  }
  await d.meta.put({ key: CURSOR, value: { library: page.library, after: page.changes.at(-1)?.rev ?? after } });
}
/** The word removed and then deleted for good, on this device. */
async function forget(d: ReaderDB, id: string) {
  await d.highlights.update(id, { deleted: true, updatedAt: 5 });
  await queue(d, "highlights", id);
  await d.highlights.put(markerOf("highlights", id, 6) as never);
  await queue(d, "highlights", id);
}
/** Runs a sync and counts its requests. */
async function counted(d: ReaderDB) {
  const pulls: number[] = []; let pushes = 0;
  const result = await synchronize(d, input => {
    if (input.action === "pull") { pulls.push(input.after); expect(Object.keys(input).sort()).toEqual(["action", "after", "collections", "library"]); }
    else pushes++;
    return send(input);
  });
  return { ...result, pulls, pushes };
}

it("syncs a saved word's meaning between two devices", async () => {
  await word(mac);
  await synchronize(mac, send);
  await synchronize(phone, send);
  expect(await phone.highlights.get("w")).toEqual(await mac.highlights.get("w"));
  expect((await phone.highlights.get("w"))?.lookup).toEqual(lookup);
});
it("puts back meanings an older version dropped, once, and again after an old tab interferes", async () => {
  await word(mac);
  await mac.highlights.put(normalizeHighlight({ id: "plain", docId: "d", text: "line", note: "mine", updatedAt: 1 }));
  await queue(mac, "highlights", "plain");
  await synchronize(mac, send);
  await oldPull(phone);
  expect(await phone.highlights.get("w")).not.toHaveProperty("lookup");

  const first = await counted(phone);
  expect(first).toMatchObject({ conflicts: 0, pushes: 0 });
  expect(first.pulls).toContain(0);
  expect(await phone.highlights.toArray()).toEqual(await mac.highlights.toArray());
  // Settled: the next sync asks once, from where it got to.
  expect((await counted(phone)).pulls).toEqual([2]);

  await word(mac, "w2");
  await synchronize(mac, send);
  await oldPull(phone);
  expect(await phone.highlights.get("w2")).not.toHaveProperty("lookup");
  expect(await counted(phone)).toMatchObject({ conflicts: 0, pushes: 0 });
  expect((await phone.highlights.get("w2"))?.lookup).toEqual(lookup);
  expect((await counted(phone)).pulls).toEqual([3]);
});
it("keeps every unsent edit through the repair, without a conflict", async () => {
  await word(mac);
  await word(mac, "gone");
  await edit(mac, "start");
  await synchronize(mac, send);
  await oldPull(phone);
  // Waiting to be sent from a device that has just been updated.
  const stripped = (await phone.highlights.get("w"))!;
  await phone.highlights.put({ ...stripped, note: "my own thought", updatedAt: 5 });
  await queue(phone, "highlights", "w");
  await phone.highlights.put({ ...(await phone.highlights.get("gone"))!, deleted: true, updatedAt: 5 });
  await queue(phone, "highlights", "gone");
  await phone.highlights.put(normalizeHighlight({ id: "new", docId: "d", text: "added offline", updatedAt: 5 }));
  await queue(phone, "highlights", "new");
  await edit(phone, "typed offline");

  expect(await counted(phone)).toMatchObject({ conflicts: 0, skipped: 0 });
  expect(await phone.outbox.count()).toBe(0);
  expect(await phone.revisions.count()).toBe(0);
  await synchronize(mac, send);
  for (const d of [phone, mac]) {
    expect(await d.highlights.get("w")).toMatchObject({ note: "my own thought", updatedAt: 5, lookup });
    expect(await d.highlights.get("gone")).toMatchObject({ deleted: true, lookup });
    expect((await d.highlights.get("new"))?.text).toBe("added offline");
    expect((await d.notes.toArray()).map(n => n.text)).toEqual(["typed offline"]);
  }
});
it("keeps an edit made while the library is being read again, and carries on after a lost connection", async () => {
  await mac.highlights.bulkPut(Array.from({ length: 70 }, (_, i) => normalizeHighlight({ id: String(i), docId: "d", text: "line " + i, updatedAt: 1 })));
  await synchronize(mac, send);
  await word(mac);
  await synchronize(mac, send);
  await oldPull(phone);
  await oldPull(phone);
  let calls = 0;
  await expect(synchronize(phone, async input => {
    // The check at the old place, then the first page from the start. The word is on the page after that.
    if (++calls === 3) {
      await phone.highlights.put({ ...(await phone.highlights.get("w"))!, note: "typed just now", updatedAt: 9 });
      await queue(phone, "highlights", "w");
      throw new Error("connection lost");
    }
    return send(input);
  })).rejects.toThrow("connection lost");
  expect(await phone.highlights.get("w")).not.toHaveProperty("lookup");
  const resumed = await counted(phone);
  expect(resumed.conflicts).toBe(0);
  // It goes on from where it got to. (Later, the tables an old cursor says nothing of are read from the start.)
  expect(resumed.pulls[0]).toBeGreaterThan(0);
  await synchronize(mac, send);
  for (const d of [phone, mac]) expect(await d.highlights.get("w")).toMatchObject({ note: "typed just now", lookup });
  expect(await phone.highlights.count()).toBe(71);
});
it("repairs again before uploading when an old tab writes in the middle of a sync", async () => {
  await word(mac);
  await synchronize(mac, send);
  await synchronize(phone, send);
  await word(mac, "w2");
  await synchronize(mac, send);
  let raced = false;
  await synchronize(phone, async input => {
    const reply = await send(input);
    if (!raced) { raced = true; await oldPull(phone); }
    return reply;
  });
  expect((await phone.highlights.get("w2"))?.lookup).toEqual(lookup);
  expect((await savedCursor(phone)).all).toBe(true);
});
it("leaves a device alone when its server is an older copy or another library", async () => {
  await word(mac);
  await synchronize(mac, send);
  await oldPull(phone);
  const { library } = await savedCursor(phone);
  await phone.meta.put({ key: CURSOR, value: { library, after: 99 } });
  await edit(phone, "unsent");
  const before = [await phone.highlights.toArray(), await phone.notes.toArray(), await phone.outbox.toArray()];
  await expect(synchronize(phone, send)).rejects.toThrow("409");
  expect(await savedCursor(phone)).toEqual({ library, after: 99 });
  expect([await phone.highlights.toArray(), await phone.notes.toArray(), await phone.outbox.toArray()]).toEqual(before);
});

it("puts nothing back into a word deleted for good before the first sync after an update", async () => {
  await word(mac);
  await synchronize(mac, send);
  await oldPull(phone);
  await forget(phone, "w");
  await synchronize(phone, send);
  await synchronize(mac, send);
  for (const d of [phone, mac]) {
    const row = await d.highlights.get("w");
    expect(row).toMatchObject({ gone: true });
    expect(row).not.toHaveProperty("lookup");
  }
});
it("clears the earlier copies an older version kept of a word deleted for good, and keeps the unsent words", async () => {
  await word(mac);
  await synchronize(mac, send);
  await synchronize(phone, send);
  // The older version kept this device's losing row, without saying which side had lost.
  await phone.revisions.add({ id: "r1", table: "highlights", rowId: "w", reason: "sync-conflict", savedAt: 1, row: { ...(await phone.highlights.get("w"))!, note: "a remark of mine" } } as never);
  await forget(mac, "w");
  await synchronize(mac, send);
  // It blanked the row on receiving the marker, and knows nothing of `gone`.
  await oldPull(phone, ["gone"]);
  await synchronize(phone, send);
  expect(await phone.highlights.get("w")).toMatchObject({ gone: true });
  expect(await phone.revisions.where("[table+rowId]").equals(["highlights", "w"]).count()).toBe(0);
  expect(JSON.stringify(await Promise.all(phone.tables.map((t) => t.toArray())))).not.toContain(lookup.meaning);
  expect((await phone.notes.toArray()).map((n) => n.text).join()).toContain("a remark of mine");
});

it("claims daily allowances atomically across concurrent requests", async () => {
  const now = Date.UTC(2026, 1, 2);
  const results = await Promise.all(Array.from({ length: 12 }, () => takeDatabaseUsage(connection, "voice", 3, now)));
  expect(results.filter(n => n >= 0).sort()).toEqual([1, 2, 3]);
  expect(await readDatabaseUsage(connection, "2026-02-02")).toEqual({ voice: 3 });
  expect(await takeDatabaseUsage(connection, "voice", 3, now + 86400000)).toBe(1);
});

it("keeps shared AI spend and remaining credit consistent across concurrent devices", async () => {
  const env = { NEON_DATABASE_URL: connection };
  await overview(env, { creditCents: 100 });
  await Promise.all(Array.from({ length: 8 }, () => recordSpend(env, "gpt-transcribe", { usage: { seconds: 60 } })));
  await initializeDatabase(connection);
  const result = await overview(env);
  expect(result.credit?.nanos).toBe(964_000_000);
  expect(result.spend).toEqual([{ model: "gpt-transcribe", calls: 8, unpriced: 0, nanos: 36_000_000 }]);
});

// ── Tables added after the first version, and devices or servers that don't know them yet ──
const long = "All the quiet rooms were lit. ".repeat(8000);
/** A server from before the learning tables: it ignores the list of tables and refuses rows it doesn't know. */
const oldServer: Transport = async input => {
  const first = ["folders", "docs", "notes", "highlights", "positions"];
  if (input.action === "push" && input.writes.some(w => !first.includes(w.table))) throw new Error("Invalid sync changes.");
  const { collections: _asked, ...request } = input as SyncRequest & { collections?: unknown };
  const { collections: _kept, ...page } = await send(request as SyncRequest) as Page;
  return page;
};
/** Does something the way the app does on that device. */
const on = async <T,>(d: ReaderDB, work: () => Promise<T>): Promise<T> => {
  setCurrentUser(d.name.replace(/^reader-/, ""));
  try { return await work(); } finally { setCurrentUser(null); }
};

it("syncs flashcards, actions and kept results, and never sends them to a device that doesn't know them", async () => {
  const { addCard, addTask, keep, listCards } = await import("./study");
  const card = await on(mac, () => addCard({ front: "Q", back: "A" }));
  await on(mac, () => addTask({ text: "Do it" }));
  await on(mac, () => keep("", "digest", "", "short"));
  await edit(mac, "note");
  expect(await synchronize(mac, send)).toEqual({ conflicts: 0, skipped: 0 });
  await synchronize(phone, send);
  expect(await on(phone, () => listCards())).toEqual([card]);
  expect([await phone.tasks.count(), await phone.kept.count(), await phone.outbox.count()]).toEqual([1, 1, 0]);
  // An older app asks without a list: it only ever sees the first five tables.
  const page = await send({ action: "pull", library: "", after: 0 }) as Page;
  expect(page.changes.map(c => c.table)).toEqual(["notes"]);
  expect(page.more).toBe(false);
  expect((await request({ action: "pull", library: "", after: 0, collections: "all" })).status).toBe(400);
  expect((await send({ action: "pull", library: "", after: 0, collections: ["nonsense"] as never }) as Page).changes).toEqual([]);
});

it("waits with new rows while the server is older, and catches up on both sides once it is updated", async () => {
  const { addCard, listCards } = await import("./study");
  await edit(mac, "note");
  const card = await on(mac, () => addCard({ front: "Q", back: "A" }));
  // Nothing fails, nothing is dropped: the card stays queued.
  expect(await synchronize(mac, oldServer)).toEqual({ conflicts: 0, skipped: 0 });
  expect((await mac.outbox.toArray()).map(e => e.key)).toEqual(["cards:" + card.id]);
  await synchronize(phone, oldServer);
  expect(await phone.notes.count()).toBe(1);
  await synchronize(mac, send); // the server was updated
  expect(await mac.outbox.count()).toBe(0);
  await synchronize(phone, send);
  expect(await on(phone, () => listCards())).toEqual([card]);
  // And if the server goes back to the older version, sync goes on with what it knows.
  await edit(phone, "changed");
  expect(await synchronize(phone, oldServer)).toEqual({ conflicts: 0, skipped: 0 });
  await synchronize(mac, send);
  expect((await mac.notes.get("abc"))?.text).toBe("changed");
});

it("lets a device that synced with the older app catch up on tables it had skipped", async () => {
  const { addCards, listCards } = await import("./study");
  await edit(mac, "note");
  await synchronize(mac, send);
  // The phone read everything with the older app: its cursor stands at the head, without a list of tables.
  const first = await send({ action: "pull", library: "", after: 0 }) as Page;
  await synchronize(phone, send);
  await on(mac, () => addCards(Array.from({ length: 70 }, (_, i) => ({ front: "Q" + i, back: "" }))));
  await synchronize(mac, send);
  await edit(mac, "later");
  await synchronize(mac, send);
  const head = (await send({ action: "pull", library: "", after: 0 }) as Page).changes.at(-1)!.rev;
  await phone.meta.put({ key: "sync:v1:cursor", value: { library: first.library, after: head } });
  await phone.cards.clear();
  await synchronize(phone, send);
  expect(await on(phone, () => listCards())).toHaveLength(70);
  expect(((await phone.meta.get("sync:v1:cursor"))!.value as { has: string[]; catchUp?: unknown })).toMatchObject({ after: head, has: expect.arrayContaining(["docs", "cards", "kept"]) });
  expect(((await phone.meta.get("sync:v1:cursor"))!.value as { catchUp?: unknown }).catchUp).toBeUndefined();
});

it("joins places, answers and ticks from two devices without filing a conflict", async () => {
  const { addCard, addTask, gradeCard, updateTask } = await import("./study");
  const { markOpened, setPosition } = await import("./repo");
  const now = Date.now();
  const card = await on(mac, () => addCard({ front: "Q", back: "A", due: 1 }));
  const habit = await on(mac, () => addTask({ text: "Walk", repeat: "daily" }));
  await on(mac, () => setPosition({ docId: "d", offset: 10, snippet: "", progress: 0.1, updatedAt: 0 }));
  await synchronize(mac, send);
  await synchronize(phone, send);
  await on(mac, () => gradeCard(card.id, "good", now - 5000));
  await on(mac, () => updateTask(habit.id, { log: [1] }));
  await on(mac, () => setPosition({ docId: "d", offset: 500, snippet: "", progress: 0.5, updatedAt: 0 }));
  await new Promise(r => setTimeout(r, 5));
  await on(phone, () => gradeCard(card.id, "again", now));
  await on(phone, () => updateTask(habit.id, { log: [2] }));
  await on(phone, () => markOpened("d", now + 50)); // only looked at it: the mac's place is the newer one
  expect((await synchronize(mac, send)).conflicts).toBe(0);
  expect((await synchronize(phone, send)).conflicts).toBe(0);
  expect((await synchronize(mac, send)).conflicts).toBe(0);
  for (const d of [mac, phone]) {
    expect((await d.cards.get(card.id))).toMatchObject({ step: -1, history: [{ grade: "good" }, { grade: "again" }] });
    expect((await d.tasks.get(habit.id))!.log).toEqual([1, 2]);
    expect(await d.positions.get("d")).toMatchObject({ offset: 500, progress: 0.5, openedAt: now + 50 });
    expect([await d.revisions.count(), await d.outbox.count()]).toEqual([0, 0]);
  }
});

it("sends a long book once, keeps its text apart on every device, and carries progress with the place", async () => {
  const { getDoc, listDocs, saveDoc, setPosition, updateDoc } = await import("./repo");
  const book = { kind: "book" as const, title: "Long", author: "", siteName: "", url: "", sourceKey: "t:long", html: `<p>${long}</p>`, text: long, words: 1, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test" };
  const { id } = await on(mac, () => saveDoc(book));
  await synchronize(mac, send);
  await synchronize(phone, send);
  expect(await on(phone, () => getDoc(id))).toMatchObject({ text: long, html: `<p>${long}</p>` });
  expect((await on(phone, () => listDocs()))[0]).toMatchObject({ apart: true, html: "" });
  // Reading on sends the place alone.
  await on(phone, () => setPosition({ docId: id, offset: 900, snippet: "", progress: 0.4, updatedAt: 0 }));
  const sent: string[] = [];
  await synchronize(phone, async input => { if (input.action === "push") sent.push(...input.writes.map(w => w.table)); return send(input); });
  expect(sent).toEqual(["positions"]);
  await synchronize(mac, send);
  expect((await on(mac, () => getDoc(id)))!.progress).toBe(0.4);
  // Two titles at once: one wins, the other is kept without a second copy of the book.
  await on(mac, () => updateDoc(id, { title: "From the mac" }));
  await on(phone, () => updateDoc(id, { title: "From the phone" }));
  await on(phone, () => setPosition({ docId: id, offset: 1900, snippet: "", progress: 0.6, updatedAt: 0 }));
  await synchronize(mac, send);
  expect((await synchronize(phone, send)).conflicts).toBe(1);
  expect(await on(phone, () => getDoc(id))).toMatchObject({ title: "From the mac", text: long, progress: 0.6 });
  const [kept] = await phone.revisions.toArray();
  expect(kept.row).toMatchObject({ title: "From the phone", apart: true });
  expect(kept.row.text.length).toBeLessThan(1000);
  const { restoreRevision } = await import("./recovery");
  await on(phone, () => restoreRevision(kept.id));
  await synchronize(phone, send);
  await synchronize(mac, send);
  expect(await on(mac, () => getDoc(id))).toMatchObject({ title: "From the phone", text: long, progress: 0.6 });
  // Marking progress on both sides was never a clash.
  await on(mac, () => updateDoc(id, { done: true }));
  await on(phone, () => setPosition({ docId: id, offset: 5, snippet: "", progress: 0.7, updatedAt: 0 }));
  expect((await synchronize(mac, send)).conflicts + (await synchronize(phone, send)).conflicts + (await synchronize(mac, send)).conflicts).toBe(0);
  expect(await on(mac, () => getDoc(id))).toMatchObject({ done: true, progress: 0.7 });
});

// ── Two devices that changed the same thing ──
const item = (o: object = {}) => ({ id: "d", title: "Letter from the clinic", html: "<p>Sun</p>", text: "Sun", sourceKey: "file:x", updatedAt: 1, ...o });
const passage = (o: object = {}) => ({ id: "h", docId: "d", color: "mint", text: "Sun", start: 0, end: 3, updatedAt: 1, ...o });
/** The same library on the mac and the phone. */
async function together() {
  await mac.docs.put(normalizeDoc(item()));
  await mac.highlights.put(normalizeHighlight(passage()));
  await synchronize(mac, send);
  await synchronize(phone, send);
}
/** Changes a row the way any edit in the app does: put, stamped and queued. */
async function change(d: ReaderDB, table: "docs" | "highlights", patch: object) {
  const id = table === "docs" ? "d" : "h";
  await d[table].update(id, { ...patch, updatedAt: Date.now() });
  await queue(d, table, id);
}
/** Both sync until neither has anything left to say. */
async function settle(first: ReaderDB, second: ReaderDB) {
  const a = await synchronize(first, send), b = await synchronize(second, send);
  await synchronize(first, send);
  await synchronize(second, send);
  const waiting = (d: ReaderDB) => d.outbox.where("table").notEqual("settings").count(); // a device's own settings stay
  expect([await waiting(first), await waiting(second)]).toEqual([0, 0]);
  return a.conflicts + b.conflicts;
}
const orders = [["the mac syncs first", false], ["the phone syncs first", true]] as const;

it.each(orders)("keeps changes to different fields of one item and one highlight, when %s", async (_name, phoneFirst) => {
  await together();
  await change(mac, "docs", { noAi: true });
  await change(phone, "docs", { done: true });
  await change(mac, "highlights", { color: "blue", tags: ["light"] });
  await change(phone, "highlights", { note: "Ask Dr Rao on Friday.", tags: ["exam"] });
  expect(await settle(...(phoneFirst ? [phone, mac] : [mac, phone]) as [ReaderDB, ReaderDB])).toBe(0);
  for (const d of [mac, phone]) {
    expect(await d.docs.get("d")).toMatchObject({ noAi: true, done: true });
    const h = (await d.highlights.get("h"))!;
    expect([h.color, h.note, [...h.tags!].sort()]).toEqual(["blue", "Ask Dr Rao on Friday.", ["exam", "light"]]);
    expect(await d.revisions.count()).toBe(0);
  }
});

it.each(orders)("puts two remarks one under the other and keeps the losing title, when %s", async (_name, phoneFirst) => {
  await together();
  await change(mac, "highlights", { note: "From the mac." });
  await change(phone, "highlights", { note: "From the phone." });
  await change(mac, "docs", { title: "Mac title" });
  await change(phone, "docs", { title: "Phone title" });
  const [a, b] = phoneFirst ? [phone, mac] : [mac, phone];
  expect(await settle(a, b)).toBe(1);
  const notes = [mac, phone].map(async d => (await d.highlights.get("h"))!.note);
  expect(await Promise.all(notes)).toEqual(Array(2).fill(phoneFirst ? "From the phone.\nFrom the mac." : "From the mac.\nFrom the phone."));
  expect((await mac.docs.get("d"))!.title).toBe(phoneFirst ? "Phone title" : "Mac title");
  expect((await b.revisions.toArray()).map(r => r.row.title)).toEqual([phoneFirst ? "Mac title" : "Phone title"]);
});

it("keeps a rewritten answer when the card was practised elsewhere, and two colour names", async () => {
  const { addCard, gradeCard, updateCard } = await import("./study");
  const { getSettings, setSettings } = await import("./repo");
  const card = await on(mac, () => addCard({ front: "Q", back: "old", due: 1 }));
  await synchronize(mac, send);
  await synchronize(phone, send);
  await on(mac, () => updateCard(card.id, { back: "rewritten" }));
  await new Promise(r => setTimeout(r, 5));
  await on(phone, () => gradeCard(card.id, "good"));
  const name = (d: ReaderDB, color: string, label: string) => on(d, async () => {
    const { meanings } = await getSettings();
    await setSettings({ meanings: { ...meanings, [color]: { ...meanings[color], label } } });
  });
  // Neither device ever named a colour, so the two rows for the names are new on both.
  await name(mac, "yellow", "Central");
  await name(phone, "mint", "To do");
  expect(await settle(mac, phone)).toBe(0);
  for (const d of [mac, phone]) {
    expect(await d.cards.get(card.id)).toMatchObject({ back: "rewritten", reviews: 1, history: [{ grade: "good" }] });
    const { meanings } = await on(d, () => getSettings());
    expect([meanings.yellow.label, meanings.mint.label]).toEqual(["Central", "To do"]);
  }
  // Both rewrite the answer: the later one counts, and the other card is kept.
  await on(mac, () => updateCard(card.id, { back: "mac answer" }));
  await new Promise(r => setTimeout(r, 5));
  await on(phone, () => updateCard(card.id, { back: "phone answer" }));
  expect(await settle(mac, phone)).toBe(1);
  expect((await mac.cards.get(card.id))!.back).toBe("phone answer");
  expect((await phone.revisions.toArray()).map(r => [r.table, r.row.back])).toEqual([["cards", "mac answer"]]);
});

it.each(orders)("keeps the words of a note in sight when the other device removed it, when %s", async (_name, phoneFirst) => {
  await edit(mac, "start");
  await synchronize(mac, send);
  await synchronize(phone, send);
  await edit(mac, "start", true);
  await edit(phone, "written on the train");
  await settle(...(phoneFirst ? [phone, mac] : [mac, phone]) as [ReaderDB, ReaderDB]);
  for (const d of [mac, phone]) expect((await d.notes.toArray()).filter(n => !n.deleted).map(n => n.text)).toEqual(["written on the train"]);
});

it("joins three devices whatever the order", async () => {
  await together();
  const tablet = openUserDB(crypto.randomUUID());
  await synchronize(tablet, send);
  await change(mac, "docs", { noAi: true });
  await change(phone, "docs", { done: true });
  await change(tablet, "docs", { folderId: "f" });
  for (const d of [tablet, phone, mac, tablet, phone, mac]) await synchronize(d, send);
  for (const d of [mac, phone, tablet]) {
    expect(await d.docs.get("d")).toMatchObject({ noAi: true, done: true, folderId: "f" });
    expect(await d.outbox.count()).toBe(0);
  }
  await tablet.delete();
});

it("takes a lock switched off on purpose, also after an upload whose answer was lost", async () => {
  await together();
  await change(mac, "docs", { noAi: true });
  await expect(synchronize(mac, async input => {
    const result = await send(input);
    if (input.action === "push") throw new Error("connection lost");
    return result;
  })).rejects.toThrow("connection lost");
  await change(mac, "docs", { done: true });
  await change(phone, "docs", { title: "Renamed" });
  expect(await settle(phone, mac)).toBe(0);
  for (const d of [mac, phone]) expect(await d.docs.get("d")).toMatchObject({ noAi: true, done: true, title: "Renamed" });
  await change(phone, "docs", { noAi: false });
  await settle(phone, mac);
  for (const d of [mac, phone]) expect((await d.docs.get("d"))!.noAi).toBe(false);
});

it("leaves the lock and the tags alone when an older device sends a row without them", async () => {
  await together();
  await change(mac, "docs", { noAi: true, later: "field" });
  await change(mac, "highlights", { tags: ["exam"] });
  await synchronize(mac, send);
  // The older version rebuilds rows from the fields it knows, and has nothing of its own to merge.
  const { noAi: _, ...doc } = normalizeDoc(item({ done: true, updatedAt: Date.now() }));
  const { tags: __, ...mark } = normalizeHighlight(passage({ note: "Longer now", updatedAt: Date.now() }));
  await synchronize(phone, send);
  await phone.docs.put(doc as never);
  await phone.highlights.put(mark as never);
  await queue(phone, "docs", "d");
  await queue(phone, "highlights", "h");
  await synchronize(phone, send);
  await synchronize(mac, send);
  expect(await mac.docs.get("d")).toMatchObject({ done: true, noAi: true, later: "field" });
  expect(await mac.highlights.get("h")).toMatchObject({ note: "Longer now", tags: ["exam"] });
  expect(await mac.outbox.count()).toBe(0);
  // The server has them again, for every other device.
  const tablet = openUserDB(crypto.randomUUID());
  await synchronize(tablet, send);
  expect(await tablet.docs.get("d")).toMatchObject({ done: true, noAi: true, later: "field" });
  expect((await tablet.highlights.get("h"))!.tags).toEqual(["exam"]);
  await tablet.delete();
});

it("keeps the lock and the tags through the first edits on a device that was just updated", async () => {
  const { updateDoc, putHighlight } = await import("./repo");
  await together();
  await change(mac, "docs", { noAi: true });
  await change(mac, "highlights", { tags: ["exam"] });
  await synchronize(mac, send);
  await synchronize(phone, send);
  // As the former version left them: the rows without the two fields, and nothing known of the server's but its revision.
  const { noAi: _, ...doc } = (await phone.docs.get("d"))!;
  const { tags: __, ...mark } = (await phone.highlights.get("h"))!;
  await phone.docs.put(doc as never);
  await phone.highlights.put(mark as never);
  for (const k of ["sync:v1:row:docs:d", "sync:v1:row:highlights:h"]) await phone.meta.put({ key: k, value: { rev: ((await phone.meta.get(k))!.value as { rev: number }).rev } });
  await on(phone, () => updateDoc("d", { done: true }));
  // What the reader hands back has no list of tags either.
  await on(phone, () => putHighlight({ ...mark, note: "Longer now" }));
  await settle(phone, mac);
  for (const d of [mac, phone]) {
    expect(await d.docs.get("d")).toMatchObject({ done: true, noAi: true });
    expect(await d.highlights.get("h")).toMatchObject({ note: "Longer now", tags: ["exam"] });
  }
});

/** A device as the former version left it: the fields it didn't keep are gone, nothing is known of the server's rows but their revisions, and the place read has no mark. */
async function asFormer(d: ReaderDB) {
  const { noAi: _, ...doc } = (await d.docs.get("d"))!;
  const { tags: __, ...mark } = (await d.highlights.get("h"))!;
  await d.docs.put(doc as never);
  await d.highlights.put(mark as never);
  for (const k of ["sync:v1:row:docs:d", "sync:v1:row:highlights:h"]) await d.meta.put({ key: k, value: { rev: ((await d.meta.get(k))!.value as { rev: number }).rev } });
  const { all: ___, ...cursor } = (await d.meta.get("sync:v1:cursor"))!.value as Record<string, unknown>;
  await d.meta.put({ key: "sync:v1:cursor", value: cursor });
}

it("reads everything once more after the update, and hears of a lock and tags it had dropped", async () => {
  await together();
  await change(mac, "docs", { noAi: true });
  await change(mac, "highlights", { tags: ["exam"] });
  await edit(mac, "note");
  await synchronize(mac, send);
  await synchronize(phone, send);
  await asFormer(phone);
  expect(await readAll(phone)).toBe(false);
  const asked: number[] = [], pushed: unknown[] = [];
  const watched: Transport = async input => { if (input.action === "pull") asked.push(input.after); else pushed.push(input); return send(input); };
  // Cut off after the first page, it goes on from there the next time.
  await synchronize(phone, watched);
  expect([asked[0], pushed, await readAll(phone)]).toEqual([0, [], true]);
  expect(await phone.docs.get("d")).toMatchObject({ noAi: true });
  expect((await phone.highlights.get("h"))!.tags).toEqual(["exam"]);
  expect([await phone.outbox.count(), await phone.revisions.count()]).toEqual([0, 0]);
  asked.length = 0;
  await synchronize(phone, watched);
  expect(asked[0]).toBeGreaterThan(0); // only once
});

it("adds a first tag, given before anything was read again, to the tags the server has", async () => {
  const { putHighlight } = await import("./repo");
  await together();
  await change(mac, "docs", { noAi: true });
  await change(mac, "highlights", { tags: ["exam"] });
  await synchronize(mac, send);
  await synchronize(phone, send);
  await asFormer(phone);
  await on(phone, async () => putHighlight({ ...(await phone.highlights.get("h"))!, tags: ["mine"] }));
  await settle(phone, mac);
  for (const d of [mac, phone]) expect((await d.highlights.get("h"))!.tags).toEqual(["exam", "mine"]);
});

it("says nothing of a lock it was never told of, so an older row passed on can't take it off", async () => {
  const { updateDoc } = await import("./repo");
  const { noAi: _, ...old } = normalizeDoc(item({ noAi: false }));
  await mac.docs.put(old as never); // as an older version uploads it
  await synchronize(mac, send);
  await synchronize(phone, send);
  await on(phone, () => updateDoc("d", { done: true }));
  expect((await phone.docs.get("d"))!).not.toHaveProperty("noAi");
});

const removals = orders.flatMap(([name, phoneFirst]) => [[name, "the removal came first", phoneFirst], [name, "the removal came last", phoneFirst]] as const);
it.each(removals)("never lets a removal take rewritten words away unseen, when %s and %s", async (_name, when, phoneFirst) => {
  const { addCard, updateCard, removeCard, addTask, updateTask, removeTask } = await import("./study");
  const { removeHighlight, putHighlight } = await import("./repo");
  const card = await on(mac, () => addCard({ front: "Q", back: "old" })), task = await on(mac, () => addTask({ text: "old" }));
  await together();
  const remove = () => on(mac, async () => { await removeCard(card.id); await removeTask(task.id); await removeHighlight("h"); });
  const rewrite = () => on(phone, async () => {
    await updateCard(card.id, { back: "new answer" });
    await updateTask(task.id, { text: "new words" });
    await putHighlight({ ...(await phone.highlights.get("h"))!, note: "new remark" });
  });
  const removedFirst = when === "the removal came first";
  await (removedFirst ? remove() : rewrite());
  await new Promise(r => setTimeout(r, 5));
  await (removedFirst ? rewrite() : remove());
  expect(await settle(...(phoneFirst ? [phone, mac] : [mac, phone]) as [ReaderDB, ReaderDB])).toBe(3);
  const revisions = [...await mac.revisions.toArray(), ...await phone.revisions.toArray()];
  for (const [table, id, field, words] of [["cards", card.id, "back", "new answer"], ["tasks", task.id, "text", "new words"], ["highlights", "h", "note", "new remark"]] as const) {
    const [a, b] = [await mac[table].get(id) as any, await phone[table].get(id) as any];
    expect([a.deleted, a[field]]).toEqual([b.deleted, b[field]]);
    // Either the new words are what is there, or they are the version that was set aside.
    const kept = revisions.filter(r => r.table === table && r.reason === "sync-conflict").map(r => r.row as any);
    expect(kept).toHaveLength(1);
    expect(a.deleted ? kept[0][field] : a[field]).toBe(words);
    // The small study rows go by what was done later.
    if (table !== "highlights") expect(a.deleted).toBe(!removedFirst);
  }
});

it("tells Recovery only what was really lost, not what the other device simply changed", async () => {
  await together();
  await change(mac, "docs", { title: "From the laptop", done: true });
  await new Promise(r => setTimeout(r, 5));
  await change(phone, "docs", { title: "From the phone", summary: "New here" });
  expect(await settle(mac, phone)).toBe(1);
  const kept = [...await mac.revisions.toArray(), ...await phone.revisions.toArray()].filter(r => r.reason === "sync-conflict");
  expect(kept.map(r => r.won)).toEqual([["title"]]);
  for (const d of [mac, phone]) expect(await d.docs.get("d")).toMatchObject({ done: true, summary: "New here" });
});

it("keeps an item removed that was marked as finished elsewhere", async () => {
  await together();
  await change(mac, "docs", { deleted: true });
  await change(phone, "docs", { done: true });
  expect(await settle(mac, phone)).toBe(0);
  for (const d of [mac, phone]) expect(await d.docs.get("d")).toMatchObject({ deleted: true, done: true });
});

it("keeps an item that is too long on its device, tries it again only when it changes, and syncs the rest", async () => {
  const bytes = new Uint8Array(3_600_000);
  for (let i = 0; i < bytes.length; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536));
  const noise = Array.from(bytes, b => String.fromCharCode(33 + b % 90)).join("");
  await mac.docs.put(normalizeDoc(item({ id: "big", text: noise, html: "" })));
  await queue(mac, "docs", "big");
  await edit(mac, "note");
  expect(await synchronize(mac, send)).toEqual({ conflicts: 0, skipped: 0 });
  expect((await waitingTooLong(mac)).map(e => e.key)).toEqual(["docs:big"]);
  await synchronize(phone, send);
  expect([await phone.notes.count(), await phone.docs.count()]).toEqual([1, 0]);
  const sizes: number[] = [];
  const counting: Transport = async input => { if (input.action === "push") sizes.push(input.writes.length); return send(input); };
  await synchronize(mac, counting);
  expect(sizes).toEqual([]);
  await mac.docs.update("big", { text: "short now", updatedAt: Date.now() });
  await queue(mac, "docs", "big");
  await synchronize(mac, counting);
  expect(sizes).toEqual([1]);
  expect(await waitingTooLong(mac)).toEqual([]);
});

it("removes device-local coaching permission when privacy restrictions arrive from another device", async () => {
  const key = "hermes:allow:book";
  await mac.meta.put({ key, value: { token: "local" } });
  await phone.docs.put(normalizeDoc({ id: "book", title: "A book", noAi: true, updatedAt: 1 }));
  await synchronize(phone, send);
  await synchronize(mac, send);
  expect(await mac.meta.get(key)).toBeUndefined();
  await mac.meta.put({ key, value: { token: "local" } });
  const id = "library:settings:privacy";
  await phone.kept.put({ id, kind: "settings", key: "privacy", docId: "", data: { share: "passage" }, by: "", created: 1, updatedAt: 2, deleted: false });
  await queue(phone, "kept", id);
  await synchronize(phone, send);
  await synchronize(mac, send);
  expect(await mac.meta.get(key)).toBeUndefined();
  expect(await phone.meta.get(key)).toBeUndefined();
});

it("keeps permission for a synced title change but invalidates it when the reading goal changes", async () => {
  const a = normalizeDoc({ id: "guide", title: "A book", goal: "Focus", text: "Start here.", updatedAt: 1 });
  await phone.docs.put(a);
  await synchronize(phone, send);
  await synchronize(mac, send);
  const key = grantKey(a.id);
  await mac.meta.put({ key, value: { token: "local", edition: edition((await mac.docs.get(a.id))!) } });
  for (const [n, goal] of ["Focus", "Exercise"].entries()) {
    await phone.docs.put({ ...a, title: "Renamed", goal, updatedAt: n + 2 });
    await queue(phone, "docs", a.id);
    await synchronize(phone, send);
    await synchronize(mac, send);
    expect(!!(await mac.meta.get(key))).toBe(n === 0);
  }
});
