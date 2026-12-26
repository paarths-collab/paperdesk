import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { startTestPostgres } from "../../scripts/test-postgres.mjs";
import mailWorker from "../../services/mail-worker/worker.js";
import { waitingLetters } from "../inbox/store";
import { handleRequest, type Env } from "../index";
import { closeDatabases, database, initializeDatabase } from "../postgres";
import { ADAPTERS, cloudflareChecked, signature, svixGenuine } from "./adapters";
import { handleMailIn } from "./inbound";

let cluster: Awaited<ReturnType<typeof startTestPostgres>>, pg: string;
beforeAll(async () => { cluster = await startTestPostgres(); }, 30000);
afterAll(async () => { await cluster?.stop(); }, 30000);
beforeEach(async () => { pg = await cluster.createDatabase(); await initializeDatabase(pg); });
afterEach(async () => { vi.unstubAllGlobals(); await closeDatabases(); });

const key = "test-only-" + "x".repeat(36), secret = "shared-secret";
const env = (): Env => ({ READER_ACCESS_KEY: key, NEON_DATABASE_URL: pg, MAIL_DOMAIN: "post.example", MAIL_INBOUND_SECRET: secret });
const ask = (path: string, init: RequestInit = {}, auth = key, over: Env = env()) =>
  handleRequest(new Request("https://test.example" + path, { ...init, headers: { authorization: "Bearer " + auth, "content-type": "application/json", ...init.headers } }), over);
const post = (path: string, body: unknown) => ask(path, { method: "POST", body: JSON.stringify(body) });
const make = async (label = "News") => (await (await post("/api/mail/addresses", { label })).json()).address as { id: string; address: string };

const LETTER = (id = "<1@news.example>", subject = "Hello") =>
  `Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=pass\r\nFrom: "The Weekly" <news@news.example>\r\nList-Id: The Weekly <weekly.news.example>\r\nSubject: ${subject}\r\nMessage-ID: ${id}\r\n\r\nBody of the letter.\r\n`;

function signed(to: string, raw: string, time = Math.floor(Date.now() / 1000), withSecret = secret) {
  const body = new TextEncoder().encode(raw), envelope = Buffer.from(JSON.stringify({ to, from: "x@y.example" })).toString("base64url");
  return new Request("https://test.example/api/mail/in", { method: "POST", body, headers: { "x-inbound-timestamp": String(time), "x-inbound-envelope": envelope, "x-inbound-signature": "v1=" + signature(withSecret, String(time), envelope, body) } });
}
const deliver = async (to: string, raw = LETTER()) => (await handleRequest(signed(to, raw), env())).status;

it("makes an address of 20 characters, and only when signed in", async () => {
  expect((await ask("/api/mail/addresses", {}, "wrong")).status).toBe(401);
  const a = await make();
  expect(a.address).toMatch(/^[a-z0-9]{20}@post\.example$/);
  expect(await (await ask("/api/mail/addresses")).json()).toMatchObject({ available: true, addresses: [{ label: "News", off: false }] });
  expect(await (await ask("/api/mail/addresses", {}, key, { ...env(), MAIL_DOMAIN: "" })).json()).toEqual({ available: false, addresses: [] });
});

it("keeps a signed letter untouched, with its sender, and counts a repeat once", async () => {
  const a = await make();
  expect(await deliver(a.address)).toBe(200);
  expect(await deliver(a.address.toUpperCase(), "X-Transit: again\r\n" + LETTER())).toBe(200);
  const [l, ...more] = await waitingLetters(pg);
  expect(more).toEqual([]);
  expect(l).toMatchObject({ kind: "mail", door: a.id, sender: "weekly.news.example news.example" });
  const got = await ask("/api/inbox/" + l.id);
  expect(await got.text()).toBe(LETTER());
});

it("refuses a wrong, old or changed request, and unknown, switched-off and deleted addresses", async () => {
  const a = await make(), now = Math.floor(Date.now() / 1000);
  expect((await handleRequest(signed(a.address, LETTER(), now, "other"), env())).status).toBe(401);
  expect((await handleRequest(signed(a.address, LETTER(), now - 400), env())).status).toBe(401);
  const changed = signed(a.address, LETTER());
  expect((await handleRequest(new Request(changed.url, { method: "POST", headers: changed.headers, body: LETTER() + "!" }), env())).status).toBe(401);
  expect(await deliver("nobody@post.example")).toBe(404);
  expect(await deliver(a.address.replace("post.example", "else.example"))).toBe(404);
  await post("/api/mail/addresses", { id: a.id, off: true });
  expect(await deliver(a.address)).toBe(404);
  await post("/api/mail/addresses", { id: a.id, off: false });
  expect(await deliver(a.address)).toBe(200);
  await ask("/api/mail/addresses?id=" + a.id, { method: "DELETE" });
  expect(await deliver(a.address)).toBe(404);
  expect(await waitingLetters(pg)).toEqual([]);
});

it("answers 413 for too much and 503 when the database is away, and logs nothing of the letter", async () => {
  const a = await make(), log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await deliver(a.address, LETTER() + "x".repeat(10_000_001))).toBe(413);
  const away = await handleMailIn(signed(a.address, LETTER()), { ...env(), NEON_DATABASE_URL: "postgresql://u:p@127.0.0.1:1/x" });
  expect(away.status).toBe(503);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/Hello|news\.example|post\.example/);
  expect((await handleRequest(new Request("https://test.example/api/mail/in", { method: "POST" }), { NEON_DATABASE_URL: pg })).status).toBe(404);
});

it("believes only Cloudflare's first verdict", () => {
  const raw = (head: string) => new TextEncoder().encode(head + "\r\n\r\nbody");
  expect(cloudflareChecked(raw(LETTER().split("\r\n")[0]))).toBe(true);
  expect(cloudflareChecked(raw("Authentication-Results: mx.cloudflare.net; dmarc=fail\r\nAuthentication-Results: mx.cloudflare.net; dmarc=pass"))).toBe(false);
  expect(cloudflareChecked(raw("Authentication-Results: evil.example; dmarc=pass"))).toBe(false);
});

it("checks Resend's signature against the published vector's scheme, and fetches the letter", async () => {
  const hook = "whsec_plJ3nmyCDGBKInavdOK15jsl", time = 1731705121, body = new TextEncoder().encode('{"event_type":"ping","data":{"success":true}}');
  const headers = new Headers({ "svix-id": "msg_loFOjxBNrRLzqYUf", "svix-timestamp": String(time), "svix-signature": "v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=" });
  expect(svixGenuine(headers, body, hook, time * 1000)).toBe(true);
  expect(svixGenuine(headers, body, hook, (time + 600) * 1000)).toBe(false);
  expect(svixGenuine(headers, new TextEncoder().encode("{}"), hook, time * 1000)).toBe(false);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).includes("api.resend.com")
    ? Response.json({ received_for: [], to: ["abc@post.example"], raw: { download_url: "https://files.resend.example/1" }, authentication: { dmarc: "pass" } })
    : new Response(LETTER())));
  const event = JSON.stringify({ type: "email.received", data: { email_id: "56761188-7520-42d8" } }), id = "msg_1", now = Date.now(), t = String(Math.floor(now / 1000));
  const sig = createHmac("sha256", Buffer.from(hook.slice(6), "base64")).update(`${id}.${t}.${event}`).digest("base64");
  const read = await ADAPTERS.resend.read(new Headers({ "svix-id": id, "svix-timestamp": t, "svix-signature": "v1," + sig }), new TextEncoder().encode(event), { MAIL_INBOUND_SECRET: hook, MAIL_API_KEY: "re_1", MAIL_DOMAIN: "post.example" }, now);
  expect(read).toMatchObject({ to: "abc@post.example", checked: true });
});

it("lets Postmark in only with its password", async () => {
  const body = new TextEncoder().encode(JSON.stringify({ OriginalRecipient: "abc@post.example", RawEmail: LETTER() })), e = { MAIL_INBOUND_SECRET: secret };
  const auth = (p: string) => new Headers({ authorization: "Basic " + Buffer.from("paperdesk:" + p).toString("base64") });
  expect(await ADAPTERS.postmark.read(auth("no"), body, e, 0)).toBe("refused");
  expect(await ADAPTERS.postmark.read(auth(secret), body, e, 0)).toMatchObject({ to: "abc@post.example" });
});

it("works with the Cloudflare Worker's own code", async () => {
  const a = await make();
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => handleRequest(new Request(url, init), env())));
  const run = async (to: string, rawSize = 100) => {
    const rejected: string[] = [];
    await mailWorker.email({ to, from: "news@news.example", rawSize, raw: new Response(LETTER()).body!, setReject: (r: string) => rejected.push(r) }, { INBOUND_URL: "https://test.example/api/mail/in", MAIL_INBOUND_SECRET: secret });
    return rejected;
  };
  expect(await run(a.address)).toEqual([]);
  expect(await run("nobody@post.example")).toEqual(["No such address"]);
  expect(await run(a.address, 20_000_000)).toEqual(["Message too large"]);
  expect((await database(pg)`SELECT count(*)::int AS n FROM reader_inbox`)[0].n).toBe(1);
});

it("unsubscribes with one request, only over https to a public host, and only when signed in", async () => {
  const fetch = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetch);
  expect((await ask("/api/mail/unsubscribe", { method: "POST", body: '{"url":"https://a.example/u"}' }, "wrong")).status).toBe(401);
  expect((await post("/api/mail/unsubscribe", { url: "http://a.example/u" })).status).toBe(400);
  expect((await post("/api/mail/unsubscribe", { url: "https://127.0.0.1/u" })).status).toBe(502);
  expect(fetch).not.toHaveBeenCalled();
  expect(await (await post("/api/mail/unsubscribe", { url: "https://a.example/u" })).json()).toEqual({ sent: true });
  expect(fetch).toHaveBeenCalledWith("https://a.example/u", expect.objectContaining({ method: "POST", body: "List-Unsubscribe=One-Click", redirect: "manual" }));
});

it("isn’t fooled by words the sender chose, and takes only the first DMARC result", () => {
  const checked = (value: string) => cloudflareChecked(new TextEncoder().encode(`Authentication-Results: ${value}\r\n\r\nbody`));
  expect(checked('mx.cloudflare.net; dmarc=fail header.from=bank.example; spf=pass smtp.mailfrom="x; dmarc=pass "@evil.example')).toBe(false);
  expect(checked('mx.cloudflare.net; spf=pass smtp.mailfrom="x; dmarc=pass"@evil.example; dmarc=fail')).toBe(false);
  expect(checked("mx.cloudflare.net; dmarc=fail; dmarc=pass")).toBe(false);
  expect(checked('mx.cloudflare.net; spf=pass smtp.mailfrom="a(b"@c.example; dmarc=pass (p=reject) header.from=c.example')).toBe(true);
});

it("asks for Postmark’s password before it reads the letter", async () => {
  let pulled = 0;
  const body = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1_000_000)); if (pulled > 5) c.close(); } }, { highWaterMark: 0 });
  const got = await handleMailIn(new Request("https://test.example/api/mail/in", { method: "POST", body, headers: { authorization: "Basic bm8=" }, duplex: "half" } as RequestInit), { ...env(), MAIL_PROVIDER: "postmark" });
  expect([got.status, pulled]).toEqual([401, 0]);
});
