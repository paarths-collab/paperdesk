// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import { markPieces, matchDoc, minutesLeft, relatedDocs, removeQuestion, statusOf, articleLink, type Filters } from "./library-logic";
import { Toaster } from "./toast";
import { Library, Snippet } from "./Library";
import { NameDialog } from "./Folders";
import { PlayAll } from "./PlayAll";
import { menuKeyDown } from "./focusTrap";
import { parseHash } from "./router";
import { act } from "react";
import { byText, cleanup, click, flush, makeDoc, makeFolder, render, type } from "./test-utils";

const F: Filters = { type: "all", status: "any", genre: "all", q: "", sort: "recent" };

describe("search marks", () => {
  it("splits text into marked pieces", () => {
    expect(markPieces("Cats and dogs and cats", ["cats"])).toEqual([
      { text: "Cats", mark: true }, { text: " and dogs and ", mark: false }, { text: "cats", mark: true },
    ]);
    expect(markPieces("abc", [])).toEqual([{ text: "abc", mark: false }]);
    expect(markPieces("a.b*c", ["."])).toEqual([{ text: "a", mark: false }, { text: ".", mark: true }, { text: "b*c", mark: false }]);
  });

  it("never puts a mark inside &amp; (searching “amp” in “Fish & chips”)", async () => {
    // siteName "" so "amp" (in "example.com") only matches the text.
    const doc = makeDoc({ text: "Fish & chips, then an amp check. Tom's <b> tag & more.", title: "Food", siteName: "" });
    const m = matchDoc(doc, { ...F, q: "amp" })!;
    const el = await render(<Snippet pieces={m.snippet} />);
    const html = el.querySelector(".snippet")!.innerHTML;
    expect(html).toContain("Fish &amp; chips");
    expect(html).toContain("&lt;b&gt;");
    expect(el.querySelectorAll("mark")).toHaveLength(1);
    expect(el.querySelector("mark")!.textContent).toBe("amp");
    expect(el.querySelector("b")).toBeNull(); // text never becomes markup
    cleanup();
  });

  it("matches every word across fields and text, and filters", () => {
    const d = makeDoc({ title: "Rockets", text: "A long story about the moon and fuel.", genre: "Science", tags: ["space"] });
    expect(matchDoc(d, { ...F, q: "rockets moon" })).not.toBeNull();
    expect(matchDoc(d, { ...F, q: "rockets mars" })).toBeNull();
    expect(matchDoc(d, { ...F, genre: "History" })).toBeNull();
    expect(matchDoc(d, { ...F, type: "pdf" })).toBeNull();
    expect(matchDoc(d, { ...F, status: "finished" })).toBeNull();
    const m = matchDoc(d, { ...F, q: "moon" })!;
    expect(m.snippet.filter((p) => p.mark).map((p) => p.text)).toEqual(["moon"]);
  });

  it("starts the passage a few words before the find, so a phone's two lines show it", () => {
    const filler = "Plain words that come long before anything worth finding. ".repeat(4);
    const before = (m: ReturnType<typeof matchDoc>) => m!.snippet.slice(0, m!.snippet.findIndex((p) => p.mark)).map((p) => p.text).join("").length;
    expect(before(matchDoc(makeDoc({ text: `${filler}Then comes quicksand.` }), { ...F, q: "quicksand" }))).toBeLessThan(40);
    expect(before(matchDoc(makeDoc({ text: "Nothing of it here.", summary: `${filler}About quicksand.` }), { ...F, q: "quicksand" }))).toBeLessThan(40);
  });

  it("shows a find in the summary also when another search word is only in the title", () => {
    const summary = `${"Plain words that come long before anything worth finding. ".repeat(4)}About quicksand.`;
    const m = matchDoc(makeDoc({ title: "Gardens", text: "Nothing of it here.", summary }), { ...F, q: "gardens quicksand" })!;
    expect(m.snippet.slice(0, m.snippet.findIndex((p) => p.mark)).map((p) => p.text).join("").length).toBeLessThan(40);
  });

  it("shows the passage found inside a long book, whose text isn't in the list", () => {
    const book = makeDoc({ title: "A long book", text: "Only its beginning is here.", apart: true });
    expect(matchDoc(book, { ...F, q: "lighthouse" })).toBeNull();
    const m = matchDoc(book, { ...F, q: "lighthouse" }, "…they reached the lighthouse at dusk…")!;
    expect(m.snippet.filter((p) => p.mark).map((p) => p.text)).toEqual(["lighthouse"]);
    expect(matchDoc(book, { ...F, q: "lighthouse", status: "finished" }, "the lighthouse")).toBeNull();
  });

  it("works out status and remove questions like the prototype", () => {
    expect(statusOf({ done: false, progress: 0 })).toBe("unread");
    expect(statusOf({ done: false, progress: 0.4 })).toBe("reading");
    expect(statusOf({ done: false, progress: 0.98 })).toBe("finished");
    expect(statusOf({ done: true, progress: 0 })).toBe("finished");
    // A hundredth and a half of a long book is 1,500 words: that is begun.
    expect(statusOf({ done: false, progress: 0.015, words: 100_000 })).toBe("reading");
    expect(statusOf({ done: false, progress: 0.015, words: 5000 })).toBe("unread");
    // Whatever the item is, the question says where it goes, what goes with it, and that it can come back.
    for (const d of [makeDoc(), makeDoc({ sourceKey: "pdf:x:1" }), makeDoc({ sourceKey: "" })]) {
      expect(removeQuestion(d)).toContain("It goes to Trash with its highlights, flashcards and actions. You can bring it back in Recovery.");
    }
    expect(articleLink("nytimes.com")).toBe(false);
    expect(articleLink("https://x.com/p/a")).toBe(true);
  });
});

describe("related items and time left", () => {
  it("puts the same folder first, then the same genre, then shared tags, and leaves out the item and strangers", () => {
    const d = makeDoc({ id: "me", folderId: "p", genre: "Science", tags: ["Moon"] });
    const docs = [
      d,
      makeDoc({ id: "tag", tags: ["moon"] }),
      makeDoc({ id: "genre", genre: "Science" }),
      makeDoc({ id: "folder", folderId: "p" }),
      makeDoc({ id: "stranger", genre: "History" }),
    ];
    expect(relatedDocs(d, docs).map((x) => x.id)).toEqual(["folder", "genre", "tag"]);
    expect(relatedDocs(d, docs, 1)).toHaveLength(1);
  });

  it("doesn't call two items related because neither is sorted or filed", () => {
    expect(relatedDocs(makeDoc({ id: "a" }), [makeDoc({ id: "b" })])).toEqual([]);
  });

  it("counts the minutes left, never below one", () => {
    const full = minutesLeft({ words: 23000, progress: 0 });
    expect(minutesLeft({ words: 23000, progress: 0.5 })).toBe(Math.round(full / 2));
    expect(minutesLeft({ words: 100, progress: 1 })).toBe(1);
  });
});

describe("Library screen", () => {
  afterEach(() => { cleanup(); vi.resetAllMocks(); });

  const docs = [
    makeDoc({ id: "a", title: "Moon notes", genre: "Science", text: "The moon is far.", progress: 0.5, addedAt: 3, leadImage: "https://img.example/x.jpg" }),
    makeDoc({ id: "b", title: "Old empires", genre: "History", text: "Rome & Carthage.", kind: "book", words: 90000, addedAt: 2 }),
    makeDoc({ id: "c", title: "Done thing", genre: "Science", text: "Finished.", done: true, addedAt: 1 }),
  ];

  async function show() {
    vi.mocked(deps.listDocs).mockResolvedValue(docs);
    vi.mocked(deps.allHighlights).mockResolvedValue([
      { id: "h1", docId: "a", color: "yellow", note: "mine", start: 0, end: 3, text: "The", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false },
      { id: "h2", docId: "a", color: "yellow", note: "", start: 4, end: 8, text: "moon", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false },
      { id: "h3", docId: "a", color: "yellow", note: "", start: 4, end: 8, text: "x", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: true },
    ]);
    return render(<Library route={parseHash("#/inbox")} />);
  }

  it("says under a summary that the AI wrote it, until the person changes it", async () => {
    const text = "A short piece on making tea.";
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "ai", summary: text, aiSummary: text }), makeDoc({ id: "own", summary: "Mine now.", aiSummary: text })]);
    vi.mocked(deps.allHighlights).mockResolvedValue([]);
    const el = await render(<Library route={parseHash("#/inbox")} />);
    expect(el.querySelector('[data-id="ai"] .summary-by')?.textContent).toBe("Summary written by AI");
    expect(el.querySelector('[data-id="own"] .summary-by')).toBeNull();
  });

  it("lists items with progress, highlight counts, cover image and genre chips", async () => {
    const el = await show();
    const titles = [...el.querySelectorAll(".item h3")].map((h) => h.textContent);
    expect(titles).toEqual(["Moon notes", "Old empires", "Done thing"]);
    const a = el.querySelector('[data-id="a"]')!;
    expect(a.textContent).toContain("50% read");
    expect(a.textContent).toContain("2 highlights, 1 note");
    expect(a.querySelector("img")?.getAttribute("src")).toBe("https://img.example/x.jpg");
    expect(a.querySelector("a.open")?.getAttribute("href")).toBe("#/read/a");
    expect(el.querySelector('[data-id="c"]')!.textContent).toContain("Finished");
    await click(byText(el, ".filters button", "Filters"));
    expect([...el.querySelectorAll(".genres .chip")].map((c) => c.textContent)).toEqual(["All genres 3", "Science 2", "History 1"]);
    expect(el.querySelector(".count")!.textContent).toContain("3 items");
  });

  it("draws a long list in steps, keeps what is drawn when an item changes, and starts again with other words", async () => {
    const many = Array.from({ length: 150 }, (_, i) => makeDoc({ id: `m${i}`, title: `Item ${i}`, text: i % 2 ? "odd" : "even", addedAt: 1000 - i }));
    vi.mocked(deps.listDocs).mockResolvedValue(many);
    vi.mocked(deps.allHighlights).mockResolvedValue([]);
    const el = await render(<Library route={parseHash("#/library")} />), n = () => el.querySelectorAll(".item").length, more = () => byText(el, "button", /^Show more/);
    expect(el.querySelector(".count")!.textContent).toContain("150 items");
    expect(n()).toBe(60);
    expect(more()!.textContent).toBe("Show more (90)");
    await click(more());
    expect(n()).toBe(120);
    await new Promise((r) => setTimeout(r, 150)); // the search box settles without a search: nothing starts again
    await flush();
    expect(n()).toBe(120);
    // Coming back from an item: as many rows as before, or the place in the list would be gone.
    window.dispatchEvent(new Event("scroll"));
    cleanup();
    const again = await render(<Library route={parseHash("#/library")} />);
    expect(again.querySelectorAll(".item").length).toBe(120);
    await type(again.querySelector('input[type="search"]'), "odd");
    await new Promise((r) => setTimeout(r, 150));
    await flush();
    expect(again.querySelectorAll(".item").length).toBe(60);
    expect(byText(again, "button", /^Show more/)!.textContent).toBe("Show more (15)");
  });

  it("says to a screen reader what a search or a filter leaves, and names each row's menu after its item", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "a", title: "Rockets" }), makeDoc({ id: "b", title: "Gardens" })]);
    vi.mocked(deps.allHighlights).mockResolvedValue([]);
    const el = await render(<Library route={parseHash("#/library")} />), said = () => el.querySelector('p.sr[role="status"]')!.textContent;
    // The list filters a moment after the typing, and is told a moment after that.
    const settle = async () => { for (const ms of [200, 800]) await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
    expect([...el.querySelectorAll(".more > button")].map((b) => b.getAttribute("aria-label")).sort()).toEqual(["More actions for “Gardens”", "More actions for “Rockets”"]);
    await settle();
    expect(said()).toBe("");
    const box = el.querySelector('input[type="search"]');
    await type(box, "rockets");
    await settle();
    expect(said()).toBe("1 item");
    await type(box, "zzzz");
    await settle();
    expect(said()).toBe("Nothing matches");
    expect(el.querySelector(".list .empty")!.textContent).toBe("Nothing matchesTry other words.");
    await type(box, "");
    await settle();
    expect(said()).toBe("2 items");
    await click(byText(el, ".inbox-tabs button", "Finished"));
    await settle();
    expect(said()).toBe("Nothing matches");
    expect(el.querySelector(".list .empty")!.textContent).toContain("clear the filters");
  }, 20_000);

  it("goes on at the first new row after “Show more”, doubles each time, and draws everything for paper", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue(Array.from({ length: 400 }, (_, i) => makeDoc({ id: `m${i}`, title: `Item ${i}`, addedAt: 1000 - i })));
    vi.mocked(deps.allHighlights).mockResolvedValue([]);
    let near = () => {};
    vi.stubGlobal("IntersectionObserver", class { constructor(fn: (es: { isIntersecting: boolean }[]) => void) { near = () => fn([{ isIntersecting: true }]); } observe() {} disconnect() {} });
    const el = await render(<Library route={parseHash("#/library?folder=unfiled")} />), n = () => el.querySelectorAll(".item").length;
    const more = () => byText(el, "button", /^Show more/) as HTMLElement;
    // With the focus on it, the list doesn't grow by itself and carry the button away.
    more().focus();
    await act(async () => near());
    expect(n()).toBe(60);
    await click(more());
    expect(n()).toBe(120);
    expect(document.activeElement).toBe(el.querySelectorAll(".item")[60].querySelector("a.open"));
    await click(more());
    expect(n()).toBe(240);
    await act(async () => { window.dispatchEvent(new Event("beforeprint")); });
    expect(n()).toBe(400);
    expect(more()).toBeFalsy();
    vi.unstubAllGlobals();
  });

  it("draws an item that was just added, however far down it stands", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue(Array.from({ length: 150 }, (_, i) => makeDoc({ id: `m${i}`, title: `Item ${i}`, addedAt: 1000 - i })));
    vi.mocked(deps.allHighlights).mockResolvedValue([]);
    const el = await render(<Library route={parseHash("#/library?folder=nowhere&added=m140")} />);
    await flush();
    expect(el.querySelector('[data-id="m140"]')!.classList.contains("fresh")).toBe(true);
    // Back from an item: as many rows as were drawn to show the new one, or the place isn't there to go back to.
    window.dispatchEvent(new Event("scroll"));
    cleanup();
    const again = await render(<Library route={parseHash("#/library")} />);
    expect(again.querySelectorAll(".item").length).toBe(141);
  });

  it("searches the full text and filters by status and genre", async () => {
    const el = await show();
    await type(el.querySelector('input[type="search"]'), "carthage");
    await new Promise((r) => setTimeout(r, 150));
    await flush();
    expect([...el.querySelectorAll(".item h3")].map((h) => h.textContent)).toEqual(["Old empires"]);
    expect(el.querySelector(".snippet mark")?.textContent).toBe("Carthage");
    expect(el.querySelector(".snippet")!.innerHTML).toContain("Rome &amp; ");

    await type(el.querySelector('input[type="search"]'), "");
    await new Promise((r) => setTimeout(r, 150));
    await flush();
    await click(byText(el, ".filters button", "Filters"));
    await click(byText(el, ".seg button", "Finished"));
    expect([...el.querySelectorAll(".item h3")].map((h) => h.textContent)).toEqual(["Done thing"]);
    await click(byText(el, ".seg button", "Any"));
    await click(byText(el, ".genres .chip", "History"));
    expect([...el.querySelectorAll(".item h3")].map((h) => h.textContent)).toEqual(["Old empires"]);
  });

  it("filters the list, and leads to Explore for passages, highlights and notes with the same words", async () => {
    const el = await show();
    expect(el.querySelector(".everywhere")).toBeNull();
    await type(el.querySelector('input[type="search"]'), "moon");
    await flush(200);
    expect(el.querySelector(".everywhere a")!.getAttribute("href")).toBe("#/explore?q=moon");
    await type(el.querySelector('input[type="search"]'), "zebra crossing");
    await flush(200);
    expect(el.textContent).toContain("Nothing matches");
    expect(el.querySelector(".everywhere a")!.getAttribute("href")).toBe("#/explore?q=zebra+crossing");
  });

  it("changes a genre from the ⋯ menu and marks it as the person's choice", async () => {
    const el = await show();
    await click(el.querySelector('[data-id="a"] [aria-label^="More actions for"]'));
    const select = el.querySelector<HTMLSelectElement>('[data-id="a"] .menu select')!;
    select.value = "History";
    const { act } = await import("react");
    await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(deps.updateDoc).toHaveBeenCalledWith("a", { genre: "History", userSet: { genre: true } });
  });

  it("re-sorts with the AI manager but keeps fields the person set", async () => {
    vi.mocked(deps.classify).mockReturnValue({ genre: "Health", tags: ["new"], summary: "S", level: "Easy" });
    const mine = makeDoc({ id: "m", genre: "Fiction", tags: ["kept"], userSet: { genre: true, tags: true }, summary: "Has one" });
    const auto = makeDoc({ id: "x", genre: "General", tags: [], userSet: {} });
    vi.mocked(deps.listDocs).mockResolvedValue([mine, auto]);
    const el = await render(<Library route={parseHash("#/inbox")} />);
    await click(byText(el, ".filters button", "Filters"));
    await click(byText(el, "button", "Re-sort library"));
    expect(deps.updateDoc).toHaveBeenCalledTimes(1);
    expect(deps.updateDoc).toHaveBeenCalledWith("x", { genre: "Health", tags: ["new"], summary: "S" });
  });

  it("removes an item after confirming", async () => {
    window.confirm = vi.fn(() => true);
    const el = await show();
    await click(el.querySelector('[data-id="a"] [aria-label^="More actions for"]'));
    await click(byText(el, ".menu button", "Remove from library"));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("It goes to Trash with its highlights, flashcards and actions"));
    expect(deps.removeDoc).toHaveBeenCalledWith("a");
  });

  it("offers Undo after removing", async () => {
    window.confirm = vi.fn(() => true);
    const said = await render(<Toaster />), el = await show();
    await click(el.querySelector('[data-id="a"] [aria-label^="More actions for"]'));
    await click(byText(el, ".menu button", "Remove from library"));
    await click(byText(said, ".toast button", "Undo"));
    expect(deps.restoreFromTrash).toHaveBeenCalledWith("docs", "a");
  });

  it("previews starter essays without adding them until Save and read", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([]);
    const el = await render(<Library route={parseHash("#/inbox")} />);
    // jsdom does not implement the native modal dialog API.
    const dialog = el.querySelector("dialog")!;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    expect(el.querySelectorAll(".story-row button")).toHaveLength(4);
    expect(el.querySelector(".activity, table, .filters")).toBeNull();
    expect(el.querySelector('.library-actions a[href="#/notes?new=1"]')).toBeTruthy();
    await click(byText(el, ".story-row button", "A Small Garden"));
    expect(el.querySelector("#story-title")?.textContent).toBe("A Small Garden");
    expect(deps.saveDoc).not.toHaveBeenCalled();
    await click(byText(el, ".story-preview button", "Save and read"));
    expect(deps.saveDoc).toHaveBeenCalledWith(expect.objectContaining({ title: "A Small Garden", sourceKey: "edition:garden" }));
    expect(location.hash).toBe("#/read/new1");
  });

  it("resumes unfinished reading and keeps search results focused", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([
      makeDoc({ id: "a", title: "A longer walk", progress: 0.4, openedAt: Date.now() + 10 }),
      makeDoc({ id: "b", title: "Monday morning" }),
    ]);
    const el = await render(<Library route={parseHash("#/inbox")} />);
    expect(el.querySelector(".pick-up")?.textContent).toContain("A longer walk");
    expect(el.querySelector(".activity, .story-row")).toBeNull();
    expect(el.querySelector(".pick-up a")?.getAttribute("href")).toBe("#/read/a");
    await type(el.querySelector('input[type="search"]'), "Monday");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)); });
    expect(el.querySelector(".pick-up")).toBeNull();
    expect(el.querySelector(".item h3")?.textContent).toBe("Monday morning");
  });

  it("says when the library is empty or storage is blocked", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([]);
    let el = await render(<Library route={parseHash("#/inbox")} />);
    expect(el.querySelector(".welcome")).toBeTruthy();
    cleanup();
    vi.mocked(deps.listDocs).mockRejectedValue(new Error("blocked"));
    el = await render(<Library route={parseHash("#/inbox")} />);
    expect(el.textContent).toContain("Couldn’t open your library");
  });
});

describe("Library folders", () => {
  afterEach(() => { cleanup(); vi.resetAllMocks(); location.hash = ""; });

  const folders = [
    makeFolder({ id: "p", name: "Psychology" }),
    makeFolder({ id: "a", name: "Attachment", parentId: "p" }),
    makeFolder({ id: "e", name: "Education" }),
  ];
  const docs = [
    makeDoc({ id: "d1", title: "Mind basics", folderId: "p", addedAt: 4 }),
    makeDoc({ id: "d2", title: "Bonds", folderId: "a", addedAt: 3, text: "secure base" }),
    makeDoc({ id: "d3", title: "Loose one", folderId: "", addedAt: 2 }),
  ];
  async function show(hash = "#/inbox") {
    vi.mocked(deps.listDocs).mockResolvedValue(docs);
    vi.mocked(deps.listFolders).mockResolvedValue(folders);
    return render(<Library route={parseHash(hash)} />);
  }
  const titles = (el: HTMLElement) => [...el.querySelectorAll(".item h3")].map((h) => h.textContent);
  const tiles = (el: HTMLElement) => [...el.querySelectorAll(".ftile b")].map((b) => b.textContent);

  it("shows every item with where it's filed, and the top folders as tiles", async () => {
    const el = await show();
    expect(titles(el)).toEqual(["Mind basics", "Bonds", "Loose one"]);
    expect(el.querySelector('[data-id="d2"] .infolder')?.textContent).toBe("Psychology / Attachment");
    expect(el.querySelector('[data-id="d3"] .infolder')).toBeNull();
    expect(tiles(el)).toEqual(["Education", "Psychology", "Not in a folder"]);
  });

  it("opens a folder: its own items, the folders inside, a path back, and Add saves into it", async () => {
    const el = await show("#/?folder=p");
    expect(el.querySelector("h1")!.textContent).toBe("Psychology");
    expect(titles(el)).toEqual(["Mind basics"]);
    expect(tiles(el)).toEqual(["Attachment"]);
    expect(el.querySelector(".crumbs a")?.getAttribute("href")).toBe("#/inbox");
    expect(el.querySelector<HTMLAnchorElement>(".hero a.btn.primary")!.getAttribute("href")).toBe("#/add?folder=p");
    await click(byText(el, ".chip", "Include items in folders inside"));
    expect(titles(el)).toEqual(["Mind basics", "Bonds"]);
  });

  it("searches inside a folder's folders too", async () => {
    const el = await show("#/?folder=p");
    await type(el.querySelector('input[type="search"]'), "secure");
    await new Promise((r) => setTimeout(r, 150));
    await flush();
    expect(titles(el)).toEqual(["Bonds"]);
    expect(el.querySelector('[data-id="d2"] .infolder')?.textContent).toBe("Psychology / Attachment");
  });

  it("lists items in no folder", async () => {
    const el = await show("#/?folder=unfiled");
    expect(el.querySelector("h1")!.textContent).toBe("Not in a folder");
    expect(titles(el)).toEqual(["Loose one"]);
  });

  it("goes back to the whole library when the folder is gone", async () => {
    await show("#/?folder=gone");
    expect(location.hash).toBe("#/inbox");
  });

  it("moves an item with “Move to folder…”", async () => {
    const el = await show();
    await click(el.querySelector('[data-id="d3"] [aria-label^="More actions for"]'));
    await click(byText(el, ".menu button", "Move to folder…"));
    const dlg = el.querySelector('[role="dialog"]')!;
    expect(dlg.getAttribute("aria-label")).toBe("Move to folder");
    expect([...dlg.querySelectorAll(".prow span")].map((s) => s.textContent)).toEqual(["No folder", "Education", "Psychology", "Attachment"]);
    await click(byText(dlg as HTMLElement, ".prow", "Attachment"));
    await click(byText(dlg as HTMLElement, "button", "Move here"));
    expect(deps.moveDocs).toHaveBeenCalledWith(["d3"], "a");
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it("selects several items and moves them together", async () => {
    const el = await show();
    await click(byText(el, ".filters button", "Select"));
    const boxes = el.querySelectorAll<HTMLInputElement>(".item .pick");
    expect(boxes).toHaveLength(3);
    await click(boxes[0]);
    await click(boxes[2]);
    expect(el.querySelector(".bulk b")!.textContent).toBe("2 selected");
    await click(byText(el, ".bulk button", "Move to folder"));
    const dlg = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dlg.getAttribute("aria-label")).toBe("Move 2 items to folder");
    await click(byText(dlg, ".prow", "Education"));
    await click(byText(dlg, "button", "Move here"));
    expect(deps.moveDocs).toHaveBeenCalledWith(["d1", "d3"], "e");
    expect(el.querySelector(".bulk")).toBeNull();
  });

  it("makes a folder from the picker, inside the one chosen", async () => {
    const el = await show();
    await click(el.querySelector('[data-id="d3"] [aria-label^="More actions for"]'));
    await click(byText(el, ".menu button", "Move to folder…"));
    const dlg = el.querySelector<HTMLElement>('[role="dialog"]')!;
    await click(byText(dlg, ".prow", "Psychology"));
    await click(byText(dlg, "button", "New folder inside “Psychology”"));
    await type(dlg.querySelector('input[aria-label="New folder name"]'), "Social");
    await click(byText(dlg, "button", "Create"));
    expect(deps.createFolder).toHaveBeenCalledWith("Social", "p");
    expect(dlg.querySelector('.prow[aria-pressed="true"] span')?.textContent).toBe("Social");
  });

  it("makes, renames and deletes folders", async () => {
    window.confirm = vi.fn(() => true);
    const el = await show("#/?folder=p");
    await click(byText(el, ".hero button", "New folder"));
    let dlg = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dlg.getAttribute("aria-label")).toBe("New folder inside “Psychology”");
    await type(dlg.querySelector("input"), "  Social   psych ");
    await submitForm(dlg);
    expect(deps.createFolder).toHaveBeenCalledWith("Social psych", "p");

    await click(el.querySelector(".hero .fmore button"));
    await click(byText(el, ".hero .menu button", "Rename"));
    dlg = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dlg.querySelector("input")!.value).toBe("Psychology");
    await type(dlg.querySelector("input"), "Psych");
    await submitForm(dlg);
    expect(deps.renameFolder).toHaveBeenCalledWith("p", "Psych");

    await click(el.querySelector(".hero .fmore button"));
    await click(byText(el, ".hero .menu button", "Delete folder"));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("The 2 items and 1 folder inside move to the top level. Nothing is removed"));
    expect(deps.removeFolder).toHaveBeenCalledWith("p");
    expect(location.hash).toBe("#/inbox");
  });

  it("won't move a folder into itself", async () => {
    const el = await show("#/?folder=p");
    await click(el.querySelector(".hero .fmore button"));
    await click(byText(el, ".hero .menu button", "Move to…"));
    const dlg = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(byText(dlg, ".prow", "Psychology")!.hasAttribute("disabled")).toBe(true);
    expect(byText(dlg, ".prow", "Attachment")!.hasAttribute("disabled")).toBe(true);
    await click(byText(dlg, ".prow", "Education"));
    await click(byText(dlg, "button", "Move here"));
    expect(deps.moveFolder).toHaveBeenCalledWith("p", "e");
  });
});

async function submitForm(form: HTMLElement) {
  const { act } = await import("react");
  await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
}

describe("the / shortcut", () => {
  afterEach(() => cleanup());
  const press = (target: Element, init: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true, ...init }));
  it("focuses the search, but not with a modifier key or while a control has focus", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "a", title: "One" })]);
    const el = await render(<Library route={parseHash("#/inbox")} />);
    const search = el.querySelector<HTMLInputElement>('input[aria-label="Search the library"]')!;
    press(el.ownerDocument.body, { ctrlKey: true });
    expect(document.activeElement).not.toBe(search);
    const button = el.querySelector("button")!;
    button.focus(); press(button);
    expect(document.activeElement).toBe(button);
    press(el.ownerDocument.body);
    expect(document.activeElement).toBe(search);
  });
});

describe("dialogs and menus", () => {
  afterEach(() => cleanup());
  it("a double Enter in the folder name dialog creates one folder", async () => {
    let finish!: () => void;
    const onSubmit = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    const el = await render(<NameDialog title="New folder" confirm="Create" onSubmit={onSubmit} onClose={() => {}} />);
    await type(el.querySelector("input"), "Psychology");
    const form = el.querySelector("form")!;
    await act(async () => { form.requestSubmit(); form.requestSubmit(); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
  });

  it("Tab stays inside the dialog and arrow keys move through menu items", async () => {
    const el = await render(<NameDialog title="New folder" confirm="Create" onSubmit={async () => {}} onClose={() => {}} />);
    const buttons = [...el.querySelectorAll<HTMLElement>("button")];
    buttons[buttons.length - 1].focus();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(el.querySelector("input"));
    cleanup();
    const box = document.createElement("div");
    box.innerHTML = '<button role="menuitem">a</button><button role="menuitem">b</button>';
    document.body.append(box);
    const [a, b] = [...box.querySelectorAll<HTMLElement>("button")];
    a.focus();
    menuKeyDown({ key: "ArrowDown", currentTarget: box, preventDefault() {} });
    expect(document.activeElement).toBe(b);
    menuKeyDown({ key: "ArrowDown", currentTarget: box, preventDefault() {} });
    expect(document.activeElement).toBe(a);
    box.remove();
  });
});

describe("play all", () => {
  it("leaves out what has no text to read", async () => {
    const docs = [makeDoc({ id: "a", title: "Rockets" }), makeDoc({ id: "b", title: "Only a picture", words: 0, text: "", html: "", previewOnly: true }), makeDoc({ id: "c", title: "Gardens" })];
    await render(<PlayAll docs={docs} />);
    await click(byText(document.body, "button", "Play all"));
    expect([...document.querySelectorAll(".playall li span")].map((e) => e.textContent)).toEqual(["Rockets", "Gardens"]);
    cleanup();
  });
});
