// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccessGate } from "./SignIn";
import { setAutoSync, syncChoice } from "../lib/autoSync";
import { signOut } from "../lib/workspace";
import { byText, cleanup, click, render } from "./test-utils";

afterEach(() => {
  cleanup();
  window.dispatchEvent(new StorageEvent("storage", { key: "paperdesk:logout" }));
  localStorage.clear(); sessionStorage.clear();
  vi.unstubAllGlobals();
});

it("only mounts private content after password and session verification, then unmounts on sign-out", async () => {
  vi.stubGlobal("location", { hostname: "paperdesk.example" });
  const session = () => Response.json({ expires: Date.now() + 60000 });
  const denied = () => new Response(null, { status: 401 });
  const f = vi.fn().mockResolvedValueOnce(denied()).mockResolvedValueOnce(denied())
    .mockResolvedValueOnce(session()).mockResolvedValueOnce(session()).mockResolvedValueOnce(Response.json({ expires: 0 }));
  vi.stubGlobal("fetch", f);
  const Private = vi.fn(() => <p>Saved reading</p>);
  const el = await render(<AccessGate><Private /></AccessGate>);
  expect(Private).not.toHaveBeenCalled();
  const field = el.querySelector<HTMLInputElement>('input[type="password"]')!;
  field.value = "synthetic-key".padEnd(43, "a");
  await click(byText(el, "button", "Sign in"));
  expect(el.textContent).toContain("Incorrect");
  expect(Private).not.toHaveBeenCalled();
  await click(byText(el, "button", "Sign in"));
  expect(el.textContent).toContain("Saved reading");
  await act(async () => { await signOut(); });
  expect(el.textContent).not.toContain("Saved reading");
  expect(el.querySelector<HTMLInputElement>('input[type="password"]')?.value).toBe("");
});

it("offers retry instead of rendering private content without a server check", async () => {
  vi.stubGlobal("location", { hostname: "paperdesk.example" });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ expires: Date.now() + 60000 })));
  const el = await render(<AccessGate>Saved reading</AccessGate>);
  expect(el.textContent).not.toContain("Saved reading");
  await click(byText(el, "button", "Try again"));
  expect(el.textContent).toContain("Saved reading");
});

describe("without a connection", () => {
  const HOUR = 3_600_000, away = () => Promise.reject(new TypeError("Failed to fetch"));
  const connection = (there: boolean) => { vi.stubGlobal("navigator", { onLine: there }); };
  const opens = async () => { cleanup(); return (await render(<AccessGate>Saved reading</AccessGate>)).textContent!.includes("Saved reading"); };
  /** A device where the library was open: signed in for so long, then closed and opened again. */
  async function signedIn(hours: number) {
    vi.stubGlobal("location", { hostname: "paperdesk.example" });
    connection(true);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ expires: Date.now() + hours * HOUR })));
    expect(await opens()).toBe(true);
    // What a new page load starts with: nothing but what is stored.
    vi.resetModules();
    const fresh = await import("./SignIn"), space = await import("../lib/workspace");
    return { space, opens: async () => { cleanup(); return (await render(<fresh.AccessGate>Saved reading</fresh.AccessGate>)).textContent!.includes("Saved reading"); } };
  }
  const answer = (f: () => Promise<Response>) => { const spy = vi.fn(f); vi.stubGlobal("fetch", spy); return spy; };

  it("opens until the session would have ended, and asks again as soon as it can", async () => {
    const start = await signedIn(30 * 24);
    connection(false); answer(away);
    expect(await start.opens()).toBe(true);
    // Back again: the server is asked, and what it says now counts.
    connection(true);
    const asked = answer(async () => new Response(null, { status: 401 }));
    await act(async () => { window.dispatchEvent(new Event("online")); await new Promise((r) => setTimeout(r)); });
    expect(asked).toHaveBeenCalledTimes(1);
    expect(start.space.canOpenWorkspace()).toBe(false);
    connection(false); answer(away);
    expect(await start.opens()).toBe(false);
  });

  it("does so when the server is there but broken, and never after a refusal", async () => {
    const start = await signedIn(30 * 24);
    answer(async () => new Response("Bad gateway", { status: 502 }));
    expect(await start.opens()).toBe(true);
    const next = await signedIn(30 * 24);
    answer(async () => new Response(null, { status: 403 }));
    expect(await next.opens()).toBe(false);
  });

  it("ends when the session does", async () => {
    const start = await signedIn(30 * 24);
    connection(false); answer(away);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 24 * HOUR);
    expect(await start.opens()).toBe(false);
    vi.restoreAllMocks();
  });

  it("says why it asks again, and that nothing is lost", async () => {
    const start = await signedIn(30 * 24);
    connection(false); answer(away);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 24 * HOUR);
    cleanup();
    expect(await start.opens()).toBe(false);
    expect(document.body.textContent).toContain("Your sign-in ran out. Everything is still on this device. It opens again once you’re connected and signed in.");
    // Back online the server refuses: the same words stand over the form, also the next time.
    connection(true);
    answer(async () => new Response(null, { status: 401 }));
    for (let i = 0; i < 2; i++) {
      expect(await start.opens()).toBe(false);
      expect(document.body.textContent).toContain("Your sign-in ran out. Everything is still on this device. Sign in to carry on.");
    }
    vi.restoreAllMocks();
  });

  it("goes with the browser's session on a device that isn't remembered", async () => {
    const start = await signedIn(12);
    connection(false); answer(away);
    expect(localStorage.length).toBe(0);
    expect(await start.opens()).toBe(true);
    const again = await signedIn(12);
    connection(false); answer(away);
    sessionStorage.clear();
    expect(await again.opens()).toBe(false);
  });

  it("closes at once on signing out, and the server hears of it later", async () => {
    const { space, opens } = await signedIn(30 * 24);
    connection(false); answer(away);
    expect(await opens()).toBe(true);
    await act(async () => { await space.signOut(); });
    expect(await opens()).toBe(false);
    connection(true);
    const asked = answer(async () => Response.json({ expires: 0 }));
    expect(await opens()).toBe(false);
    expect((asked.mock.calls as unknown[][]).map(([path]) => path)).toEqual(["/api/logout"]);
    // Told once. After that a start is an ordinary one.
    answer(async () => new Response(null, { status: 401 }));
    expect(await opens()).toBe(false);
  });
});

describe("keeping a device in sync", () => {
  async function signInWith(change?: (box: HTMLInputElement) => void) {
    vi.stubGlobal("location", { hostname: "paperdesk.example" });
    const session = () => Response.json({ expires: Date.now() + 60000 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(session()).mockResolvedValueOnce(session()));
    const el = await render(<AccessGate>Saved reading</AccessGate>);
    el.querySelector<HTMLInputElement>("#password")!.value = "synthetic-key".padEnd(43, "a");
    const box = el.querySelector<HTMLInputElement>('input[name="sync"]')!, ticked = box.checked;
    change?.(box);
    await click(byText(el, "button", "Sign in"));
    expect(el.textContent).toContain("Saved reading");
    return ticked;
  }

  it("is on for a device that signs in for the first time, and says so before", async () => {
    expect(syncChoice()).toBeNull();
    expect(await signInWith()).toBe(true);
    expect(syncChoice()).toBe(true);
  });

  it("stays off when the box is unticked, and is offered as off the next time", async () => {
    await signInWith((box) => { box.checked = false; });
    expect(syncChoice()).toBe(false);
    cleanup();
    window.dispatchEvent(new StorageEvent("storage", { key: "paperdesk:logout" }));
    expect(await signInWith()).toBe(false);
    expect(syncChoice()).toBe(false);
  });

  it("changes nothing when signing in fails", async () => {
    setAutoSync(false);
    vi.stubGlobal("location", { hostname: "paperdesk.example" });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(null, { status: 401 })));
    const el = await render(<AccessGate>Saved reading</AccessGate>);
    el.querySelector<HTMLInputElement>("#password")!.value = "synthetic-key".padEnd(43, "a");
    el.querySelector<HTMLInputElement>('input[name="sync"]')!.checked = true;
    await click(byText(el, "button", "Sign in"));
    expect(syncChoice()).toBe(false);
  });
});
