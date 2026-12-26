// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { AiSettings } from "./types";

const state = vi.hoisted(() => ({
  ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "GB", share: "all", sort: false } as AiSettings,
}));

vi.mock("./repo", async () => {
  const DEFAULT_SETTINGS = { ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false } };
  return { DEFAULT_SETTINGS, getSettings: async () => ({ ...DEFAULT_SETTINGS, ai: state.ai }) };
});
vi.mock("./useLive", () => ({ useLive: () => ({ ai: state.ai }) }));

import { AiError, askAi, askData, askIfUnknown, useAiSettings, chatGptText, CHATGPT_MAX_CHARS, classifyDoc, copyForChatGpt, findFreeCopy, refreshUsage, resetAiUsageCache } from "./ai";

const sse = (events: unknown[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

let calls: { url: string; init: RequestInit }[] = [];
function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return handler(url, init);
    }),
  );
}
const usageReply = () => json({ quick: { used: 1, limit: 80 }, deeper: { used: 0, limit: 5 }, web: { used: 0, limit: 4 }, day: "2026-11-10", available: true });

beforeEach(() => {
  state.ai = { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "GB", share: "all", sort: false };
  resetAiUsageCache();
});
afterEach(() => vi.unstubAllGlobals());

describe("askAi", () => {
  it("is off when AI is turned off", async () => {
    state.ai.enabled = false;
    mockFetch(() => json({}));
    await expect(askAi({ task: "ask", prompt: "hi" })).rejects.toMatchObject({ code: "off" });
    expect(calls).toHaveLength(0);
  });

  it("streams the answer with settings defaults without sending a password", async () => {
    mockFetch((url) =>
      url === "/api/ai/usage"
        ? usageReply()
        : sse([{ t: "Hel" }, { t: "lo" }, { done: true, sources: [{ title: "A", url: "https://a.example/" }, { title: "bad", url: "javascript:x" }], model: "GPT-6 Luna" }]),
    );
    const seen: string[] = [];
    const out = await askAi({ task: "ask", prompt: "hi", context: [{ label: "Article", text: "body" }] }, (s) => seen.push(s));
    expect(seen).toEqual(["Hel", "Hello"]);
    expect(out).toEqual({ text: "Hello", sources: [{ title: "A", url: "https://a.example/" }], engine: "openai", modelName: "GPT-6 Luna" });
    const call = calls.find((c) => c.url === "/api/ai")!;
    expect(new Headers(call.init.headers).has("authorization")).toBe(false);
    expect(JSON.parse(String(call.init.body))).toEqual({
      task: "ask",
      prompt: "hi",
      context: [{ label: "Article", text: "body" }],
      history: [],
      model: "quick",
      effort: "auto",
      web: false,
      country: "GB",
    });
  });

  it("turns server errors into AiError codes", async () => {
    for (const [status, code, want] of [
      [503, "not-set-up", "not-set-up"],
      [429, "limit", "limit"],
      [400, "bad-request", "server"],
      [401, "unauthorized", "unauthorized"],
    ] as const) {
      mockFetch(() => json({ error: `msg ${code}`, code }, status));
      const e = await askAi({ task: "ask", prompt: "hi" }).catch((x) => x);
      expect(e).toBeInstanceOf(AiError);
      expect(e).toMatchObject({ code: want, message: `msg ${code}` });
    }
  });

  it("no server → network", async () => {
    mockFetch(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(askAi({ task: "ask", prompt: "hi" })).rejects.toMatchObject({ code: "network" });
    mockFetch(() => new Response("<html>static host</html>", { status: 404 }));
    await expect(askAi({ task: "ask", prompt: "hi" })).rejects.toMatchObject({ code: "network" });
  });

  it("an error event after streaming started is thrown; a stream with no end is network", async () => {
    mockFetch((url) => (url === "/api/ai/usage" ? usageReply() : sse([{ t: "a" }, { error: "OpenAI couldn't finish", code: "server" }])));
    await expect(askAi({ task: "ask", prompt: "hi" })).rejects.toMatchObject({ code: "server", message: "OpenAI couldn't finish" });
    mockFetch((url) => (url === "/api/ai/usage" ? usageReply() : sse([{ t: "a" }])));
    await expect(askAi({ task: "ask", prompt: "hi" })).rejects.toMatchObject({ code: "network" });
  });

  it("Codex/Claude need the sync account (local mode)", async () => {
    mockFetch(() => json({}));
    await expect(askAi({ task: "ask", prompt: "hi", engine: "claude" })).rejects.toMatchObject({ code: "not-set-up" });
    state.ai.engine = "codex";
    await expect(askAi({ task: "ask", prompt: "hi" })).rejects.toMatchObject({ code: "not-set-up" });
  });

  it("web search always runs on the OpenAI key", async () => {
    state.ai.engine = "claude";
    mockFetch((url) => (url === "/api/ai/usage" ? usageReply() : sse([{ t: "x" }, { done: true, sources: [], model: "GPT-6 Luna" }])));
    const out = await askAi({ task: "ask", prompt: "hi", web: true });
    expect(out.engine).toBe("openai");
    expect(JSON.parse(String(calls[0].init.body)).web).toBe(true);
  });

  it("refreshUsage reads the meter and never throws", async () => {
    mockFetch(() => usageReply());
    await refreshUsage();
    mockFetch(() => {
      throw new TypeError("offline");
    });
    await expect(refreshUsage()).resolves.toBeUndefined();
  });
});

describe("classifyDoc", () => {
  const article = { title: "The history of empires", text: "The empire and the war in the ancient century. ".repeat(20) };
  const aiReply = (obj: unknown) => mockFetch((url) => (url === "/api/ai/usage" ? usageReply() : sse([{ t: JSON.stringify(obj) }, { done: true, sources: [], model: "GPT-6 Luna" }])));

  it("uses the AI's fixed JSON", async () => {
    aiReply({ genre: "History", tags: ["Empires", "war", "war"], summary: "About empires.", level: "Medium" });
    expect(await classifyDoc(article)).toEqual({ genre: "History", tags: ["empires", "war"], summary: "About empires.", level: "Medium", by: "ai" });
    const body = JSON.parse(String(calls.find((c) => c.url === "/api/ai")!.init.body));
    expect(body).toMatchObject({ task: "classify", model: "quick" });
  });

  it("never overwrites what the person set", async () => {
    aiReply({ genre: "Science", tags: ["x"], summary: "S.", level: "Easy" });
    const out = await classifyDoc({ ...article, userSet: { genre: true, tags: true }, genre: "Fiction", tags: ["mine"] });
    expect(out).toMatchObject({ genre: "Fiction", tags: ["mine"], summary: "S.", by: "ai" });
  });

  it("sends no more of the text than the person allows, and nothing when that is only what they select", async () => {
    const long = { title: "Long", text: "The empire and the war in the ancient century. ".repeat(1000) }, sent = () => JSON.parse(String(calls.findLast((c) => c.url === "/api/ai")!.init.body)).context;
    aiReply({ genre: "History", tags: [], summary: "S.", level: "Easy" });
    state.ai.share = "part";
    expect((await classifyDoc(long)).by).toBe("ai");
    expect(sent()[0].text.length).toBeLessThan(6100);
    calls.length = 0;
    state.ai.share = "passage";
    expect((await classifyDoc(long)).by).toBe("rules");
    expect(calls.filter((c) => c.url === "/api/ai")).toEqual([]);
  });

  it("checks the genre and level against the fixed lists", async () => {
    aiReply({ genre: "Made Up", tags: [], summary: "S.", level: "Hard" });
    const out = await classifyDoc(article);
    expect(out.genre).toBe("History");
    expect(["Easy", "Medium", "Dense"]).toContain(out.level);
  });

  it("falls back to the keyword rules and never throws", async () => {
    mockFetch(() => json({ error: "AI isn't set up", code: "not-set-up" }, 503));
    expect(await classifyDoc(article)).toMatchObject({ genre: "History", by: "rules" });
    state.ai.enabled = false;
    expect(await classifyDoc(article)).toMatchObject({ by: "rules" });
    aiReply("not json {");
    state.ai.enabled = true;
    expect(await classifyDoc(article)).toMatchObject({ by: "rules" });
  });
});

describe("findFreeCopy", () => {
  it("returns a found copy", async () => {
    mockFetch(() => json({ kind: "wayback", title: "Story", url: "https://web.archive.org/web/1/x", html: "<p>x</p>", sources: [{ title: "IA", url: "https://web.archive.org/web/1/x" }] }));
    expect(await findFreeCopy({ title: "Story", url: "https://x.example/" })).toEqual({
      kind: "wayback",
      title: "Story",
      url: "https://web.archive.org/web/1/x",
      html: "<p>x</p>",
      sources: [{ title: "IA", url: "https://web.archive.org/web/1/x" }],
    });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ url: "https://x.example/", title: "Story", doi: "", country: "GB", allowAi: true });
  });

  it("streams a web summary", async () => {
    mockFetch((url) =>
      url === "/api/ai/usage" ? usageReply() : sse([{ t: "AI summary (not the original article): …" }, { done: true, sources: [{ title: "S", url: "https://s.example/" }], model: "GPT-6 Luna", kind: "web-summary", title: "Story" }]),
    );
    const seen: string[] = [];
    const out = await findFreeCopy({ title: "Story" }, (s) => seen.push(s));
    expect(out).toEqual({ kind: "web-summary", title: "Story", text: "AI summary (not the original article): …", sources: [{ title: "S", url: "https://s.example/" }] });
    expect(seen).toHaveLength(1);
  });

  it("passes AI off to the server and throws its answer", async () => {
    state.ai.enabled = false;
    mockFetch(() => json({ error: "No free copy was found.", code: "off" }, 404));
    await expect(findFreeCopy({ title: "Story" })).rejects.toMatchObject({ code: "off" });
    expect(JSON.parse(String(calls[0].init.body)).allowAi).toBe(false);
  });
});

describe("Copy for ChatGPT", () => {
  it("formats the article with the question", () => {
    const t = chatGptText({ title: "T", url: "https://x.example/", text: "Body.", question: "Why?" });
    expect(t).toBe('T\nhttps://x.example/\n\nMy question: Why?\n\nThe article (quoted from a saved web page):\n"""\nBody.\n"""');
  });

  it("trims long articles with a note", () => {
    const text = ("A paragraph of text.\n").repeat(10_000);
    const t = chatGptText({ title: "T", text });
    expect(t.length).toBeLessThan(CHATGPT_MAX_CHARS + 500);
    expect(t).toMatch(/only the first \d+% is included/);
  });

  it("writes to the clipboard", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await copyForChatGpt({ title: "T", text: "Body." });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Body."));
  });
});

it("sends the selected chat model and effort without replacing the defaults", async () => {
  mockFetch(url => url === "/api/ai/usage" ? usageReply() : sse([{ t: "hello" }, { done: true, sources: [], model: "GPT-6.2 Sol" }]));
  await askAi({ task: "ask-note", prompt: "Where?", modelId: "gpt-6.2-sol", effort: "high" });
  const body = JSON.parse(String(calls.find(c => c.url === "/api/ai")!.init.body));
  expect(body).toMatchObject({ model: "quick", modelId: "gpt-6.2-sol", effort: "high" });
  expect(state.ai.effort).toBe("auto");
});

describe("askData", () => {
  const answer = (text: string, more = {}) => mockFetch((url) => (url === "/api/ai/usage" ? usageReply() : sse([{ t: text }, { done: true, sources: [], model: "GPT-6 Luna", ...more }])));
  const card = { front: "Why?", back: "Because.", quote: "because it was there" };

  it("gives the checked data and who made it", async () => {
    answer(JSON.stringify({ cards: [card, { front: "No back" }], extra: true }));
    expect(await askData("cards", { prompt: "Make cards." })).toEqual({ data: { cards: [card] }, by: "GPT-6 Luna" });
    expect(JSON.parse(String(calls.find((c) => c.url === "/api/ai")!.init.body)).task).toBe("cards");
  });

  it("is an error, never half a result, when the answer is cut off or isn't what was asked for", async () => {
    answer(JSON.stringify({ cards: [card] }).slice(0, 40), { incomplete: true });
    await expect(askData("cards", { prompt: "Make cards." })).rejects.toMatchObject({ code: "server", message: expect.stringMatching(/cut off/) });
    answer('{"questions":[]}');
    await expect(askData("cards", { prompt: "Make cards." })).rejects.toMatchObject({ code: "server", message: expect.stringMatching(/couldn’t read/) });
  });
});

describe("answers that aren't there, and a server that hasn't told", () => {
  it("takes an empty answer for no answer", async () => {
    mockFetch((url) => (url === "/api/ai/usage" ? usageReply() : sse([{ done: true, sources: [], model: "GPT-6 Luna" }])));
    await expect(askAi({ task: "ask", prompt: "hi" })).rejects.toMatchObject({ code: "server", message: "No answer came. Try again." });
  });
  it("doesn't take one failed look for “no key”, and looks again when help is opened", async () => {
    let up = false;
    mockFetch(() => (up ? usageReply() : json({ error: "no", code: "server" }, 503)));
    const seen: { available: boolean; unknown?: true }[] = [];
    function Probe() { seen.push(useAiSettings()); return null; }
    const box = document.createElement("div"), root = createRoot(box);
    await act(async () => { root.render(createElement(Probe)); });
    await act(async () => { await refreshUsage(); });
    expect(seen.at(-1)).toMatchObject({ available: false, unknown: true });
    up = true;
    await act(async () => { askIfUnknown(); await refreshUsage(); });
    expect(seen.at(-1)).toMatchObject({ available: true });
    expect(seen.at(-1)).not.toHaveProperty("unknown");
    await act(async () => root.unmount());
  });
});
