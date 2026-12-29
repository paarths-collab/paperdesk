import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { startTestPostgres } from "../../scripts/test-postgres.mjs";
import { initializeDatabase, closeDatabases, takeDatabaseUsage, readDatabaseUsage } from "../../worker/postgres";
import { recordSpend, overview } from "../../worker/aiAccount";
import { handleRequest } from "../../worker";
import { ReaderDB } from "./db";
import { normalizeDoc, normalizeFolder, normalizeHighlight, normalizeNote, normalizePosition, queue } from "./repo";
import { synchronize, type Transport } from "./syncEngine";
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
  mac = new ReaderDB(crypto.randomUUID());
  phone = new ReaderDB(crypto.randomUUID());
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
const savedCursor = async (d: ReaderDB) => (await d.meta.get(CURSOR))?.value as { library: string; after: number; format?: number };
/** What older code leaves behind: rows without the meaning, recorded as up to date, and a cursor without the format number. */
async function oldPull(d: ReaderDB) {
  const { library = "", after = 0 } = (await savedCursor(d)) ?? {};
  const page = await send({ action: "pull", library, after }) as Page;
  for (const change of page.changes) {
    const { lookup: _dropped, ...row } = await unpackRow(change);
    await (d[change.table] as any).put(row);
    await d.meta.put({ key: "sync:v1:row:" + change.table + ":" + change.id, value: { rev: change.rev } });
  }
  await d.meta.put({ key: CURSOR, value: { library: page.library, after: page.changes.at(-1)?.rev ?? after } });
}
/** Runs a sync and counts its requests. */
async function counted(d: ReaderDB) {
  const pulls: number[] = []; let pushes = 0;
  const result = await synchronize(d, input => {
    if (input.action === "pull") { pulls.push(input.after); expect(Object.keys(input).sort()).toEqual(["action", "after", "library"]); }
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
  expect(resumed.pulls).not.toContain(0);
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
  expect((await savedCursor(phone)).format).toBe(1);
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
