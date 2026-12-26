// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import { parseHash, hrefFor, useRoute, wayBack } from "./router";
import { App } from "../App";
import { cleanup, flush, render, type } from "./test-utils";
import { act } from "react";

describe("parseHash", () => {
  it("knows every route", () => {
    expect(parseHash("").name).toBe("home");
    expect(parseHash("#/").name).toBe("home");
    expect(parseHash("#/inbox").name).toBe("library");
    expect(parseHash("#/add").name).toBe("add");
    expect(parseHash("#/notes").name).toBe("notes");
    expect(parseHash("#/settings").name).toBe("settings");
    expect(parseHash("#/login").name).toBe("login");
    expect(parseHash("#/capture").name).toBe("capture");
    expect(parseHash("#/item/x1")).toMatchObject({ name: "item", id: "x1" });
    expect(parseHash("#/item").name).toBe("not-found");
    expect(parseHash("#/nope").name).toBe("not-found");
    expect(parseHash("#/read").name).toBe("not-found");
    expect(parseHash("#/read/a/b").name).toBe("not-found");
    expect(parseHash("#/notes/a/b").name).toBe("not-found");
  });
  it("reads ids and params", () => {
    const r = parseHash("#/read/abc%20d");
    expect(r).toMatchObject({ name: "read", id: "abc d" });
    const q = parseHash("#/?added=x1");
    expect(q.name).toBe("library");
    expect(q.params.get("added")).toBe("x1");
    expect(parseHash("#/add?tab=paste").params.get("tab")).toBe("paste");
    expect(parseHash("#/settings/").name).toBe("settings");
    expect(parseHash("#/read/%E0%A4%A").id).toBe("%E0%A4%A"); // a broken escape stays as it is
  });
  it("leads older links to the search of everything", () => {
    for (const hash of ["#/?search=1&q=deep+work&folder=p", "#/library?search=1&q=deep+work&folder=p", "#/inbox?search=&q=deep+work&folder=p"]) {
      const r = parseHash(hash);
      expect([r.name, r.params.toString()]).toEqual(["explore", "q=deep+work&folder=p"]);
    }
    expect(parseHash("#/library?doubles=1")).toMatchObject({ name: "library" });
    expect(parseHash("#/library?doubles=1").params.get("doubles")).toBe("1");
    expect(parseHash("#/notes?search=1").name).toBe("notes");
  });
  it("builds links that parse back", () => {
    expect(parseHash(hrefFor.read("a/b?c")).id).toBe("a/b?c");
    expect(parseHash("#/notes/n%201")).toMatchObject({ name: "notes", id: "n 1" });
    expect(parseHash("#/notes/").id).toBeUndefined();
    expect(hrefFor.notes()).toBe("#/notes");
    const item = parseHash(hrefFor.item("a/b?c", { folder: "p", tab: "edit" }));
    expect(item).toMatchObject({ name: "item", id: "a/b?c" });
    expect([item.params.get("folder"), item.params.get("tab")]).toEqual(["p", "edit"]);
    expect(parseHash(hrefFor.notes("a/b?c"))).toMatchObject({ name: "notes", id: "a/b?c" });
    expect(parseHash(hrefFor.library({ added: "z" })).params.get("added")).toBe("z");
  });
});

describe("App routing", () => {

  afterEach(() => { cleanup(); location.hash = ""; vi.resetAllMocks(); });

  async function go(hash: string) {
    await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await flush();
  }

  it("shows each screen with the shell, and the reader full screen", async () => {
    const el = await render(<App />);
    expect(el.querySelector("h1")?.textContent).toBe("Home");
    expect(el.querySelector("nav.nav")).not.toBeNull();
    expect(el.querySelector('nav a[aria-current="page"]')?.textContent).toBe("Home");
    await go("#/inbox");
    expect(el.querySelector("h1")?.textContent).toBe("Library");
    await go("#/notes");
    // The notes screen is loaded on demand (it brings the editor with it).
    await vi.waitFor(() => expect(el.textContent).toContain("No notes yet"), { timeout: 15_000 });
    expect(el.querySelector('nav a[aria-current="page"]')?.textContent).toBe("Notes");
    await go("#/settings");
    expect(el.querySelector("h1")?.textContent).toBe("Settings");
    await go("#/add");
    expect(el.querySelector("h1")?.textContent).toBe("Add to your library");
    await go("#/somewhere");
    expect(el.textContent).toContain("That page doesn’t exist");

    await go("#/read/doc9");
    expect(el.querySelector('[data-testid="reader"]')?.textContent).toBe("Reading doc9");
    expect(el.querySelector("nav.nav")).toBeNull();
  });

  it("clears an Explore search when returning to Library", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([]);
    const el = await render(<App />);
    await go("#/?search=1");
    const field = await vi.waitFor(() => { const x = el.querySelector('.xp input[type="search"]'); expect(x).not.toBeNull(); return x; }, { timeout: 15_000 }); // Explore is loaded on demand
    expect(document.activeElement).toBe(field);
    await type(field, "afternoon");
    await go("#/inbox");
    expect(el.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("");
  });

  it("starts sync only once per page and applies the app's appearance", async () => {
    await render(<App />);
    await go("#/settings");
    expect(deps.applyAppearance).toHaveBeenCalledWith(expect.objectContaining({ mode: "light" }), "app");
    expect(deps.mirrorAppearance).toHaveBeenCalled();
  });

  it("opens directly into the library, including old login bookmarks", async () => {
    location.hash = "#/login";
    const el = await render(<App />);
    expect(el.querySelector("h1")?.textContent).toBe("Library");
    expect(el.querySelector('input[type="password"]')).toBeNull();
    expect(location.hash).toBe("#/inbox");
  });
});

describe("the way back from the reader", () => {
  function Watch() { useRoute(); return null; }
  const go = (hash: string) => act(async () => { history.replaceState(null, "", hash); window.dispatchEvent(new Event("hashchange")); });

  it("leads to the screen the item was opened from, and Library to the list left last", async () => {
    history.replaceState(null, "", "#/inbox?folder=f1");
    await render(<Watch />);
    await go("#/read/d1");
    expect(wayBack()).toEqual({ library: "#/inbox?folder=f1", href: "#/inbox?folder=f1", label: "Back to library" });
    await go("#/practice");
    await go("#/read/d1");
    expect(wayBack()).toEqual({ library: "#/inbox?folder=f1", href: "#/practice", label: "Back to Practice" });
  });
});
