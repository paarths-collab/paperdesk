// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import type { Letter } from "./inbox";

const sync = vi.hoisted(() => ({ on: null as boolean | null, now: vi.fn(async () => {}) }));
vi.mock("./autoSync", () => ({ syncChoice: () => sync.on, syncNow: sync.now }));

/** A letter box on the "server", as worker/inbox answers for it. */
const PART = 4;
let box: Map<string, { letter: Letter; bytes: Uint8Array }>, calls: string[], broken: (path: string) => boolean, doors: number;
const letter = (id: string, body: string, over: Partial<Letter> = {}) => {
  const bytes = new TextEncoder().encode(body);
  box.set(id, { bytes, letter: { id, kind: "mail", door: "d", sender: "list.example", received: 1, size: bytes.length, meta: {}, ...over } });
};
const server = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input), "http://localhost"), path = url.pathname + url.search;
  calls.push((init?.method ?? "GET") + " " + path);
  if (broken(path)) return new Response("no", { status: 503 });
  if (url.pathname === "/api/inbox/taken") { const { ids } = JSON.parse(String(init!.body)) as { ids: string[] }; ids.forEach((id) => box.delete(id)); return Response.json({ taken: ids.length }); }
  if (url.pathname === "/api/inbox") return Response.json({ available: true, doors, letters: [...box.values()].map((x) => x.letter) });
  const one = box.get(url.pathname.split("/").pop()!), part = Number(url.searchParams.get("part"));
  if (!one) return new Response("gone", { status: 404 });
  return new Response(one.bytes.slice(part * PART, (part + 1) * PART), { headers: { "x-parts": String(Math.max(1, Math.ceil(one.bytes.length / PART))) } });
});

let inbox: typeof import("./inbox"), read: string[];
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("fetch", server);
  localStorage.clear();
  box = new Map(); calls = []; read = []; broken = () => false; doors = 1; sync.on = null; sync.now.mockReset().mockResolvedValue(undefined);
  inbox = await import("./inbox");
  (await import("./db")).setCurrentUser(`inbox-${crypto.randomUUID()}`);
  inbox.understands("mail", async () => async (l, bytes) => { const text = new TextDecoder().decode(bytes); if (text === "bad") throw new Error("unreadable"); read.push(`${l.id}:${text}`); });
});

it("takes letters in whole, once, and then lets the server forget them", async () => {
  letter("a", "Hello, this has several parts"); letter("b", "Hi");
  const told: number[] = [];
  inbox.onArrived((ls) => told.push(ls.length));
  expect((await inbox.emptyInbox()).map((l) => l.id)).toEqual(["a", "b"]);
  expect(read).toEqual(["a:Hello, this has several parts", "b:Hi"]);
  expect([box.size, told]).toEqual([0, [2]]);
  expect(await inbox.emptyInbox()).toEqual([]);
  expect(told).toEqual([2]);
});

it("keeps the server's copy until sync has passed the new items on", async () => {
  sync.on = true;
  letter("a", "Hi");
  const mine = (await import("./db")).db();
  await mine.outbox.put({ key: "docs:x", table: "docs", id: "x", v: "1" } as never);
  await inbox.emptyInbox();
  expect([read.length, box.size, sync.now.mock.calls.length]).toEqual([1, 1, 1]);
  await inbox.emptyInbox(); // not a second copy, and still waiting
  expect([read.length, box.size]).toEqual([1, 1]);
  await mine.outbox.clear();
  await inbox.emptyInbox();
  expect([read.length, box.size]).toEqual([1, 0]);
});

it("goes on after a letter it can't read, and stops trying after three times", async () => {
  letter("x", "bad"); letter("y", "good"); letter("z", "later", { kind: "in" }); // no part of the app reads "in" here
  await inbox.emptyInbox();
  expect(read).toEqual(["y:good"]);
  await inbox.emptyInbox(); await inbox.emptyInbox();
  calls = [];
  await inbox.emptyInbox();
  expect(calls).toEqual(["GET /api/inbox"]);
  expect([...box.keys()]).toEqual(["x", "z"]);
});

it("loses nothing when the connection breaks in the middle", async () => {
  letter("a", "one"); letter("b", "two, in parts");
  broken = (p) => p.startsWith("/api/inbox/b?part=1");
  expect(await inbox.emptyInbox()).toEqual([]);
  expect(read).toEqual(["a:one"]);
  expect(box.size).toBe(2);
  broken = () => false;
  expect((await inbox.emptyInbox()).map((l) => l.id)).toEqual(["b"]);
  expect(read).toEqual(["a:one", "b:two, in parts"]);
  expect(box.size).toBe(0);
});

it("asks rarely where nothing is expected, and copes with an older server", async () => {
  expect(inbox.isTime()).toBe(true);
  doors = 0;
  await inbox.emptyInbox();
  expect([inbox.isTime(), inbox.isTime(Date.now() + 3600_000), inbox.isTime(Date.now() + 25 * 3600_000)]).toEqual([false, false, true]);
  doors = 1;
  await inbox.expectLetters();
  expect([inbox.isTime(), inbox.isTime(Date.now() + 6 * 60_000)]).toEqual([false, true]);
  server.mockResolvedValueOnce(new Response("{}", { status: 404 }));
  expect(await inbox.emptyInbox()).toEqual([]);
  expect(inbox.isTime(Date.now() + 3600_000)).toBe(false);
});

it("writes down the try before reading, so that a letter that never finishes is left alone after three", async () => {
  letter("a", "Hi");
  const { db } = await import("./db");
  const counts: unknown[] = [];
  inbox.understands("mail", async () => async () => { counts.push((await db().meta.get("inbox:tries"))?.value); throw new Error("the page was closed"); });
  for (let i = 0; i < 5; i++) await inbox.emptyInbox();
  expect(counts).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
});
