import { describe, expect, it } from "vitest";
import { handleRequest, type Env } from "./index";
import { envFrom } from "../server/index";

const cloud: Env = { READER_ACCESS_KEY: "k".repeat(43), REQUIRE_AUTH: "true" };
const ask = (path: string, method: string, env: Env = {}) => handleRequest(new Request(`http://localhost${path}`, { method }), env);

describe.each([["/api/lookup?word=run", "GET", "POST"], ["/api/speech", "POST", "GET"]])("%s", (path, method, wrong) => {
  it("is for signed-in people, takes one method and says it isn’t there yet", async () => {
    expect((await ask(path, wrong)).status).toBe(405);
    expect((await ask(path, method, cloud)).status).toBe(401);
    const out = await ask(path, method);
    expect([out.status, ((await out.json()) as { code: string }).code]).toEqual([404, "not-set-up"]);
  });
});

it("hands the server’s own settings for another service, look-ups and speech on", () => {
  const source = Object.fromEntries(["AI_BASE_URL", "AI_API_KEY", "AI_MODEL_QUICK", "AI_MODEL_DEEPER", "AI_NAME", "AI_FORM", "AI_CONTEXT_CHARS", "AI_VOICE_URL", "AI_VOICE_MODEL", "LOOKUP_CONTACT", "SPEECH_MODEL", "SPEECH_LIMIT"].map((k) => [k, "x"]));
  expect(envFrom(source)).toEqual(source);
});
