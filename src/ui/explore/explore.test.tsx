// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("../test-utils")).makeDeps());
vi.mock("../../lib/find", async (load) => { const real = await load<typeof import("../../lib/find")>(); return { ...real, find: vi.fn(real.find) }; });
import * as deps from "../deps";
import { setCurrentUser } from "../../lib/db";
import { find, type Found } from "../../lib/find";
import { forget } from "../../lib/find/engine";
import { createFolder, newNote, putHighlight, saveDoc, saveNote, updateDoc, type NewDoc } from "../../lib/repo";
import { addCard, addTask } from "../../lib/study";
import { byText, cleanup, click, flush, render, type } from "../test-utils";
import { useRoute } from "../router";
import Explore from "./Explore";
import { recentSearches } from "./recent";
import { forgetResults } from "./useResults";

/** An item made of parts: a part that starts with "#" is a heading. */
const doc = (title: string, parts: string[], more: Partial<NewDoc> = {}): NewDoc => ({
  kind: "article", title, author: "", siteName: "", url: "", sourceKey: "t:" + title, text: parts.map((p) => p.replace(/^# /, "")).join("\n\n"),
  html: parts.map((p) => (p.startsWith("# ") ? `<h2>${p.slice(2)}</h2>` : `<p>${p}</p>`)).join(""),
  words: 900, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...more,
});
const mark = (id: string, docId: string, color: string, text: string, note = "") =>
  putHighlight({ id, docId, color, text, note, start: 0, end: text.length, prefix: "", suffix: "", created: Date.now(), updatedAt: Date.now(), deleted: false });

let ids: Record<"attention" | "lamps" | "hindi", string>;
beforeEach(async () => {
  setCurrentUser(`explore-${crypto.randomUUID()}`);
  forget(); forgetResults(); localStorage.clear(); history.replaceState(null, "", "#/explore");
  const attention = await saveDoc(doc("On attention", ["Reading is work.", "# The spotlight", "Attention works like a spotlight. It leaves the rest in the dark."], { author: "Ann Writer", genre: "Psychology", tags: ["mind"] }));
  const lamps = await saveDoc(doc("The lamp room", Array.from({ length: 30 }, (_, i) => `Day ${i}. The keeper lit the lamp again.${" Nothing else happened in the tower.".repeat(9)}`), { kind: "book", genre: "Fiction" }));
  const hindi = await saveDoc(doc("पढ़ने की आदत", ["पढ़ना एक आदत है।"], { genre: "Culture" }));
  ids = { attention: attention.id, lamps: lamps.id, hindi: hindi.id };
  await mark("h1", ids.attention, "yellow", "Attention works like a spotlight.");
  await mark("h2", ids.attention, "coral", "It leaves the rest in the dark.", "Is attention always like this?");
  await saveNote({ ...newNote(), id: "n1", title: "Evening plan", text: "Evening plan\nAttention first, then tea." });
  await addCard({ front: "What is attention like?", back: "A spotlight", docId: ids.attention, highlightId: "h1" });
  await addTask({ text: "Pay attention to the lamp", docId: "" });
});
afterEach(() => { cleanup(); vi.mocked(find).mockClear(); setCurrentUser(null); });

function Screen() {
  const route = useRoute();
  return route.name === "explore" ? <Explore route={route} /> : <p className="elsewhere">{location.hash}</p>;
}
const until = <T,>(look: () => T): Promise<T> => vi.waitFor(async () => { await flush(1); return look(); }, { timeout: 5000 });
/** Waits for the element with these words. */
const seen = (el: HTMLElement, selector: string, words: string) => until(() => { const it = byText(el, selector, words); expect(it, `${selector} with “${words}”`).not.toBeNull(); return it!; });
const go = async (hash: string) => { await act(async () => { location.hash = hash; }); await flush(); };
const field = (el: HTMLElement) => el.querySelector<HTMLInputElement>(".xp-field input")!;
const found = (el: HTMLElement) => until(() => { expect(el.querySelector(".xp-state p")!.textContent).toMatch(/result/); });
const search = async (el: HTMLElement, q: string) => {
  await type(field(el), q);
  await until(() => expect(decodeURIComponent(location.hash.replace(/\+/g, " "))).toContain(`q=${q}`));
  await found(el);
};
const open = async (hash: string) => { history.replaceState(null, "", hash); const el = await render(<Screen />); await found(el); return el; };
const titles = (el: HTMLElement) => [...el.querySelectorAll(".xp-results h2")].map((h) => h.textContent);
const chips = (el: HTMLElement, label: string) => [...el.querySelectorAll(`nav[aria-label="${label}"] a`)].map((a) => a.textContent + (a.getAttribute("aria-current") ? "*" : ""));
const marks = (el: Element | null) => [...el!.querySelectorAll("mark")].map((m) => m.textContent);
const press = async (key: string, on: Element = document.activeElement!) => { await act(async () => { on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }); };

describe("searching everything", () => {
  it("groups what it finds, with a link to the very place", async () => {
    const el = await render(<Screen />);
    expect(document.activeElement).toBe(field(el));
    await search(el, "attention");
    expect(titles(el)).toEqual(["Items", "Inside your items", "Your highlights", "Your notes", "Flashcards and actions"]);
    expect(chips(el, "Kind of result")).toEqual(["All*", "Items1", "Inside items1", "Highlights2", "Notes1", "Flashcards and actions2"]);
    const passage = el.querySelector(".xp-passage")!;
    expect(passage.getAttribute("href")).toMatch(new RegExp(`^#/read/${ids.attention}\\?at=\\d+&x=Attention\\+works`));
    expect(passage.querySelector("small")!.textContent).toBe("The spotlight");
    expect(marks(passage)).toEqual(["Attention"]);
    const mine = el.querySelector(`a[href="#/read/${ids.attention}?h=h2"]`)!;
    expect(mine.textContent).toContain("Confusing");
    expect(marks(mine)).toEqual(["attention"]);
    expect(byText(el, ".xp-row", "Evening plan")!.getAttribute("href")).toBe("#/notes/n1");
    expect(byText(el, ".xp-row", "What is attention like?")!.getAttribute("href")).toBe(`#/read/${ids.attention}?h=h1`);
    expect(byText(el, ".xp-row", "Pay attention to the lamp")!.getAttribute("href")).toBe("#/");
    expect(el.querySelector('[role="status"]')!.textContent).toBe("7 results for “attention”.");
  });
  it("finds words in any order, a phrase in quotation marks, and Hindi", async () => {
    const el = await open("#/explore?q=spotlight+attention&kind=inside");
    expect(marks(el.querySelector(".xp-passage"))).toEqual(["Attention", "spotlight"]);
    await search(el, '"attention works like"');
    expect(marks(el.querySelector(".xp-passage"))).toEqual(["Attention works like"]);
    await search(el, "पढ");
    expect(marks(el.querySelector(".xp-of + ul"))).toEqual(["पढ़ना"]);
  });
  it("shows the best three of an item, then all of them, more at a time", async () => {
    const el = await open("#/explore?q=keeper");
    expect(el.querySelectorAll(".xp-passage")).toHaveLength(3);
    await click(byText(el, ".xp-more", "27 more in this book"));
    await until(() => expect(el.querySelectorAll(".xp-passage")).toHaveLength(20));
    expect(location.hash).toBe(`#/explore?q=keeper&kind=inside&item=${ids.lamps}`);
    expect(el.querySelector(".xp-part")!.textContent).toBe("Only in “The lamp room”");
    const first = [...el.querySelectorAll(".xp-passage")].map((a) => a.getAttribute("href"));
    const button = byText(el, ".xp-more", "Show 10 more") as HTMLElement;
    button.focus();
    await click(button);
    await until(() => expect(el.querySelectorAll(".xp-passage")).toHaveLength(30));
    const all = [...el.querySelectorAll(".xp-passage")];
    expect(all.slice(0, 20).map((a) => a.getAttribute("href"))).toEqual(first);
    expect(document.activeElement).toBe(all[20]); // reading goes on at the first new one
    expect(byText(el, ".xp-more", "more")).toBeFalsy();
  });
  it("leaves the focus alone when you went back to the field before more is shown", async () => {
    const el = await open(`#/explore?q=keeper&kind=inside&item=${ids.lamps}`);
    await act(async () => { (byText(el, ".xp-more", "Show 10 more") as HTMLElement).click(); field(el).focus(); });
    await until(() => expect(el.querySelectorAll(".xp-passage")).toHaveLength(30));
    expect(document.activeElement).toBe(field(el));
  });
  it("looks at one kind, one meaning, one folder", async () => {
    const f = await createFolder("Mind");
    await updateDoc(ids.attention, { folderId: f.id });
    vi.mocked(deps.listFolders).mockResolvedValue([f]);
    const el = await open("#/explore?q=the");
    await click(byText(el, "nav a", "Highlights"));
    await until(() => expect(titles(el)).toEqual(["Your highlights"]));
    expect(chips(el, "Kind of result")).toContain("Highlights1*");
    expect(chips(el, "Meaning of the highlight")).toEqual([]); // one meaning is no choice
    await go("#/explore?kind=highlights&genre=Psychology");
    await until(() => expect(chips(el, "Meaning of the highlight")).toEqual(["All highlights*", "Important1", "Confusing1"]));
    await click(byText(el, "nav a", "Confusing"));
    await until(() => expect([...el.querySelectorAll(".is-hl .xp-text")].map((x) => x.textContent)).toEqual(["It leaves the rest in the dark."]));
    await go("#/explore?q=lamp");
    await until(() => expect(titles(el)).toContain("Inside your items"));
    const where = el.querySelector<HTMLSelectElement>(".xp-folder")!;
    expect([...where.options].map((o) => o.text)).toEqual(["In all folders", "Mind", "Not in a folder"]);
    await act(async () => { where.value = f.id; where.dispatchEvent(new Event("change", { bubbles: true })); });
    await until(() => expect(el.textContent).toContain("Nothing found for “lamp”"));
    expect(location.hash).toBe(`#/explore?q=lamp&folder=${f.id}`);
    expect((await seen(el, ".xp-nothing a", "lamp")).getAttribute("href")).toBe("#/explore?q=lamp"); // in the whole library
  });
  it("takes an older link, and shows the address it has now", async () => {
    const el = await open("#/?search=1&q=attention");
    expect(field(el).value).toBe("attention");
    expect(location.hash).toBe("#/explore?q=attention");
  });
});

describe("while it is looking", () => {
  const NONE: Found = { folders: [], items: { hits: [], total: 0 }, inside: { hits: [], total: 0 }, highlights: { hits: [], total: 0 }, notes: { hits: [], total: 0 }, cards: { hits: [], total: 0 }, colors: {}, within: "", looked: 0, of: 0, done: true };
  const note = (id: string) => ({ id, title: [{ text: id, mark: false }], text: [], label: [], about: "", updatedAt: 1 });
  const some = (names: string[], more: Partial<Found> = {}): Found => ({ ...NONE, notes: { hits: names.map(note), total: names.length }, ...more });
  let asked: { q: string; tell: (f: Found) => void; signal: AbortSignal; keep: string[] | undefined }[];
  beforeEach(() => {
    asked = [];
    vi.mocked(find).mockImplementation(({ q, keep }, tell, signal) => { asked.push({ q, tell, signal, keep: keep?.notes }); return new Promise(() => {}); });
  });
  afterEach(() => { vi.mocked(find).mockReset(); });
  const tell = async (i: number, f: Found) => { await act(async () => asked[i].tell(f)); };
  const rows = (el: HTMLElement) => [...el.querySelectorAll(".xp-results .xp-row b")].map((b) => b.textContent);

  it("waits for typing to settle, stops the older search, and keeps what is on the screen until there is something new", async () => {
    const el = await render(<Screen />), before = history.length;
    for (const q of ["a", "at", "att"]) await type(field(el), q);
    await until(() => expect(asked.map((x) => x.q)).toEqual(["att"]));
    await tell(0, some(["one", "two"], { looked: 12, of: 40, done: false }));
    expect(rows(el)).toEqual(["one", "two"]);
    expect(el.querySelector(".xp-state p")!.textContent).toBe("Looking inside your books… 12 of 40");
    expect(el.querySelector('[role="status"]')!.textContent).toBe(""); // read out once, at the end
    await type(field(el), "attention");
    await until(() => expect(asked.map((x) => [x.q, x.signal.aborted])).toEqual([["att", true], ["attention", false]]));
    expect(rows(el)).toEqual(["one", "two"]);
    await tell(1, some(["three"]));
    expect(rows(el)).toEqual(["three"]);
    expect(history.length).toBe(before); // typing doesn't fill the history
  });
  it("says what to do when it stopped", async () => {
    vi.mocked(find).mockRejectedValueOnce(new Error("closed"));
    history.replaceState(null, "", "#/explore?q=tea");
    const el = await render(<Screen />);
    await click(byText(el, '[role="alert"] button', "Try again"));
    expect(asked).toHaveLength(1);
    await tell(0, some(["one"]));
    expect(rows(el)).toEqual(["one"]);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
  it("shows a search that was seen before at once, and asks again with what is on the screen", async () => {
    history.replaceState(null, "", "#/explore?q=tea");
    const el = await render(<Screen />);
    await tell(0, some(["one", "two"]));
    cleanup();
    const again = await render(<Screen />);
    expect(rows(again)).toEqual(["one", "two"]);
    expect(asked[1].keep).toEqual(["one", "two"]);
    await tell(1, some(["zero"], { looked: 1, of: 3, done: false }));
    expect(rows(again)).toEqual(["one", "two"]); // nothing moves before everything has been looked through
    await tell(1, some(["two", "three"]));
    expect(rows(again)).toEqual(["two", "three"]);
    expect(el.isConnected).toBe(false);
  });
});

describe("keys, and coming back", () => {
  it("moves through the results with the arrows, and back to the field", async () => {
    const el = await open("#/explore?q=attention"), hits = [...el.querySelectorAll("[data-hit]")];
    await press("ArrowUp");
    expect(document.activeElement).toBe(field(el));
    await press("ArrowDown"); expect(document.activeElement).toBe(hits[0]);
    await press("ArrowDown"); expect(document.activeElement).toBe(hits[1]);
    await press("End"); expect(document.activeElement).toBe(hits.at(-1));
    await press("Home"); expect(document.activeElement).toBe(hits[0]);
    await press("ArrowUp"); expect(document.activeElement).toBe(field(el));
    await press("ArrowDown"); await press("Escape"); expect(document.activeElement).toBe(field(el));
    hits[2].closest<HTMLElement>("a")!.focus();
    await press("/"); expect(document.activeElement).toBe(field(el));
  });
  it("searches at once when Enter is pressed", async () => {
    const el = await render(<Screen />);
    await type(field(el), "lamp");
    await press("Enter");
    expect(location.hash).toBe("#/explore?q=lamp");
    expect(recentSearches()).toEqual(["lamp"]);
  });
  it("is back where it was, on the link that was opened", async () => {
    const el = await open("#/explore?q=attention");
    const link = el.querySelector<HTMLAnchorElement>(".xp-passage")!, href = link.getAttribute("href")!;
    link.focus();
    await click(link);
    await until(() => expect(el.querySelector(".elsewhere")!.textContent).toBe(href));
    expect(recentSearches()).toEqual(["attention"]);
    await act(async () => { history.back(); });
    await until(() => expect(document.activeElement?.getAttribute("href")).toBe(href));
    expect(field(el).value).toBe("attention");
  });
  it("follows the address back to the search before", async () => {
    const el = await open("#/explore?q=lamp");
    await click(byText(el, "nav a", "Items"));
    await until(() => expect(titles(el)).toEqual(["Items"]));
    await act(async () => { history.back(); });
    await until(() => expect(titles(el).length).toBeGreaterThan(1));
    expect(location.hash).toBe("#/explore?q=lamp");
  });
});

describe("before anything is typed", () => {
  it("offers what is under way and the genres, tags and authors, with counts", async () => {
    const el = await render(<Screen />);
    await until(() => expect([...el.querySelectorAll(".xp-group h2")].map((h) => h.textContent)).toEqual(["Genres", "Tags", "Authors"]));
    expect([...el.querySelectorAll('[aria-labelledby="xp-by-Genres"] a')].map((a) => a.textContent)).toEqual(["Culture1", "Fiction1", "Psychology1"]);
    await click(byText(el, ".xp-group a", "Psychology"));
    await found(el);
    expect(location.hash).toBe("#/explore?genre=Psychology");
    expect(titles(el)).toEqual(["Items", "Your highlights", "Flashcards and actions"]);
    await click(el.querySelector(".xp-part")); // look everywhere again: nothing is asked for, so there is the first page
    await until(() => expect(el.querySelector(".xp-group h2")!.textContent).toBe("Genres"));
  });
  it("keeps the last searches on this device, and forgets them when asked", async () => {
    localStorage.setItem("reader:explore-recent", JSON.stringify(["lamp room", "tea"]));
    const el = await render(<Screen />);
    expect([...el.querySelectorAll(".xp-recent a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["lamp room", "#/explore?q=lamp+room"], ["tea", "#/explore?q=tea"]]);
    await click(el.querySelector('[aria-label="Forget “tea”"]'));
    expect([...el.querySelectorAll(".xp-recent a")].map((a) => a.textContent)).toEqual(["lamp room"]);
    expect(document.activeElement).toBe(field(el));
    await click(byText(el, "button", "Clear all"));
    expect(el.querySelector(".xp-recent")).toBeNull();
    expect(recentSearches()).toEqual([]);
  });
  it("starts anew when the field is emptied", async () => {
    const el = await open("#/explore?q=attention&kind=notes");
    await click(el.querySelector('[aria-label="Clear the search"]'));
    await until(() => expect(location.hash).toBe("#/explore"));
    expect(document.activeElement).toBe(field(el));
    expect(field(el).value).toBe("");
  });
  it("has a way to add something when the library is empty", async () => {
    setCurrentUser(`empty-${crypto.randomUUID()}`); forget();
    const el = await render(<Screen />);
    expect((await seen(el, ".empty a", "Add something to read")).getAttribute("href")).toBe("#/add");
  });
});

describe("when nothing is found", () => {
  it("says so, and suggests a search that does find something", async () => {
    const el = await render(<Screen />);
    await type(field(el), "atention");
    const hint = await seen(el, ".xp-nothing a", "Attention");
    expect(el.querySelector(".xp-nothing h2")!.textContent).toBe("Nothing found for “atention”");
    expect(hint.parentElement!.textContent).toContain("Did you mean");
    await click(hint);
    await found(el);
    expect(field(el).value).toBe("Attention");
  });
  it("doesn’t blame the spelling when nothing is saved yet", async () => {
    setCurrentUser(`empty-${crypto.randomUUID()}`); forget();
    history.replaceState(null, "", "#/explore?q=lamp");
    const el = await render(<Screen />);
    expect((await seen(el, ".xp-nothing a", "Add something")).getAttribute("href")).toBe("#/add");
    expect(el.querySelector(".xp-nothing")!.textContent).toBe("Nothing found for “lamp”You haven’t saved anything to read yet. Add something");
  });
  it("asks for one more letter when there is only one", async () => {
    history.replaceState(null, "", "#/explore?q=z");
    const el = await render(<Screen />);
    await seen(el, ".xp-nothing h2", "Nothing starts with “z”");
    expect(el.querySelector(".xp-nothing p")!.textContent).toBe("Type one more letter to look inside your items too.");
  });
  it("tells a kind that has nothing from a search that has nothing", async () => {
    const el = await open("#/explore?q=keeper&kind=notes");
    expect(el.textContent).toContain("Nothing of this kind");
    await click(byText(el, ".xp-nothing a", "Show everything found"));
    await until(() => expect(titles(el)).toEqual(["Inside your items"]));
  });
});
