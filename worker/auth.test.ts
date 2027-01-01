import { afterEach, describe, expect, it, vi } from "vitest";
import { browserSession } from "./auth";

/** Stands in for the sessions table: one row for each digest, with its end. */
const rows = new Map<string, number>();
vi.mock("./postgres", () => ({
  database: () => {
    const sql = async (text: TemplateStringsArray, ...values: unknown[]) => {
      const q = text.join("?");
      if (q.startsWith("SELECT")) { const end = rows.get(values[0] as string); return end !== undefined && end > (values[1] as number) ? [{ expires: String(end) }] : []; }
      if (q.startsWith("INSERT")) rows.set(values[0] as string, values[1] as number);
      if (q.startsWith("UPDATE")) rows.set(values[1] as string, values[0] as number);
      return [];
    };
    return Object.assign(sql, { begin: async (fn: (tx: typeof sql) => Promise<void>) => fn(sql) });
  },
}));

const KEY = "synthetic-private-library-key".padEnd(43, "x"), env = { READER_ACCESS_KEY: KEY, NEON_DATABASE_URL: "postgres://test" };
const HOUR = 3_600_000, DAY = 24 * HOUR;
const request = (headers: Record<string, string>) => new Request("https://reader.test/api/session", { headers: { "x-paperdesk": "1", ...headers } });
async function signedIn(remember: boolean) {
  const { cookie } = await browserSession(request({ authorization: "Bearer " + KEY, "x-paperdesk-remember": remember ? "1" : "0" }), env, "login");
  const check = () => browserSession(request({ cookie: cookie!.split(";")[0] }), env, "check");
  return { cookie: cookie!, check };
}
const later = (ms: number) => vi.spyOn(Date, "now").mockReturnValue(Date.now() + ms);

describe("how long a sign-in lasts", () => {
  afterEach(() => { vi.restoreAllMocks(); rows.clear(); });

  it("gives a remembered device that is used a new end and a new cookie", async () => {
    const { cookie, check } = await signedIn(true), token = cookie.split(";")[0];
    later(8 * DAY);
    expect((await check()).cookie).toBeUndefined();
    vi.restoreAllMocks();
    later(10 * DAY);
    const renewed = await check();
    expect(renewed.expires - Date.now()).toBe(30 * DAY);
    expect(renewed.cookie).toBe(`${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000`);
    vi.restoreAllMocks();
    later(39 * DAY); // past the first end
    await expect(check()).resolves.toBeTruthy();
  });

  it("renews it also in its last hours, and never once it has ended", async () => {
    const { check } = await signedIn(true);
    later(30 * DAY - HOUR);
    expect((await check()).cookie).toBeDefined();
    vi.restoreAllMocks();
    later(61 * DAY);
    await expect(check()).rejects.toThrow();
  });

  it("never moves the end of a sign-in that isn't remembered", async () => {
    const { check } = await signedIn(false);
    const first = await check();
    later(11 * HOUR);
    expect(await check()).toEqual({ expires: first.expires });
    vi.restoreAllMocks();
    later(13 * HOUR);
    await expect(check()).rejects.toThrow();
  });
});
