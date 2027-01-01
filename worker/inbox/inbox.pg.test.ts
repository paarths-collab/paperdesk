import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { startTestPostgres } from "../../scripts/test-postgres.mjs";
import { handleRequest } from "../index";
import { closeDatabases, database, initializeDatabase } from "../postgres";
import { changeDoor, doors, dropLetter, findDoor, KEEP_DAYS, KEY_ROOM, MAX_A_DOOR, MAX_WAITING, lettersTaken, letterPart, MAX_A_DAY, MAX_LETTER, openDoor, PART, REMEMBER_DAYS, removeDoor, sha256, waitingLetters } from "./store";

let cluster: Awaited<ReturnType<typeof startTestPostgres>>, pg: string;
beforeAll(async () => { cluster = await startTestPostgres(); }, 30000);
afterAll(async () => { await cluster?.stop(); }, 30000);
beforeEach(async () => { pg = await cluster.createDatabase(); await initializeDatabase(pg); });
afterEach(closeDatabases);

const key = "test-only-" + "x".repeat(36), DAY = 86_400_000;
const ask = (path: string, init: RequestInit = {}, auth = key) =>
  handleRequest(new Request("https://test.example" + path, { ...init, headers: { authorization: "Bearer " + auth, ...init.headers } }), { READER_ACCESS_KEY: key, NEON_DATABASE_URL: pg });
const text = (s: string) => new TextEncoder().encode(s);
const drop = (body: string, over: Partial<Parameters<typeof dropLetter>[1]> = {}, now?: number) => dropLetter(pg, { kind: "mail", door: "d1", body: text(body), ...over }, now);

it("keeps a letter until a device has it, and then only remembers that it came", async () => {
  const door = await openDoor(pg, { kind: "mail", lookup: "abc", label: "News" });
  const kept = await dropLetter(pg, { kind: "mail", door: door.id, sender: "list.example", body: text("Hello"), meta: { to: "abc" } });
  if (kept.state !== "kept") throw new Error("not kept");
  const box = await (await ask("/api/inbox")).json();
  expect(box).toMatchObject({ available: true, doors: 1, letters: [{ id: kept.id, kind: "mail", sender: "list.example", size: 5, meta: { to: "abc" } }] });
  const got = await ask("/api/inbox/" + kept.id);
  expect([got.status, got.headers.get("x-parts"), got.headers.get("cache-control"), await got.text()]).toEqual([200, "1", "no-store", "Hello"]);
  const taken = () => ask("/api/inbox/taken", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [kept.id] }) }).then((r) => r.json());
  expect(await taken()).toEqual({ taken: 1 });
  expect(await taken()).toEqual({ taken: 0 }); // a second device
  expect((await ask("/api/inbox/" + kept.id)).status).toBe(404);
  expect((await (await ask("/api/inbox")).json()).letters).toEqual([]);
  const [row] = await database(pg)`SELECT body, meta, sender FROM reader_inbox`;
  expect(row).toEqual({ body: null, meta: {}, sender: "" });
  expect((await dropLetter(pg, { kind: "mail", door: door.id, body: text("Hello") })).state).toBe("repeat");
  expect((await doors(pg))[0].used).toBeGreaterThan(0);
});

it("asks for a sign-in, and answers calmly without a database", async () => {
  expect((await ask("/api/inbox", {}, "wrong")).status).toBe(401);
  expect((await ask("/api/inbox/taken", { method: "POST" }, "wrong")).status).toBe(401);
  expect((await ask("/api/inbox", { method: "DELETE" })).status).toBe(405);
  expect((await ask("/api/inbox/../x")).status).toBe(404);
  expect((await ask("/api/inbox/taken", { method: "POST", body: '{"ids":["a b"]}' })).status).toBe(400);
  const local = await handleRequest(new Request("http://localhost/api/inbox"), { LOCAL_ONLY: "true" });
  expect(await local.json()).toEqual({ available: false, doors: 0, letters: [] });
});

it("hands out large letters in parts that fit through the page's host", async () => {
  const bytes = new Uint8Array(PART + 10).map((_, i) => i % 251);
  const r = await dropLetter(pg, { kind: "mail", door: "d1", body: bytes });
  if (r.state !== "kept") throw new Error("not kept");
  const [a, b] = [await letterPart(pg, r.id, 0), await letterPart(pg, r.id, 1)];
  expect([a!.parts, a!.bytes.length, b!.bytes.length]).toEqual([2, PART, 10]);
  expect(sha256(Buffer.concat([a!.bytes, b!.bytes]))).toBe(sha256(bytes));
  for (const part of [2, -1, 0.5, NaN]) expect(await letterPart(pg, r.id, part)).toBeNull();
});

it("tells repeats by their key within a door, and by their bytes without one", async () => {
  expect((await drop("one", { key: "m1" })).state).toBe("kept");
  expect((await drop("one, sent again with another header", { key: "m1" })).state).toBe("repeat");
  expect((await drop("one", { key: "m1", door: "d2" })).state).toBe("kept");
  expect((await drop("plain")).state).toBe("kept");
  expect((await drop("plain")).state).toBe("repeat");
  // Ten at the same moment: one of them stays.
  const states = await Promise.all(Array.from({ length: 10 }, () => drop("at once", { key: "same" })));
  expect(states.filter((s) => s.state === "kept")).toHaveLength(1);
});

it("has limits: size, a day's letters through one door", async () => {
  expect((await dropLetter(pg, { kind: "in", door: "d1", body: new Uint8Array(MAX_LETTER + 1) })).state).toBe("too-large");
  const now = Date.now();
  await database(pg)`INSERT INTO reader_inbox (id, kind, door, sender, seen, received, size, meta, body)
    SELECT 'x' || n, 'in', 'busy', '', 's' || n, ${now - 1000}, 1, '{}'::jsonb, '\\x00'::bytea FROM generate_series(1, ${MAX_A_DAY}) AS n`;
  expect((await drop("one more", { door: "busy" }, now)).state).toBe("too-many");
  expect((await drop("another door", { door: "quiet" }, now)).state).toBe("kept");
  expect((await drop("tomorrow", { door: "busy" }, now + DAY)).state).toBe("kept");
});

it("forgets what nobody took in", async () => {
  const now = Date.now();
  const old = await drop("old", { key: "old" }, now - (KEEP_DAYS + 1) * DAY);
  await drop("older", { key: "older" }, now - (REMEMBER_DAYS + 1) * DAY);
  expect(await waitingLetters(pg, 100, now)).toEqual([]);
  await drop("new", {}, now);
  const rows = await database(pg)`SELECT id, body FROM reader_inbox ORDER BY received`;
  expect(rows.map((r) => [r.id === (old as { id: string }).id, r.body === null])).toEqual([[true, true], [false, false]]);
  expect((await drop("old", { key: "old" }, now)).state).toBe("repeat");
  expect((await drop("older", { key: "older" }, now)).state).toBe("kept");
});

it("opens, renames and closes doors; a closed one is not found again", async () => {
  const d = await openDoor(pg, { kind: "key", lookup: sha256("secret"), label: "Shortcuts", data: { tags: ["phone"] } });
  expect(await findDoor(pg, "key", sha256("secret"))).toEqual(d);
  expect(await findDoor(pg, "mail", sha256("secret"))).toBeNull();
  await expect(openDoor(pg, { kind: "key", lookup: sha256("secret"), label: "again" })).rejects.toThrow();
  expect(await changeDoor(pg, d.id, { label: "Phone" })).toMatchObject({ label: "Phone", data: { tags: ["phone"] }, closed: 0 });
  expect(await changeDoor(pg, d.id, { closed: 5 })).toMatchObject({ closed: 5 });
  expect(await changeDoor(pg, d.id, { closed: 9 })).toMatchObject({ closed: 5 });
  expect(await findDoor(pg, "key", sha256("secret"))).toBeNull();
  await drop("from there", { door: d.id });
  await removeDoor(pg, d.id);
  expect([await doors(pg), await waitingLetters(pg)]).toEqual([[], []]);
  expect(await lettersTaken(pg, [])).toBe(0);
});

it("starts on a database from before there was a letter box", async () => {
  await database(pg)`DROP TABLE reader_inbox, reader_doors`;
  await initializeDatabase(pg);
  await initializeDatabase(pg);
  expect(await waitingLetters(pg)).toEqual([]);
});

it("lets no one address fill the box, and newsletters leave room for the keys", async () => {
  const body = new Uint8Array(MAX_LETTER);
  const door = async (kind: "mail" | "key", n: number) => (await openDoor(pg, { kind, lookup: kind + n, label: kind })).id;
  const drop = async (kind: "mail" | "in", to: string, n: number) => (await dropLetter(pg, { kind, door: to, key: `${to}:${n}`, body })).state;
  const one = await door("mail", 0);
  for (let i = 0; i < MAX_A_DOOR / MAX_LETTER; i++) expect(await drop("mail", one, i)).toBe("kept");
  expect(await drop("mail", one, 99)).toBe("too-many");
  let kept = MAX_A_DOOR;
  for (let d = 1; kept + MAX_LETTER <= MAX_WAITING - KEY_ROOM; d++, kept += MAX_LETTER) expect(await drop("mail", await door("mail", d), 0)).toBe("kept");
  expect(await drop("mail", await door("mail", 90), 0)).toBe("full");
  expect(await drop("in", await door("key", 0), 0)).toBe("kept");
}, 60_000);
