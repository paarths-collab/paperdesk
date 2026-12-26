// The paid voice, with stand-ins for OpenAI: who may ask, how much, and what goes out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest, type Env } from "./index";
import { resetSpeechUsage, speechLimit, wav } from "./speech";

const env: Env = { OPENAI_API_KEY: "sk-secret", SPEECH_MODEL: "tts-1" };
const post = (body: unknown, e: Env = env, type = "application/json") =>
  handleRequest(new Request("http://localhost/api/speech", { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) }), e);
const code = async (r: Response) => ((await r.json()) as { code: string }).code;
let sent: { url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  sent = [];
  resetSpeechUsage();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/speech", () => {
  it("is not there without the setting or the key", async () => {
    for (const e of [{ OPENAI_API_KEY: "k" }, { SPEECH_MODEL: "tts-1" }]) expect((await post({ text: "Hi", voice: "A" }, e)).status).toBe(404);
    expect(sent).toEqual([]);
  });
  it("is for signed-in people", async () => {
    expect((await post({ text: "Hi", voice: "A" }, { ...env, REQUIRE_AUTH: "true", READER_ACCESS_KEY: "k".repeat(43) })).status).toBe(401);
    expect(sent).toEqual([]);
  });
  it("says it in the server’s model, one voice for each speaker", async () => {
    const out = await post({ text: "Hello", voice: "B", model: "other", url: "http://evil" });
    expect([out.status, out.headers.get("content-type"), (await out.arrayBuffer()).byteLength]).toEqual([200, "audio/mpeg", 3]);
    expect(sent).toEqual([{ url: "https://api.openai.com/v1/audio/speech", body: { model: "tts-1", voice: "onyx", input: "Hello", response_format: "mp3" } }]);
  });
  it("refuses what is not words to say", async () => {
    expect(await code(await post({ text: "  ", voice: "A" }))).toBe("bad-request");
    expect(await code(await post({ text: "x".repeat(2001), voice: "A" }))).toBe("too-long");
    expect(await code(await post({ text: "Hi", voice: "C" }))).toBe("bad-request");
    expect((await post("Hi", env, "text/plain")).status).toBe(400);
    expect(sent).toEqual([]);
  });
  it("has a daily limit of its own", async () => {
    const one = { ...env, SPEECH_LIMIT: "1" };
    expect((await post({ text: "a", voice: "A" }, one)).status).toBe(200);
    expect(await code(await post({ text: "b", voice: "A" }, one))).toBe("limit");
    expect([speechLimit(undefined), speechLimit("0"), speechLimit("lots")]).toEqual([400, 0, 0]);
  });
  it("never passes on what OpenAI said when it fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("key sk-secret is wrong", { status: 401 })));
    const out = await post({ text: "Hi", voice: "A" });
    expect(await out.text()).not.toContain("sk-secret");
    expect(out.status).toBeGreaterThanOrEqual(400);
  });
  it("speaks to a realtime model over its own connection and gives back a sound file", async () => {
    const events: Record<string, unknown>[] = [];
    let address = "";
    class FakeSocket extends EventTarget {
      constructor(url: string) { super(); address = url; queueMicrotask(() => this.dispatchEvent(new Event("open"))); }
      send(data: string) {
        const event = JSON.parse(data) as { type: string };
        events.push(event);
        if (event.type !== "response.create") return;
        for (const back of [{ type: "response.output_audio.delta", delta: btoa("abcd") }, { type: "response.done", response: { status: "completed" } }])
          this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(back) }));
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", FakeSocket);
    const out = await post({ text: "Hello", voice: "A" }, { ...env, SPEECH_MODEL: "gpt-realtime-2.1-mini" });
    const bytes = new Uint8Array(await out.arrayBuffer());
    expect(out.headers.get("content-type")).toBe("audio/wav");
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("RIFF");
    expect(bytes.length).toBe(48);
    expect(address).toBe("wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini");
    expect(events.map((e) => e.type)).toEqual(["session.update", "conversation.item.create", "response.create"]);
    expect(wav([new Uint8Array(2)]).length).toBe(46);
  });
});
