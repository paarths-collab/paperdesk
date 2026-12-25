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
  localStorage.clear();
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
