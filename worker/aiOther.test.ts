// Another AI service than OpenAI, with stand-in services on this computer: both forms of request, the ways they go
// wrong, and that OpenAI's key never leaves for them.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forgetServices } from "./aiOther";
import { ownVoice, serviceInfo, serviceUrl, usesOther } from "./aiService";
import { handleRequest, type Env } from "./index";

interface Seen { path: string; key: string | undefined; body: Record<string, unknown> & { messages?: { content: string }[] } }
let server: Server, base = "", seen: Seen[] = [];
let answer: (req: Seen, res: ServerResponse) => void = () => {};

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res) => {
    const pieces: Buffer[] = [];
    req.on("data", (d: Buffer) => pieces.push(d));
    req.on("end", () => {
      const text = Buffer.concat(pieces).toString();
      const got = { path: req.url!, key: req.headers.authorization, body: req.headers["content-type"]?.includes("json") ? JSON.parse(text) : { raw: text } };
      seen.push(got);
      answer(got, res);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
});
afterAll(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => { seen = []; forgetServices(); });

const env = (more: Partial<Env> = {}): Env => ({ OPENAI_API_KEY: "sk-openai-secret", AI_BASE_URL: base, AI_MODEL_QUICK: "small", AI_NAME: "My own model", ...more });
const post = async (body: unknown, e = env()) => {
  const res = await handleRequest(new Request("http://localhost/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e);
  const text = await res.text();
  return { status: res.status, events: res.headers.get("content-type")?.includes("event-stream") ? text.split("\n\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5))) : [JSON.parse(text)] };
};
const ASK = { task: "ask", prompt: "What is it?", context: [{ label: "Article", title: "T", text: "Some words." }], model: "quick", effort: "high", modelId: "gpt-5-mini" };
const TALK = { task: "podcast", prompt: "Write 14 lines.", context: ASK.context };
const written = (events: { t?: string }[]) => events.map((e) => e.t ?? "").join("");

/** Chat Completions, streamed in awkward pieces. */
const chat = (text: string, finish = "stop") => (_: Seen, res: ServerResponse) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const all = [...text.match(/[\s\S]{1,3}/g)!.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`), `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\n`, "data: [DONE]\n\n"].join("");
  for (const piece of all.match(/[\s\S]{1,7}/g)!) res.write(piece);
  res.end();
};
const refuse = (status: number, message = "no") => (_: Seen, res: ServerResponse) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message } })); };

describe("asking another service", () => {
  it("sends only what it knows, never OpenAI’s key, and ignores a model the app names", async () => {
    answer = chat("<think>hmm</think>An answer.");
    const { events } = await post(ASK);
    expect(written(events)).toBe("An answer.");
    expect(events.at(-1)).toMatchObject({ done: true, model: "small" });
    expect(seen[0].path).toBe("/v1/chat/completions");
    expect(seen[0].key).toBeUndefined();
    expect(Object.keys(seen[0].body).sort()).toEqual(["max_tokens", "messages", "model", "stream"]);
    expect(seen[0].body.model).toBe("small");
  });
  it("uses its own key where one is set", async () => {
    answer = chat("ok");
    await post(ASK, env({ AI_API_KEY: "theirs" }));
    expect(seen[0].key).toBe("Bearer theirs");
  });
  it("can’t be pointed elsewhere by the app", async () => {
    answer = chat("ok");
    await post({ ...ASK, AI_BASE_URL: "http://10.0.0.1/v1", baseUrl: "http://10.0.0.1/v1", url: "http://10.0.0.1" });
    expect(seen).toHaveLength(1);
  });
  it("finds out that a service only has the Responses form", async () => {
    answer = (req, res) => {
      if (req.path !== "/v1/responses") return refuse(404)(req, res);
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`data: {"type":"response.output_text.delta","delta":"Hello"}\n\ndata: {"type":"response.completed","response":{}}\n\n`);
    };
    const { events } = await post(ASK);
    expect(written(events)).toBe("Hello");
    expect(Object.keys(seen[1].body).sort()).toEqual(["input", "instructions", "max_output_tokens", "model", "stream"]);
  });
  it("asks in words when the service won’t take a shape, checks the answer and asks once more", async () => {
    const good = { title: "Talk", lines: [{ who: "A", text: "Hello.", quote: "" }] };
    let n = 0;
    answer = (req, res) => {
      if (req.body.response_format) return refuse(400, "response_format is not supported")(req, res);
      return chat(n++ ? "```json\n" + JSON.stringify(good) + "\n```" : "Sure! Here you go.")(req, res);
    };
    const { events } = await post(TALK);
    expect(JSON.parse(written(events))).toEqual(good);
    expect(seen).toHaveLength(3);
    expect(seen[1].body.messages![0].content).toContain("JSON schema");
    expect(seen[2].body.messages!.at(-1)!.content).toContain("couldn’t be read");
  });
  it("says so plainly when two answers can’t be read", async () => {
    answer = chat("{\"nothing\": true}");
    const { events } = await post(TALK);
    expect(events).toEqual([expect.objectContaining({ error: expect.stringContaining("couldn’t read") })]);
    expect(seen).toHaveLength(2);
  });
  it("reports a wrong key, a refusal, a cut-off and a dropped connection", async () => {
    answer = refuse(401, "bad key sk-echoed");
    const wrong = await post(ASK, env({ AI_API_KEY: "theirs" }));
    expect(JSON.stringify(wrong.events)).toContain("AI_API_KEY");
    expect(JSON.stringify(wrong.events)).not.toContain("sk-echoed");
    answer = chat("Half", "length");
    expect((await post(ASK)).events.at(-1)).toMatchObject({ incomplete: true });
    answer = chat("x", "content_filter");
    expect((await post(ASK)).events.at(-1)).toMatchObject({ error: expect.any(String) });
    answer = (_, res) => { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`data: {"choices":[{"delta":{"content":"Ha"}}]}\n\n`); setTimeout(() => res.destroy(), 20); };
    expect((await post(ASK)).events.at(-1)).toMatchObject({ error: expect.any(String) });
  });
  it("gives up on a service that never answers when the person does", async () => {
    answer = () => {};
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 100);
    const res = await handleRequest(new Request("http://localhost/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ASK), signal: stop.signal }), env());
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
  it("sends less to a small window and says the model saw only a part", async () => {
    answer = chat("ok");
    const { events } = await post({ ...ASK, context: [{ label: "Article", title: "T", text: "word ".repeat(2000) }] }, env({ AI_CONTEXT_CHARS: "2000" }));
    expect(seen[0].body.messages!.map((m) => m.content).join("").length).toBeLessThan(6000);
    expect(events.at(-1).model).toContain("saw only part");
  });
  it("can’t search the web, and says so before anything is sent or counted", async () => {
    const out = await post({ ...ASK, web: true });
    expect(JSON.stringify(out.events)).toContain("can’t search the web");
    expect(seen).toEqual([]);
  });
});

describe("settings for another service", () => {
  it("takes https anywhere and plain http only close by", () => {
    for (const ok of ["https://openrouter.ai/api/v1", "http://localhost:11434/v1", "http://192.168.1.5/v1", "http://nas.local/v1"]) expect(serviceUrl(ok), ok).not.toBeNull();
    for (const bad of ["http://example.com/v1", "ftp://localhost", "http://user:pw@localhost/v1", "nonsense"]) expect(serviceUrl(bad), bad).toBeNull();
  });
  it("describes nothing when all is OpenAI, and the service when not", () => {
    expect(serviceInfo({ OPENAI_API_KEY: "k" })).toBeUndefined();
    expect(usesOther({})).toBe(false);
    expect(serviceInfo(env())).toEqual({ name: "My own model", openAi: false, webSearch: false, priced: false, voice: "", contextChars: 12_000 });
  });
  it("gives the voice server the AI key only when it is the same place", () => {
    expect(ownVoice(env({ AI_API_KEY: "k", AI_VOICE_URL: "http://localhost:9/v1" }))).toMatchObject({ key: "", url: "http://localhost:9/v1/audio/transcriptions" });
    expect(ownVoice(env({ AI_API_KEY: "k", AI_VOICE_URL: base }))!.key).toBe("k");
  });
  it("turns a recording into text on the owner’s server, and never sends it to OpenAI otherwise", async () => {
    const record = (e: Env) => handleRequest(new Request("http://localhost/api/transcribe", { method: "POST", headers: { "content-type": "audio/webm" }, body: "sound" }), e);
    const none = await record(env());
    expect(((await none.json()) as { error: string }).error).toContain("nothing is sent to OpenAI");
    expect(seen).toEqual([]);
    answer = (_, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ text: "hello there" })); };
    const own = await record(env({ AI_VOICE_URL: base, AI_VOICE_MODEL: "local-whisper" }));
    expect(await own.json()).toMatchObject({ text: "hello there" });
    expect(seen[0].path).toBe("/v1/audio/transcriptions");
    expect(seen[0].key).toBeUndefined();
  });
});
