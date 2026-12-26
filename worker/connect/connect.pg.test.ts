import { generateKeyPairSync, sign as edSign } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { startTestPostgres } from "../../scripts/test-postgres.mjs";
import { lettersTaken, waitingLetters } from "../inbox/store";
import { handleRequest, type Env } from "../index";
import { closeDatabases, database, initializeDatabase } from "../postgres";
import { publicLookup } from "../publicFetch";
import { connectTelegram, discordMessage, handleBotIn, telegramMessage } from "./adapters";
import { rss, items } from "./feed";
import { PER_HOUR } from "./incoming";
import { seal, unseal } from "./keys";
import { deliver, hooks, makeHook, send, sign, type Sending } from "./outgoing";

let cluster: Awaited<ReturnType<typeof startTestPostgres>>, pg: string;
beforeAll(async () => { cluster = await startTestPostgres(); }, 30000);
afterAll(async () => { await cluster?.stop(); }, 30000);
beforeEach(async () => { pg = await cluster.createDatabase(); await initializeDatabase(pg); });
afterEach(async () => { vi.unstubAllGlobals(); await closeDatabases(); });

const password = "test-only-" + "x".repeat(36), secrets = "s".repeat(32);
const env = (): Env => ({ READER_ACCESS_KEY: password, NEON_DATABASE_URL: pg, READER_SECRETS_KEY: secrets });
const ask = (path: string, body?: unknown, method = body === undefined ? "GET" : "POST", auth = password) =>
  handleRequest(new Request("https://test.example" + path, { method, headers: { authorization: "Bearer " + auth, "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) }), env());
const makeKey = async (label = "Shortcuts") => (await (await ask("/api/connect/key", { label })).json()) as { key: string; id: string };
const incoming = (key: string | null, body: string, type = "application/json", more: Record<string, string> = {}) =>
  handleRequest(new Request("https://test.example/api/in", { method: "POST", body, headers: { "content-type": type, ...(key && { authorization: "Bearer " + key }), ...more } }), env());
const sentOnes = async () => Promise.all((await waitingLetters(pg)).map(async (l) => JSON.parse(await (await ask("/api/inbox/" + l.id)).text())));

it("shows a key once, keeps only its hash, allows five, and withdraws at once", async () => {
  const k = await makeKey();
  const stored = JSON.stringify(await database(pg)`SELECT * FROM reader_doors`);
  expect(stored).not.toContain(k.key);
  expect(JSON.stringify(await (await ask("/api/connect")).json())).not.toContain(k.key);
  expect((await ask("/api/connect", undefined, "GET", "wrong")).status).toBe(401);
  for (let i = 0; i < 4; i++) await makeKey("k" + i);
  expect((await ask("/api/connect/key", { label: "six" })).status).toBe(409);
  expect((await incoming(k.key, '{"url":"https://a.example/1"}')).status).toBe(202);
  await ask("/api/connect/key?id=" + k.id, undefined, "DELETE");
  expect((await incoming(k.key, '{"url":"https://a.example/2"}')).status).toBe(401);
  expect(await waitingLetters(pg)).toEqual([]);
});

it("takes every form of body, with the key in the header or the body", async () => {
  const { key } = await makeKey();
  const form = "application/x-www-form-urlencoded";
  expect((await incoming(null, JSON.stringify({ key, title: "T", text: "Words", tags: "a, #b" }))).status).toBe(202);
  expect((await incoming(null, `key=${key}&url=https%3A%2F%2Fa.example%2F2`, form)).status).toBe(202);
  expect((await incoming(key, "url=https://a.example/3", form)).status).toBe(202);
  expect((await incoming(key, "https://a.example/4", form)).status).toBe(202);
  expect((await incoming(key, "Plain words to keep", "text/plain")).status).toBe(202);
  expect((await incoming(key, '--x\r\nContent-Disposition: form-data; name="quote"\r\n\r\nSaid\r\n--x--\r\n', "multipart/form-data; boundary=x")).status).toBe(202);
  expect(await sentOnes()).toEqual(expect.arrayContaining([{ title: "T", text: "Words", tags: ["a", "b"] }, { url: "https://a.example/2" }, { url: "https://a.example/3" }, { url: "https://a.example/4" }, { text: "Plain words to keep" }, { quote: "Said" }]));
  expect((await waitingLetters(pg))[0]).toMatchObject({ kind: "in", meta: { from: "Shortcuts" } });
  for (const bad of ["{", "{}", '{"url":"file:///etc/passwd"}', "[1]"]) expect((await incoming(key, bad)).status).toBe(400);
  expect((await incoming(key, JSON.stringify({ text: "x".repeat(1_000_001) }))).status).toBe(413);
  expect((await incoming("pd_" + "z".repeat(43), '{"text":"a"}')).status).toBe(401);
});

it("counts a repeat once, stops at sixty an hour, and hands the same letters to two devices", async () => {
  const { key } = await makeKey();
  const a = await (await incoming(key, '{"text":"once"}')).json(), b = await (await incoming(key, '{"text":"once"}')).json();
  expect(b.id).toBe(a.id);
  const c = await (await incoming(key, '{"text":"v1"}', "application/json", { "idempotency-key": "n1" })).json();
  expect(await (await incoming(key, '{"text":"v2"}', "application/json", { "idempotency-key": "n1" })).json()).toEqual(c);
  for (let i = 2; i < PER_HOUR; i++) expect((await incoming(key, JSON.stringify({ text: "n" + i }))).status).toBe(202);
  expect((await incoming(key, '{"text":"one more"}')).status).toBe(429);
  expect([(await waitingLetters(pg)).length, (await waitingLetters(pg)).length]).toEqual([PER_HOUR, PER_HOUR]);
  expect([await lettersTaken(pg, [a.id]), await lettersTaken(pg, [a.id])]).toEqual([1, 0]);
});

it("serves the feed at a secret address that a new one kills", async () => {
  const { key } = await (await ask("/api/connect/feed", { choice: { by: "all" }, home: "https://me.example/" })).json();
  await ask("/api/connect/items", { items: [{ id: "h1", text: "1 < 2 & ]]> \u0001", note: "Mine", title: 'A "title"', url: "https://a.example/?a=1&b=2", tags: ["read"], at: 1766660645000 }, { id: "", text: "no" }] });
  const got = await handleRequest(new Request(`https://test.example/api/out/${key}.xml`), env());
  expect([got.status, got.headers.get("cache-control"), got.headers.get("content-type")]).toEqual([200, "no-store", "application/rss+xml; charset=utf-8"]);
  // @ts-expect-error jsdom ships no types, and only its XML parser is wanted here.
  const { JSDOM } = await import("jsdom");
  const xml = new JSDOM(await got.text(), { contentType: "text/xml" }).window.document;
  expect([...xml.querySelectorAll("item")].length).toBe(1);
  expect(xml.querySelector("item > link")!.textContent).toBe("https://a.example/?a=1&b=2");
  expect(xml.querySelector("item > description")!.textContent).toContain("<blockquote>1 &lt; 2 &amp; ]]&gt; </blockquote><p>Mine</p>");
  expect(xml.querySelector("pubDate")!.textContent).toBe("Thu, 25 Dec 2025 11:04:05 GMT");
  expect(JSON.stringify(await database(pg)`SELECT * FROM reader_doors`)).not.toContain(key);
  const next = (await (await ask("/api/connect/feed", { choice: { by: "tag", value: "x" } })).json()).key;
  expect((await ask(`/api/out/${key}.xml`)).status).toBe(404);
  expect((await ask(`/api/out/${next}.xml`)).status).toBe(200);
  await ask("/api/connect/feed", undefined, "DELETE");
  expect((await ask(`/api/out/${next}.xml`)).status).toBe(404);
  expect(items(Array.from({ length: 150 }, (_, i) => ({ id: "i" + i, text: "t", at: i })))).toHaveLength(100);
  expect(rss([], "")).toContain("<channel>");
});

it("signs as the published test vector says", () => {
  expect(sign("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "msg_p5jXN8AQM9LWM0D4loKWxJek", 1614265330, '{"test": 2432232314}')).toBe("v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=");
});

function sending(statuses: number[]) {
  const calls: [string, RequestInit][] = [], waits: number[] = [];
  let now = 1_000_000;
  const s: Sending = { now: () => now, sleep: async (ms) => { waits.push(ms); now += ms; }, fetch: async (url, init) => { calls.push([url, init]); const status = statuses.shift() ?? 200; if (!status) throw new Error("down"); return new Response(null, { status }); } };
  return { s, calls, waits };
}
const event = { id: "highlight.created:h1", type: "highlight.created" as const, at: 0, data: { text: "Words" } };

it("tries three times with growing gaps, logs status only, sends an event once and seals what is secret", async () => {
  const made = (await makeHook(pg, "webhook", "https://hooks.example/a/SECRET", ["highlight.created"], secrets))!;
  expect(JSON.stringify(await database(pg)`SELECT data FROM reader_doors`)).not.toMatch(/SECRET|whsec_/);
  const t = sending([500, 0, 204]);
  await send(pg, [event, { ...event, id: "x", type: "task.done" as never }], secrets, t.s);
  expect(t.waits).toEqual([5000, 30000]);
  expect(t.calls).toHaveLength(3);
  const [url, init] = t.calls[2], h = init.headers as Record<string, string>;
  expect(url).toBe("https://hooks.example/a/SECRET");
  expect(h["webhook-signature"]).toBe(sign(made.secret, h["webhook-id"], Number(h["webhook-timestamp"]), String(init.body)));
  expect((await hooks(pg))[0].data.log).toEqual([{ at: 1_035_000, event: "highlight.created", status: 204, tries: 3 }]);
  await send(pg, [event], secrets, t.s);
  expect(t.calls).toHaveLength(3);
  const overview = JSON.stringify(await (await ask("/api/connect")).json());
  expect(overview).not.toMatch(/SECRET|whsec_|Words/);
  const gone = sending([500]);
  gone.s.sleep = async () => { await ask("/api/connect/hook?id=" + made.door.id, undefined, "DELETE"); };
  await deliver(pg, made.door.id, event, secrets, gone.s);
  expect(gone.calls).toHaveLength(1);
});

it("refuses private addresses when added and again when connecting", async () => {
  for (const url of ["http://hooks.example/", "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/x", "https://printer.local/"]) {
    expect((await ask("/api/connect/hook", { type: "webhook", url, events: ["task.done"] })).status).toBe(400);
  }
  // A public name that resolves to this machine (rebinding) is refused by the socket's own look-up.
  const refused = await new Promise((done) => publicLookup("localhost", {}, (e) => done((e as { code?: string })?.code)));
  expect(refused).toBe("not-public");
});

it("cuts messages to each service's limits and pings nobody", () => {
  const long = { ...event, data: { text: "@everyone <b>" + "x".repeat(9000), title: "T", url: "https://a.example/" } };
  expect(discordMessage(long).content.length).toBeLessThanOrEqual(2000);
  expect(discordMessage(long).allowed_mentions).toEqual({ parse: [] });
  expect(telegramMessage(long).length).toBeLessThanOrEqual(4096);
  expect(telegramMessage(long)).toContain("&lt;b&gt;");
  expect(unseal(seal("token", secrets), secrets)).toBe("token");
  expect(() => unseal(seal("token", secrets), "other")).toThrow();
});

it("listens to one Telegram chat, the one that sent the code", async () => {
  const calls: string[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push(url.replace(/.*\//, "") + " " + String(init.body ?? ""));
    return url.includes("/file/") ? new Response("PDF bytes") : Response.json({ ok: true, result: { username: "my_bot", file_path: "docs/1.pdf" } });
  };
  const token = "123456:" + "A".repeat(35);
  const made = (await connectTelegram(pg, secrets, token, "https://me.example", [], fetcher)) as { code: string; bot: string };
  const set = JSON.parse(calls.find((c) => c.startsWith("setWebhook"))!.slice(11)) as { url: string; secret_token: string; allowed_updates: string[] };
  expect(set.allowed_updates).toEqual(["message"]);
  expect(JSON.stringify(await database(pg)`SELECT data FROM reader_doors`)).not.toContain(token);
  let n = 0;
  const say = async (chat: number, message: object, secretToken = set.secret_token) => {
    const r = await handleBotIn(new Request("https://test.example" + new URL(set.url).pathname, { method: "POST", headers: { "x-telegram-bot-api-secret-token": secretToken }, body: JSON.stringify({ update_id: ++n, message: { chat: { id: chat, type: "private" }, ...message } }) }), env(), fetcher);
    return r.status === 200 ? ((await r.json()) as { text?: string }).text ?? "" : r.status;
  };
  expect(await say(1, { text: made.code }, "wrong")).toBe(401);
  expect(await say(1, { text: "000000x" })).toContain("six-digit");
  expect(await say(7, { text: made.code })).toContain("Paired");
  expect(await say(1, { text: "https://a.example/theirs" })).toBe("");
  expect(await say(7, { text: "Read https://a.example/x", entities: [{ type: "url", offset: 5, length: 19 }] })).toBe("Saved");
  expect(await say(7, { text: "A forwarded thought." })).toBe("Saved");
  expect(await say(7, { document: { file_id: "f", file_name: "book.pdf", file_size: 100 } })).toBe("Saved");
  expect(await say(7, { document: { file_id: "f", file_name: "film.mp4" } })).toContain("EPUB");
  expect(await say(7, { document: { file_id: "f", file_name: "big.pdf", file_size: 30_000_000 } })).toContain("10 MB");
  const letters = await waitingLetters(pg);
  expect(letters.map((l) => l.meta)).toEqual([{ from: "Telegram" }, { from: "Telegram" }, { from: "Telegram", file: "book.pdf" }]);
  vi.stubGlobal("fetch", vi.fn(fetcher));
  await ask("/api/connect/telegram", undefined, "DELETE");
  expect(calls.some((c) => c.startsWith("deleteWebhook"))).toBe(true);
  expect(await say(7, { text: "after" })).toBe(404);
});

it("checks Discord's signature and saves for the paired person, answering only them", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const hex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  const made = await (await ask("/api/connect/discord", { applicationId: "1".repeat(18), publicKey: hex, botToken: "B".repeat(60), origin: "https://me.example" })).json() as { code: string; url: string };
  expect(JSON.stringify(await database(pg)`SELECT data FROM reader_doors`)).not.toContain("BBBB");
  let n = 0;
  const say = (body: object, user = "42", time = Math.floor(Date.now() / 1000)) => {
    const text = JSON.stringify({ id: "i" + ++n, user: { id: user }, ...body });
    return handleBotIn(new Request("https://test.example" + new URL(made.url).pathname, { method: "POST", body: text, headers: { "x-signature-timestamp": String(time), "x-signature-ed25519": edSign(null, Buffer.from(time + text), privateKey).toString("hex") } }), env());
  };
  expect((await say({ type: 1 }, "42", 1000)).status).toBe(401);
  expect(await (await say({ type: 1 })).json()).toEqual({ type: 1 });
  const save = async (what: string, user?: string) => (await (await say({ type: 2, data: { type: 1, name: "save", options: [{ name: "what", value: what }] } }, user)).json()).data as { content: string; flags: number };
  expect((await save(made.code)).content).toContain("Paired");
  expect((await save("hi", "99")).content).toContain("only listens");
  expect(await save("https://a.example/d")).toMatchObject({ content: "Saved", flags: 64 });
  const menu = await (await say({ type: 2, data: { type: 3, target_id: "m", resolved: { messages: { m: { content: "Worth keeping" } } } } })).json();
  expect(menu.data.content).toBe("Saved");
  expect(await waitingLetters(pg)).toHaveLength(2);
});

it("deletes what the server holds for other apps, and nothing of the newsletters", async () => {
  const { key } = await makeKey();
  await incoming(key, '{"text":"a"}');
  await ask("/api/connect/feed", { choice: { by: "all" } });
  await database(pg)`INSERT INTO reader_doors (id, kind, lookup, label, data, created) VALUES ('m1', 'mail', 'mail:x', 'News', '{}', 1)`;
  await ask("/api/connect", undefined, "DELETE");
  expect((await database(pg)`SELECT kind FROM reader_doors`).map((r) => r.kind)).toEqual(["mail"]);
  expect(await waitingLetters(pg)).toEqual([]);
  expect(await (await handleRequest(new Request("http://localhost/api/connect"), { LOCAL_ONLY: "true" })).json()).toEqual({ available: false });
});

it("checks a key sent in the header before it reads what comes with it", async () => {
  let pulled = 0;
  const body = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(100_000)); if (pulled > 5) c.close(); } }, { highWaterMark: 0 });
  const got = await handleRequest(new Request("https://test.example/api/in", { method: "POST", body, headers: { authorization: "Bearer pd_" + "z".repeat(43) }, duplex: "half" } as RequestInit), env());
  expect([got.status, pulled]).toEqual([401, 0]);
});

it("keeps no webhook without a secrets key of 32 characters", async () => {
  for (const READER_SECRETS_KEY of [undefined, "", "a", "s".repeat(31)]) {
    const got = await handleRequest(new Request("https://test.example/api/connect/hook", { method: "POST", headers: { authorization: "Bearer " + password, "content-type": "application/json" }, body: JSON.stringify({ type: "webhook", url: "https://hooks.example.com/SECRETPATH", events: ["item.saved"] }) }), { ...env(), READER_SECRETS_KEY });
    expect(got.status).toBe(409);
  }
  expect(await hooks(pg)).toEqual([]);
  expect((await ask("/api/connect/hook", { type: "webhook", url: "https://hooks.example.com/SECRETPATH", events: ["item.saved"] })).status).toBe(200);
  expect(JSON.stringify(await database(pg)`SELECT * FROM reader_doors`)).not.toContain("SECRETPATH");
});
