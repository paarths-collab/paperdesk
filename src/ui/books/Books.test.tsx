// @vitest-environment jsdom
// The books screen, with stand-in catalogues: nothing is asked until pressed, one search over all of them, and a
// book's way into the library.
import "fake-indexeddb/auto";
import { byText, cleanup, click, flush, render, submit, type } from "../test-utils";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentUser } from "../../lib/db";
import { addFeed, listFeeds } from "../../lib/study";
import { Books } from "./Books";

const PG = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Books: walden</title><entry><title>Walden</title><content type="text">Henry David Thoreau</content><link type="application/atom+xml;profile=opds-catalog" rel="subsection" href="/ebooks/205.opds"/></entry></feed>`;
const ONE = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Walden</title><entry><id>urn:gutenberg:205:3</id><title>Walden</title><author><name>Thoreau, Henry David</name></author><rights>Public domain in the USA.</rights><link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/ebooks/205.epub3.images" length="600000"/></entry></feed>`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const asked: string[] = [];

function serve(path: string): Response {
  const url = new URL(path, "http://localhost");
  const target = url.searchParams.get("url")!;
  asked.push(target);
  if (url.pathname.endsWith("/file")) return json({ error: "This Paperdesk has no contact address set.", code: "no-contact" }, 409);
  const text = /\d+\.opds$/.test(target) ? ONE : /gutenberg/.test(target) ? PG
    : /openlibrary|archive\.org/.test(target) ? JSON.stringify({ metadata: { title: "s" }, publications: [{ metadata: { title: "Walden", author: "Thoreau, Henry David" }, links: [] }] }) : "<feed xmlns='http://www.w3.org/2005/Atom'><title>x</title></feed>";
  return json({ status: 200, url: target, type: "", text });
}

let n = 0;
beforeEach(() => {
  setCurrentUser(`books-${n++}`);
  localStorage.clear();
  asked.length = 0;
  location.hash = "#/books";
  vi.stubGlobal("fetch", vi.fn(async (path: string) => serve(path)));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
let el: HTMLElement;
const find = (name: RegExp | string) => byText(el, "button", name) ?? el.querySelector(`button[aria-label="${String(name)}"]`);
const press = (name: RegExp | string) => click(find(name));
const see = (text: string) => vi.waitFor(async () => { await flush(1); expect(el.textContent).toContain(text); });
const field = (label: string) => byText(el, "label", label)?.querySelector("input") ?? el.querySelector(`input[aria-label*="${label}" i]`);

describe("free books", () => {
  it("shows first books and libraries without asking any of them", async () => {
    el = await render(<Books />);
    expect(byText(el, "h2", "Good first books")).toBeTruthy();
    for (const name of ["Project Gutenberg", "Standard Ebooks", "Open Library", "Internet Archive"]) expect(find(name)).toBeTruthy();
    expect(asked).toEqual([]);
  });

  it("searches them all at once and shows one book once", async () => {
    el = await render(<Books />);
    await type(el.querySelector('input[type="search"]'), "walden");
    await submit(el.querySelector('form[role="search"]'));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await see("1 book found.");
    expect(find(/Walden/)!.textContent).toMatch(/Project Gutenberg|Open Library|Internet Archive/);
    expect(asked.filter((u) => /walden/.test(u))).toHaveLength(3);
    expect(asked.some((u) => /standardebooks/.test(u))).toBe(false);
  });

  it("opens a first book, says where it is free, and offers the file by hand when it can’t fetch it", async () => {
    el = await render(<Books />);
    await press(/Alice’s Adventures/);
    await see("Add to library");
    expect(el.textContent).toContain("Free in the United States. Elsewhere, check your local law.");
    await press(/Add to library/);
    await see("This library can’t be reached from here.");
    expect(document.body.textContent).not.toContain("contact address");
    expect(find("Choose the downloaded file here")).toBeTruthy();
    expect(byText(el, "a", "Open the book’s page")!.getAttribute("href")).toBe("https://www.gutenberg.org/ebooks/11");
  });

  it("adds your own server: the address is kept with your sources, the password only on this device", async () => {
    el = await render(<Books />);
    await type(field("Address"), "https://books.example.org/opds");
    await type(field("User name"), "ann");
    await submit(el.querySelector("form.bk-form"));
    await vi.waitFor(async () => expect(await listFeeds()).toMatchObject([{ kind: "opds", url: "https://books.example.org/opds", title: "books.example.org" }]));
    expect(JSON.stringify(await listFeeds())).not.toContain("ann");
    expect(localStorage.getItem("paperdesk:catalogue:https://books.example.org")).toContain("ann");
    await press("Remove books.example.org");
    await vi.waitFor(async () => expect(await listFeeds()).toEqual([]));
    expect(localStorage.getItem("paperdesk:catalogue:https://books.example.org")).toBeNull();
  });
});

describe("a link to a list, and a catalogue’s own links", () => {
  const go = (params: Record<string, string>) => { location.hash = `#/books?${new URLSearchParams(params)}`; };
  const home = () => addFeed({ url: "http://home.lan/opds", kind: "opds", title: "My shelf" });

  it("asks before it opens an address that isn’t one of your libraries, whatever name it claims", async () => {
    await home();
    for (const from of ["", "openlibrary"]) {
      go({ list: "https://evil.example/opds", ...(from && { from }) });
      el = await render(<Books />);
      await see("This would open a catalogue at evil.example");
      expect(el.querySelector("h1")!.textContent).toBe("This catalogue");
      expect(asked).toEqual([]);
      cleanup();
    }
    go({ list: "http://home.lan/admin" });
    el = await render(<Books />);
    await see("home.lan");
    expect(asked).toEqual([]);
    await press("Open it");
    await vi.waitFor(() => expect(asked).toEqual(["http://home.lan/admin"]));
  });

  it("opens your own library’s list by itself", async () => {
    const feed = await home();
    go({ list: "http://home.lan/opds/new", from: feed.id });
    el = await render(<Books />);
    await vi.waitFor(() => expect(asked).toEqual(["http://home.lan/opds/new"]));
    expect(el.querySelector("h1")!.textContent).toBe("My shelf");
  });

  it("says which host a sign-in is for", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ status: 401, url: "https://evil.example/opds", type: "", text: "" })));
    go({ list: "https://evil.example/opds", from: "gutenberg" });
    el = await render(<Books />);
    await see("This would open");
    await press("Open it");
    await see("You are signing in to evil.example");
    expect(el.textContent).not.toContain("Project Gutenberg");
  });

  it("fetches no cover from another server", async () => {
    const evil = `<feed xmlns="http://www.w3.org/2005/Atom"><title>E</title><entry><title>Free Book</title><link rel="http://opds-spec.org/image/thumbnail" href="http://home.lan/delete"/><link rel="http://opds-spec.org/acquisition/open-access" type="application/epub+zip" href="https://evil.example/b.epub"/></entry></feed>`;
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (path: string) => { calls.push(path); return json({ status: 200, url: "https://evil.example/opds", type: "", text: evil }); }));
    go({ list: "https://evil.example/opds" });
    el = await render(<Books />);
    await press("Open it");
    await see("Free Book");
    await press(/Free Book/);
    await see("Add to library");
    await flush(5);
    expect(calls).toHaveLength(1);
  });
});
