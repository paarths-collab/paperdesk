import { describe, expect, it } from "vitest";
import { envFrom, originalRequest, GET, POST } from "./index";

describe("shared Node entry", () => {
  it("rebuilds the /api route after the rewrite", () => {
    const r = originalRequest(new Request("https://x.test/api?__path=ai/usage&day=1"));
    const u = new URL(r.url);
    expect(u.pathname).toBe("/api/ai/usage");
    expect(u.searchParams.get("__path")).toBeNull();
    expect(u.searchParams.get("day")).toBe("1");
  });

  it("keeps a request that wasn't rewritten", () => {
    const req = new Request("https://x.test/api/health");
    expect(originalRequest(req)).toBe(req);
  });

  it("passes a POST body through", async () => {
    const r = originalRequest(new Request("https://x.test/api?__path=ai", { method: "POST", body: '{"a":1}' }));
    expect(await r.text()).toBe('{"a":1}');
  });

  it("reads server-only workspace settings", () => {
    const env = envFrom({ SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "server-secret", READER_ACCESS_KEY: "device-key", OPENAI_API_KEY: "k", OTHER: "x" });
    expect(env).toEqual({ READER_ACCESS_KEY: "device-key", OPENAI_API_KEY: "k" });
  });

  it("passes on what each optional part is set up with", () => {
    const names = ["MAIL_DOMAIN", "MAIL_PROVIDER", "MAIL_INBOUND_SECRET", "MAIL_API_KEY", "READER_SECRETS_KEY", "READER_CONTACT", "CATALOGUE_PRIVATE_HOSTS", "DROPBOX_APP_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];
    const source = Object.fromEntries(names.map((n) => [n, "x"]));
    expect(envFrom(source)).toEqual(source);
  });

  it("only allows the Neon connection in hosted mode", () => {
    const source = { NEON_DATABASE_URL: "test-only" };
    expect(envFrom(source).NEON_DATABASE_URL).toBe("test-only");
    expect(envFrom({ ...source, LOCAL_ONLY: "true" }).NEON_DATABASE_URL).toBeUndefined();
  });

  it("ignores retired database credentials", () => {
    expect(envFrom({ DATABASE_URL: "postgresql://user:secret@db.example/library", VITE_DATABASE_URL: "ignored" })).toEqual({});
  });

  it.each([{ VERCEL: "1" }, { NODE_ENV: "production" }])("requires private access configuration on deployed servers: %j", (source) => {
    expect(envFrom(source).REQUIRE_AUTH).toBe("true");
  });

  it("answers health through the rewrite", async () => {
    const res = await GET(new Request("https://x.test/api?__path=health"));
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it("says AI isn't set up without a key", async () => {
    const res = await POST(new Request("https://x.test/api?__path=ai", { method: "POST", body: JSON.stringify({ task: "ask", prompt: "hi", context: [], model: "quick" }) }));
    expect((await res.json()).code).toBe("not-set-up");
  });
});
