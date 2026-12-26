// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, canOpenWorkspace, clearLegacyAccess, openWorkspace, restoreSession, sessionEnded, signIn, signOut } from "./workspace";

const KEY = "synthetic-hosted-api-key-".padEnd(43, "x");
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); history.replaceState(null, "", "/"); });
afterEach(() => {
  window.dispatchEvent(new StorageEvent("storage", { key: "paperdesk:logout" }));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps localhost independent of cookies and stored credentials", async () => {
  localStorage.setItem("reader:device-key", "retired-private-key");
  const f = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}")); vi.stubGlobal("fetch", f);
  expect(canOpenWorkspace()).toBe(true);
  await apiFetch("/api/transcribe", { method: "POST", body: "sample" });
  const init = f.mock.calls[0][1];
  expect(init.credentials).toBe("omit");
  expect(new Headers(init.headers).get("authorization")).toBeNull();
});

describe("hosted sign-in", () => {
  beforeEach(() => {
    vi.stubGlobal("location", { origin: "https://reader.example.com", hostname: "reader.example.com", pathname: "/", search: "", hash: "#/connect?key=" + KEY });
  });
  it("scrubs previous links and saved keys without using them to unlock the workspace", () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    localStorage.setItem("reader:api-key", KEY);
    localStorage.setItem("reader:device-key", "retired-private-key");
    const replace = vi.spyOn(history, "replaceState");
    clearLegacyAccess();
    expect(localStorage.length).toBe(0);
    expect(replace).toHaveBeenCalledWith(null, "", "/#/settings?section=devices");
    replace.mockRestore();
    expect(f).not.toHaveBeenCalled();
    expect(canOpenWorkspace()).toBe(false);
  });
  it("requires a verified cookie and never persists the password in browser storage", async () => {
    const f = vi.fn(async (path: string, _init: RequestInit) => Response.json({ expires: path === "/api/logout" ? 0 : Date.now() + 60000 }));
    vi.stubGlobal("fetch", f);
    await signIn(KEY, true);
    expect(canOpenWorkspace()).toBe(true);
    expect(localStorage.length).toBe(0);
    const [path, login] = f.mock.calls[0];
    expect(path).toBe("/api/session");
    expect(login.method).toBe("POST");
    expect(new Headers(login.headers).get("authorization")).toBe("Bearer " + KEY);
    expect(new Headers(login.headers).get("x-paperdesk-remember")).toBe("1");
    await apiFetch("/api/sync", { method: "POST" });
    for (const [, init] of f.mock.calls.slice(1)) {
      expect(init.credentials).toBe("same-origin");
      expect(new Headers(init.headers).get("x-paperdesk")).toBe("1");
      expect(new Headers(init.headers).has("authorization")).toBe(false);
    }
    await signOut();
    expect(canOpenWorkspace()).toBe(false);
    expect(f.mock.calls.at(-1)?.[0]).toBe("/api/logout");
  });
  it("stays locked on a rejected password, unavailable server or missing cookie", async () => {
    const f = vi.fn(async () => new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", f);
    await expect(signIn(KEY, false)).rejects.toThrow(/Incorrect/);
    f.mockResolvedValueOnce(Response.json({ expires: Date.now() + 60000 }));
    await expect(signIn(KEY, false)).rejects.toThrow(/cookies/);
    f.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
    await expect(restoreSession()).rejects.toThrow();
    expect(canOpenWorkspace()).toBe(false);
  });
  it("locks on expiration, a revoked cookie or another tab signing out", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => Response.json({ expires: Date.now() + 60000 }));
    vi.stubGlobal("fetch", f);
    await restoreSession();
    expect(canOpenWorkspace()).toBe(true);
    vi.advanceTimersByTime(60001);
    expect(canOpenWorkspace()).toBe(false);
    await restoreSession();
    f.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await apiFetch("/api/ai/usage");
    expect(canOpenWorkspace()).toBe(false);
    await restoreSession();
    window.dispatchEvent(new StorageEvent("storage", { key: "paperdesk:logout" }));
    expect(canOpenWorkspace()).toBe(false);
  });
});

describe("why the library closed", () => {
  const DAY = 86_400_000;
  beforeEach(() => { vi.stubGlobal("location", { origin: "https://reader.example.com", hostname: "reader.example.com", pathname: "/", search: "", hash: "" }); });
  const answers = (days: number) => { const f = vi.fn(async (_path: string) => Response.json({ expires: Date.now() + days * DAY })); vi.stubGlobal("fetch", f); return f; };

  it("is kept when the sign-in ran out or was refused, and forgotten at the next sign-in", async () => {
    vi.useFakeTimers();
    answers(1 / 1440);
    await restoreSession();
    vi.advanceTimersByTime(60_001);
    expect(sessionEnded()).toBe("ran-out");
    const f = answers(30);
    await restoreSession();
    expect(sessionEnded()).toBe("");
    f.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await apiFetch("/api/ai", { method: "POST" });
    expect([canOpenWorkspace(), sessionEnded()]).toEqual([false, "refused"]);
  });

  it("isn't said after signing out, here or in another tab", async () => {
    answers(30);
    await restoreSession();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ expires: 0 })));
    await signOut();
    expect(sessionEnded()).toBe("");
    localStorage.setItem("paperdesk:ended", "refused");
    window.dispatchEvent(new StorageEvent("storage", { key: "paperdesk:logout" }));
    expect(sessionEnded()).toBe("");
  });

  it("isn't said to a device that was never signed in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    await openWorkspace();
    expect(sessionEnded()).toBe("");
  });

  it("asks again when a remembered sign-in runs short, so that it is renewed", async () => {
    const f = answers(20);
    await restoreSession();
    f.mockImplementation(async () => Response.json({ expires: Date.now() + 30 * DAY }));
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r));
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r));
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("doesn't lock a tab whose end another tab has moved on", async () => {
    vi.useFakeTimers();
    answers(1 / 1440);
    await restoreSession();
    localStorage.setItem("paperdesk:open-until", String(Date.now() + 30 * DAY));
    sessionStorage.clear();
    vi.advanceTimersByTime(60_001);
    expect(canOpenWorkspace()).toBe(true);
  });
});

describe("a connection that is there but doesn't answer", () => {
  it("opens by the server's last answer after a second", async () => {
    vi.stubGlobal("location", { origin: "https://reader.example.com", hostname: "reader.example.com", pathname: "/", search: "", hash: "" });
    vi.useFakeTimers();
    localStorage.setItem("paperdesk:open-until", String(Date.now() + 30 * 86_400_000));
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    let opened = false;
    void openWorkspace().then(() => { opened = true; });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(opened).toBe(true);
  });
});
