import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defaultPreferences } from "../src/lib/aiCatalog";
import { configuredPlan, estimateNanos, overview, recordSpend } from "./aiAccount";
import { handleRequest, type Env } from "./index";
import { planFor } from "./models";

const key = "only-for-testing-" + "x".repeat(32);
let dir: string, env: Env;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "paperdesk-billing-"));
  env = { READER_ACCESS_KEY: key, OPENAI_API_KEY: "test-key-never-return", READER_USAGE_FILE: join(dir, "usage.json") };
});
afterEach(async () => {
  vi.unstubAllGlobals(); vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});
const request = (body?: unknown, path = "ai/settings", token = key) =>
  handleRequest(new Request("https://paperdesk.test/api/" + path, {
    method: body ? "POST" : "GET", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }), env);

it("requires the library key, validates allowed model roles, and never accepts or returns secrets", async () => {
  expect((await request(undefined, "ai/settings", "")).status).toBe(401);
  expect((await request(defaultPreferences, "ai/settings", "bad")).status).toBe(401);
  for (const invalid of [{ quick: "unsupported" }, { voice: "gpt-6-luna" }, { OPENAI_API_KEY: "unsafe" }, { budgetCents: -1 }]) {
    expect((await request({ ...defaultPreferences, ...invalid })).status).toBe(400);
  }
  expect((await request({ creditCents: 0.1 })).status).toBe(400);
  const res = await request();
  expect(res.headers.get("cache-control")).toBe("no-store");
  const raw = await res.text();
  expect(raw).not.toContain(key);
  expect(raw).not.toContain(env.OPENAI_API_KEY);
  expect(JSON.parse(raw)).toMatchObject({ configured: true, preferences: defaultPreferences, spend: [], credit: null });
});

it("uses server presets, prices actual search calls and token receipts once, and stores no content", async () => {
  const prefs = { ...defaultPreferences, quick: "gpt-6.2-sol", web: "gpt-6.1-terra", classify: "gpt-6.3-astra" };
  expect((await request(prefs)).status).toBe(200);
  expect((await configuredPlan(env, planFor("classify", "quick", "auto", false))).effort).toBe("low");
  expect((await configuredPlan(env, planFor("free-copy", "quick", "auto", false))).model.id).toBe(prefs.web);
  const receipt = { type: "response.completed", response: {
    usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 200, cache_write_tokens: 100 }, output_tokens: 100 },
    output: [{ type: "web_search_call" }, { type: "message" }],
  } };
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => new Response('data: {"type":"response.output_text.delta","delta":"Hi"}\n\n' + ("data: " + JSON.stringify(receipt) + "\n\n").repeat(2)));
  vi.stubGlobal("fetch", fetcher);
  const res = await request({ task: "ask", prompt: "private content", web: true, model: "deeper" }, "ai");
  expect(await res.text()).toContain("GPT-6.1 Terra");
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).model).toBe(prefs.web);
  expect((await overview({ ...env })).spend).toEqual([{ model: prefs.web, calls: 1, unpriced: 0, nanos: 11_335_000 }]);
  expect(await readFile(env.READER_USAGE_FILE + ".ai.json", "utf8")).not.toContain("private content");
});

it("applies the saved voice model and charges the returned duration or audio token breakdown", async () => {
  await request({ ...defaultPreferences, voice: "whisper-1" });
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ text: "words", usage: { seconds: 30 } }));
  vi.stubGlobal("fetch", fetcher);
  const res = await handleRequest(new Request("https://paperdesk.test/api/transcribe", {
    method: "POST", headers: { authorization: "Bearer " + key, "content-type": "audio/webm" }, body: "sample",
  }), env);
  expect(res.status).toBe(200);
  expect((fetcher.mock.calls[0][1].body as FormData).get("model")).toBe("whisper-1");
  expect((await overview(env)).spend[0].nanos).toBe(3_000_000);
  expect(estimateNanos("gpt-4o-mini-transcribe", { usage: {
    input_tokens: 120, input_token_details: { audio_tokens: 100 }, output_tokens: 10,
  } })).toBe(375_000);
});

it("keeps credit across UTC month boundaries, flags missing receipts, and handles concurrent updates", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-31T23:59:55Z"));
  await request({ creditCents: 200 });
  await Promise.all([request({ ...defaultPreferences, budgetCents: 100 }), recordSpend(env, "gpt-transcribe", { usage: { seconds: 60 } }),
    recordSpend(env, "gpt-transcribe", null)]);
  expect(await overview(env)).toMatchObject({ credit: { nanos: 1_995_500_000, unpriced: 1 }, spend: [{ unpriced: 1, calls: 2 }] });
  vi.setSystemTime(new Date("2026-02-01T00:00:01Z"));
  expect(await overview(env)).toMatchObject({ credit: { nanos: 1_995_500_000 }, spend: [], preferences: { budgetCents: 100 } });
  await request({ creditCents: null });
  expect((await overview(env)).credit).toBeNull();
});

it("applies chat overrides to the paid request without changing the defaults or accepting arbitrary IDs", async () => {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => new Response('data: {"type":"response.output_text.delta","delta":"Hi"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":100,"output_tokens":50}}}\n\n'));
  vi.stubGlobal("fetch", fetcher);
  const input = { task: "ask", prompt: "Question", modelId: "gpt-6.2-sol", effort: "high", web: true };
  expect((await request({ ...input, modelId: "unknown" }, "ai")).status).toBe(400);
  expect((await request({ ...input, task: "classify" }, "ai")).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await (await request(input, "ai")).text()).toContain("GPT-6.2 Sol");
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body))).toMatchObject({
    model: "gpt-6.2-sol", reasoning: { effort: "high" }, tools: [{ type: "web_search" }],
  });
  const settings = await overview(env);
  expect(settings.preferences).toEqual(defaultPreferences);
  expect(settings.spend).toEqual([{ calls: 1, model: "gpt-6.2-sol", nanos: 700_000, unpriced: 0 }]);
});

it("keeps old limits as defaults and merges independent device changes without accepting invalid limits", async () => {
  env.AI_LIMITS = "12,3,0";
  env.VOICE_LIMIT = "6";
  expect((await overview(env)).limits).toEqual({ quick: 12, deeper: 3, web: 0, voice: 6 });
  expect((await request({ limits: { quick: 1 } }, "ai/settings", "bad")).status).toBe(401);
  for (const limits of [null, {}, [], { quick: 10001 }, { voice: 1001 }, { deeper: -1 }, { web: 0.1 },
    { quick: "20" }, { voice: null }, { quick: 1, other: 4 }]) {
    expect((await request({ limits })).status).toBe(400);
  }
  const changes = await Promise.all([request({ limits: { quick: 0 } }), request({ limits: { voice: 42 } }), request(defaultPreferences)]);
  expect(changes.map(r => r.status)).toEqual([200, 200, 200]);
  expect((await overview({ ...env, AI_LIMITS: "3,3,3", VOICE_LIMIT: "1" })).limits)
    .toEqual({ quick: 0, deeper: 3, web: 0, voice: 42 });
});

it("enforces the saved limits on each paid route and never resets today's counters on save", async () => {
  const upstream = vi.fn(async (url: string) => url.endsWith("/transcriptions") ?
    Response.json({ text: "Voice", usage: { seconds: 2 } }) :
    new Response('data: {"type":"response.output_text.delta","delta":"Hi"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":1,"output_tokens":1}}}\n\n'));
  vi.stubGlobal("fetch", upstream);
  const speak = () => handleRequest(new Request("https://paperdesk.test/api/transcribe", {
    method: "POST", headers: { authorization: "Bearer " + key, "content-type": "audio/webm" }, body: "sample",
  }), env);
  const ask = () => request({ task: "ask", prompt: "hi" }, "ai");
  const limits = { quick: 1, deeper: 0, web: 0, voice: 1 };
  expect((await request({ limits })).status).toBe(200);
  expect(await (await ask()).text()).toContain("done");
  expect((await speak()).status).toBe(200);
  expect((await ask()).status).toBe(429);
  expect((await speak()).status).toBe(429);
  for (const body of [{ task: "ask", model: "deeper" }, { task: "ask", web: true }, { task: "classify" }]) {
    expect((await request({ ...body, prompt: "hi" }, "ai")).status).toBe(429);
  }
  expect((await request({ title: "An article", allowAi: true }, "free-copy")).status).toBe(429);
  expect(upstream).toHaveBeenCalledTimes(2);
  await request({ limits: { quick: 0, voice: 2 } });
  const report = await (await request(undefined, "ai/usage")).json();
  expect(report).toMatchObject({ quick: { used: 1, limit: 0 }, voice: { used: 1, limit: 2 } });
  expect((await speak()).status).toBe(200);
  expect((await speak()).status).toBe(429);
  await request({ limits: { quick: 2 } });
  expect(await (await ask()).text()).toContain("done");
  expect((await ask()).status).toBe(429);
  expect(upstream).toHaveBeenCalledTimes(4);
});
