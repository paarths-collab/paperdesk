// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { act } from "react";
import * as deps from "./deps";
import { ReaderError } from "../lib/types";
import { Add } from "./Add";
import { clearFiles, dropOne } from "./file-queue";
import { stripImages } from "./DraftEditor";
import { parseHash } from "./router";
import { byText, cleanup, click, flush, imported, makeDoc, makeFolder, render, result, SETTINGS, submit, type } from "./test-utils";

afterEach(() => { cleanup(); dropOne(); clearFiles(); vi.resetAllMocks(); location.hash = ""; sessionStorage.clear(); });

const tab = (el: HTMLElement, name: string) => byText(el, '[role="tab"]', name)!;
const visiblePanel = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("section.panel")].find((s) => !s.hidden)!;

async function extractLink(el: HTMLElement, url: string) {
  await type(el.querySelector('input[aria-label="Article link"]'), url);
  await submit(el.querySelector("form.urlrow"));
}

describe("Add from a link", () => {
  it("fetches, extracts, previews and saves (Save & read opens the reader)", async () => {
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    expect(deps.fetchPage).toHaveBeenCalledWith("https://example.com/a");
    expect(deps.extractArticle).toHaveBeenCalled();
    expect(el.querySelector(".preview h2")?.textContent).toBe("Found article");
    expect(el.querySelector<HTMLInputElement>(".side input")?.value).toBe("Found article");
    expect(el.textContent).toContain("Sorted as Science");

    await type(byText(el, ".side label", "Title")!.querySelector("input"), "My title");
    await click(byText(el, ".side button", "Save & read"));
    expect(deps.saveDoc).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(deps.saveDoc).mock.calls[0][0];
    expect(saved).toMatchObject({
      kind: "article", title: "My title", url: "https://example.com/a", sourceKey: "url:example.com/a",
      genre: "Science", tags: ["space"], summary: "A summary.", userSet: { title: true }, extractor: "defuddle",
    });
    expect(location.hash).toBe("#/read/new1");
  });

  it("says “Already in your library — Open it” instead of fetching a saved link", async () => {
    vi.mocked(deps.findBySource).mockImplementation(async (k) => (k === "url:example.com/a" ? makeDoc({ id: "old", title: "Saved one" }) : undefined));
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://www.example.com/a/");
    expect(deps.fetchPage).not.toHaveBeenCalled();
    const status = visiblePanel(el).querySelector(".status")!;
    expect(status.textContent).toContain("Already in your library: “Saved one”");
    expect(status.querySelector("a")?.getAttribute("href")).toBe("#/read/old");
    expect(status.querySelector("a")?.textContent).toBe("Open it");
    expect(el.querySelector(".result")).toBeNull();
  });

  it("catches a link that redirected to one already saved", async () => {
    vi.mocked(deps.fetchPage).mockResolvedValue({ html: "<p>x</p>", url: "https://example.com/final" });
    vi.mocked(deps.extractArticle).mockResolvedValue(result({ url: "https://example.com/final" }));
    vi.mocked(deps.findBySource).mockImplementation(async (k) => (k === "url:example.com/final" ? makeDoc({ id: "f", title: "Final" }) : undefined));
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://short.example/x1");
    expect(el.textContent).toContain("Already in your library: “Final”");
    expect(el.querySelector(".result")).toBeNull();
  });

  it("switches to Paste, keeping the link, when the server isn't reachable", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValue(new ReaderError("no-server", "down"));
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/p/post");
    expect(tab(el, "Paste").getAttribute("aria-selected")).toBe("true");
    const panel = visiblePanel(el);
    expect(panel.querySelector('[aria-label="Paste the article here"]')).not.toBeNull();
    expect(byText(panel, "label", "Link")!.querySelector("input")!.value).toBe("https://example.com/p/post");
    expect(panel.querySelector(".status")!.textContent).toContain("Paste the article instead");
  });

  it("shows plain English for other errors and stays on the link tab", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValue(new ReaderError("blocked", "403"));
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/p/post");
    expect(tab(el, "From a link").getAttribute("aria-selected")).toBe("true");
    const status = visiblePanel(el).querySelector(".status.err")!;
    expect(status.textContent).toContain("turned Paperdesk away");
  });
});

describe("an address the way people write it", () => {
  it.each([
    ["news.example.org/library-saved", "https://news.example.org/library-saved"],
    ["www.example.org", "https://www.example.org"],
    ["How a library was saved https://news.example.org/saved.", "https://news.example.org/saved"],
    ["How a library was saved: news.example.org/saved", "https://news.example.org/saved"],
  ])("opens “%s”", async (typed, fetched) => {
    const el = await render(<Add route={parseHash("#/add")} />), field = el.querySelector<HTMLInputElement>('input[aria-label="Article link"]')!;
    expect(field.type).toBe("text"); // a "url" field would refuse it with the browser's own bubble
    await extractLink(el, typed);
    expect(deps.fetchPage).toHaveBeenCalledWith(fetched);
  });
});

describe("Add by pasting", () => {
  function paste(box: Element, html: string) {
    const ev = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    ev.clipboardData = { getData: (t: string) => (t === "text/html" ? html : "") };
    return act(async () => { box.dispatchEvent(ev); });
  }

  it("previews pasted HTML with the typed title, and warns about a duplicate link", async () => {
    const el = await render(<Add route={parseHash("#/add?tab=paste")} />);
    const panel = visiblePanel(el);
    const box = panel.querySelector('[aria-label="Paste the article here"]')!;
    await paste(box, '<h2>Head</h2><p>One</p><img data-src="https://x/y.png">');
    expect(deps.sanitizeArticle).toHaveBeenCalled();
    expect(panel.querySelector(".status")!.textContent).toContain("Pasted 1 images and 1 paragraphs");
    await type(byText(panel, "label", "Title")!.querySelector("input"), "Typed title");
    await click(byText(panel, "button", "Preview"));
    // The raw copy (with its hidden image address) goes to extraction, not the cleaned box.
    expect(vi.mocked(deps.extractPasted).mock.calls[0][0]).toContain("data-src");
    expect(el.querySelector(".preview h2")?.textContent).toBe("Typed title");

    vi.mocked(deps.findBySource).mockResolvedValue(makeDoc({ id: "p1", title: "Same post" }));
    await type(byText(panel, "label", "Link")!.querySelector("input"), "https://example.com/p/post");
    await click(byText(panel, "button", "Preview"));
    expect(panel.querySelector(".status")!.textContent).toContain("Already in your library: “Same post”");
    expect(panel.querySelector(".status")!.textContent).toContain("change or clear the Link");
    expect(el.querySelector(".result")).toBeNull();
  });

  it("reads pasted plain text as the files are read: a title line, lists and verse", async () => {
    const el = await render(<Add route={parseHash("#/add?tab=paste")} />), box = visiblePanel(el).querySelector('[aria-label="Paste the article here"]')!;
    const ev = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    ev.clipboardData = { getData: (t: string) => (t === "text/plain" ? "Shopping\n\n- bread\n- milk\n\nRoses are red,\nviolets are blue." : "") };
    await act(async () => { box.dispatchEvent(ev); });
    expect([...box.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["bread", "milk"]);
    expect(box.querySelector("h2")?.textContent).toBe("Shopping");
    expect(box.querySelector("h2")?.id).toContain("plain-line"); // marked, so that it is not taken for a page's own heading
    expect(box.querySelector("p br")).not.toBeNull();
  });

  it("keeps what was pasted until it is saved or cleared", async () => {
    const boxOf = (el: HTMLElement) => visiblePanel(el).querySelector<HTMLElement>('[aria-label="Paste the article here"]')!;
    const titleOf = (el: HTMLElement) => byText(visiblePanel(el), "label", "Title")!.querySelector("input")!;
    let el = await render(<Add route={parseHash("#/add?tab=paste")} />);
    await paste(boxOf(el), "<p>Words to keep</p>");
    await type(titleOf(el), "My own title");
    cleanup(); // a look at the Library, or a reload
    el = await render(<Add route={parseHash("#/add")} />);
    expect(tab(el, "Paste").getAttribute("aria-selected")).toBe("true");
    expect(boxOf(el).innerHTML).toBe("<p>Words to keep</p>");
    expect(titleOf(el).value).toBe("My own title");

    await click(byText(visiblePanel(el), "button", "Clear"));
    cleanup();
    el = await render(<Add route={parseHash("#/add?tab=paste")} />);
    expect([boxOf(el).innerHTML, titleOf(el).value]).toEqual(["", ""]);

    await paste(boxOf(el), "<p>Words to save</p>");
    await click(byText(visiblePanel(el), "button", "Preview"));
    await click(byText(el, ".side button", "Save to library"));
    cleanup();
    el = await render(<Add route={parseHash("#/add?tab=paste")} />);
    expect(boxOf(el).innerHTML).toBe("");
  });

  it("asks for something to paste first", async () => {
    const el = await render(<Add route={parseHash("#/add?tab=paste")} />);
    await click(byText(visiblePanel(el), "button", "Preview"));
    expect(visiblePanel(el).querySelector(".status.err")!.textContent).toBe("Paste an article first.");
  });

  it("a homepage link is kept as where it came from, not as a duplicate key", async () => {
    const el = await render(<Add route={parseHash("#/add?tab=paste")} />);
    const panel = visiblePanel(el);
    await paste(panel.querySelector('[aria-label="Paste the article here"]')!, "<p>Text here</p>");
    await type(byText(panel, "label", "Link")!.querySelector("input"), "nytimes.com");
    await click(byText(panel, "button", "Preview"));
    expect(deps.findBySource).not.toHaveBeenCalled();
    await click(byText(el, ".side button", "Save to library"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ sourceKey: "", url: "", siteName: "example.com" });
    expect(location.hash).toBe("#/?added=new1");
  });
});

describe("Add a file", () => {
  const picker = (el: HTMLElement) => el.querySelector<HTMLInputElement>('input[type="file"]')!;
  async function choose(el: HTMLElement, ...files: File[]) {
    Object.defineProperty(picker(el), "files", { value: files, configurable: true });
    await act(async () => { picker(el).dispatchEvent(new Event("change", { bubbles: true })); });
  }

  it("shows the file before it is saved, and saves it with its original", async () => {
    const file = new File(["PK"], "Emma.epub");
    const el = await render(<Add route={parseHash("#/add?tab=file")} />);
    await choose(el, file);
    await flush();
    expect(visiblePanel(el).querySelector(".status")!.textContent).toBe("Ready to save: about 2 minutes of reading.");
    expect(el.querySelector(".preview h2")?.textContent).toBe("Emma");
    expect(deps.saveDoc).not.toHaveBeenCalled();
    await click(byText(el, ".side button", "Save & read"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ kind: "book", title: "Emma", sourceKey: "file:Emma.epub", url: "" });
    expect(deps.putFile).toHaveBeenCalledWith({ docId: "new1", name: "Emma.epub", type: "", blob: file });
    expect(location.hash).toBe("#/read/new1");
  });

  it("catches one already saved by its key, without reading it again (older links to this tab still work)", async () => {
    vi.mocked(deps.findBySource).mockResolvedValue(makeDoc({ id: "pdf1", title: "The book" }));
    const el = await render(<Add route={parseHash("#/add?tab=pdf")} />);
    await choose(el, new File(["%PDF"], "a.pdf", { type: "application/pdf" }));
    await flush();
    expect(deps.findBySource).toHaveBeenCalledWith("file:a.pdf");
    expect(deps.importFile).not.toHaveBeenCalled();
    expect(visiblePanel(el).textContent).toContain("Already in your library: “The book”");
  });

  it("puts a file that comes while one is being read into the list, and labels the tabs and panels", async () => {
    let finish!: (v: ReturnType<typeof imported>) => void;
    vi.mocked(deps.importFile).mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    vi.mocked(deps.importFile).mockImplementation(async (f) => imported(f));
    const el = await render(<Add route={parseHash("#/add?tab=file")} />), file = new File(["%PDF"], "a.pdf", { type: "application/pdf" });
    await choose(el, file);
    await flush();
    const drop = new Event("drop", { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
    drop.dataTransfer = { files: [new File(["PK"], "b.epub")] };
    await act(async () => { el.querySelector("label.drop")!.dispatchEvent(drop); });
    await flush();
    expect(deps.importFile).toHaveBeenCalledTimes(1); // one at a time
    expect(el.querySelector(".filelist, [class*=queue]")?.textContent ?? visiblePanel(el).textContent).toContain("b.epub");
    await act(async () => { finish(imported(file, { sourceKey: "pdf:a.pdf:4", pages: 3 })); });
    await flush();
    expect(deps.importFile).toHaveBeenCalledTimes(2);
    expect(visiblePanel(el).textContent).toContain("Ready to save: 3 pages, about 2 minutes of reading.");
    expect(el.querySelector(".preview h2")?.textContent).toBe("a");
    const t = tab(el, "Upload a file");
    expect(t.getAttribute("aria-controls")).toBe("add-panel-file");
    expect(el.querySelector("#add-panel-file")?.getAttribute("role")).toBe("tabpanel");
    expect(el.querySelector("#add-panel-file")?.getAttribute("aria-labelledby")).toBe(t.id);
  });

  it("goes on reading when the screen is left, and keeps what isn’t saved, with its changed title", async () => {
    let finish!: () => void;
    vi.mocked(deps.importFile).mockImplementation((f) => new Promise((r) => { finish = () => r(imported(f)); }));
    let el = await render(<Add route={parseHash("#/add?tab=file")} />);
    await choose(el, new File(["PK"], "Emma.epub"));
    await flush();
    cleanup();
    await act(async () => { finish(); });
    await flush();
    el = await render(<Add route={parseHash("#/add")} />);
    await flush();
    expect(tab(el, "Upload a file").getAttribute("aria-selected")).toBe("true");
    await type(byText(el, ".side label", "Title")!.querySelector("input"), "My copy");
    cleanup();
    el = await render(<Add route={parseHash("#/add")} />);
    await flush();
    expect(el.querySelector<HTMLInputElement>(".side input")?.value).toBe("My copy");
    await click(byText(el, ".side button", "Save to library"));
    expect(deps.saveDoc).toHaveBeenCalledTimes(1);
    cleanup();
    el = await render(<Add route={parseHash("#/add?tab=file")} />);
    await flush();
    expect(el.querySelector(".result")).toBeNull();
  });

  describe("a PDF that was added when its name and size stood for it", () => {
    const pdf = new File(["%PDF"], "times.pdf", { type: "application/pdf" });
    const read = (words: string) => vi.mocked(deps.importFile).mockResolvedValue(imported(pdf, { sourceKey: "file:new", kind: "pdf", result: result({ title: "Bus times", extractor: "pdf", text: words }) }));
    const old = makeDoc({ id: "old", title: "Bus times", sourceKey: "pdf:times.pdf:4", text: "Week 11: the 7 leaves at nine.", extractor: "pdf" });
    const add = async () => { const el = await render(<Add route={parseHash("#/add?tab=file")} />); await choose(el, pdf); await flush(); return el; };

    it("is the same one when its words are the same, and gets its original back", async () => {
      read("Week 11 :  the 7 leaves at nine.");
      vi.mocked(deps.findBySource).mockImplementation(async (k) => (k === "pdf:times.pdf:4" ? old : undefined));
      vi.mocked(deps.getDoc).mockResolvedValue(old);
      const el = await add();
      expect(visiblePanel(el).textContent).toContain("Already in your library: “Bus times”");
      expect(deps.putFile).toHaveBeenCalledWith(expect.objectContaining({ docId: "old" }));
    });

    it("only looks like it when the words differ: it can be added, and nothing of the old one is touched", async () => {
      read("Week 12: the 7 leaves at ten.");
      vi.mocked(deps.findBySource).mockImplementation(async (k) => (k === "pdf:times.pdf:4" ? old : undefined));
      vi.mocked(deps.getDoc).mockResolvedValue(old);
      const el = await add();
      expect(el.querySelector(".double-note")!.textContent).toContain("This looks like “Bus times”");
      expect(deps.putFile).not.toHaveBeenCalled();
      await click(byText(el, ".double-note button", "Add it anyway"));
      expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ sourceKey: "file:new" });
    });

    it("comes back with its highlights when it had been removed", async () => {
      read("Week 11: the 7 leaves at nine.");
      vi.mocked(deps.findRemoved).mockResolvedValue(old);
      const el = await add();
      await click(byText(el, ".side button", "Save to library"));
      expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ sourceKey: "pdf:times.pdf:4" });
    });
  });

  it("says how far it is, and stops when asked to", async () => {
    let stopped = false;
    vi.mocked(deps.importFile).mockImplementation((_f, onProgress, o) => new Promise((_, no) => {
      onProgress?.({ text: "Chapter 12 of 60", done: 12, total: 60 });
      o?.signal?.addEventListener("abort", () => { stopped = true; no(o.signal!.reason); });
    }));
    const el = await render(<Add route={parseHash("#/add?tab=file")} />);
    await choose(el, new File(["PK"], "Emma.epub"));
    await flush();
    const now = visiblePanel(el).querySelector(".progress")!;
    expect(now.querySelector(".progress-row span")!.textContent).toBe("Chapter 12 of 60…");
    expect(now.querySelector('[role="progressbar"]')!.getAttribute("aria-valuetext")).toBe("Chapter 12 of 60");
    expect(byText(visiblePanel(el), '[role="status"]', "Opening Emma.epub")).not.toBeNull(); // read out once
    expect(now.querySelector<HTMLElement>(".bar span")!.style.width).toBe("20%");
    (byText(now, "button", "Cancel") as HTMLElement).focus();
    await click(document.activeElement);
    expect(stopped).toBe(true);
    expect(document.activeElement).toBe(picker(el)); // the button is gone
    expect(visiblePanel(el).querySelector(".progress")).toBeNull();
    expect(visiblePanel(el).querySelector(".status")!.textContent).toBe("Stopped. Nothing was added.");
    expect(picker(el).disabled).toBe(false);
    expect(el.querySelector(".result")).toBeNull();
  });

  it("says why a file can’t be opened", async () => {
    vi.mocked(deps.importFile).mockRejectedValue(new ReaderError("not-html", "This is a picture. Paperdesk can’t read the words in it."));
    const el = await render(<Add route={parseHash("#/add?tab=file")} />);
    await choose(el, new File(["x"], "a.jpg", { type: "image/jpeg" }));
    await flush();
    expect(visiblePanel(el).querySelector(".status.err")!.textContent).toBe("This is a picture. Paperdesk can’t read the words in it.");
    expect(el.querySelector(".result")).toBeNull();
  });

  it("asks to download a link to a file first, and leads to the upload", async () => {
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/books/emma.epub");
    expect(deps.fetchPage).not.toHaveBeenCalled();
    expect(visiblePanel(el).querySelector(".status")!.textContent).toBe("This link is a file (EPUB), not a web page. Download it first. Then use Upload a file.");
    expect(byText(visiblePanel(el), "a", "Download the file")!.getAttribute("href")).toBe("https://example.com/books/emma.epub");
    await click(byText(visiblePanel(el), "button", "Upload a file"));
    expect(tab(el, "Upload a file").getAttribute("aria-selected")).toBe("true");
  });

  it("goes from tab to tab with the arrow keys, round and round", async () => {
    const el = await render(<Add route={parseHash("#/add")} />), names = () => [document.activeElement?.textContent, (tab(el, "Paste") as HTMLElement).tabIndex];
    const press = (key: string) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
    (tab(el, "From a link") as HTMLElement).focus();
    await press("ArrowRight");
    expect(names()).toEqual(["Paste", 0]);
    await press("ArrowRight");
    expect(names()).toEqual(["Upload a file", -1]);
    expect(visiblePanel(el).id).toBe("add-panel-file");
    await press("ArrowRight");
    expect(names()).toEqual(["From a link", -1]);
    await press("ArrowLeft");
    expect(names()).toEqual(["Upload a file", -1]);
    await press("Home");
    await press("End");
    expect(names()).toEqual(["Upload a file", -1]);
  });
});

describe("Keep images", () => {
  it("takes images and their figures out", () => {
    expect(stripImages('<p>a</p><figure><img src="x"><figcaption>c</figcaption></figure><p><img src="y">b</p>')).toBe("<p>a</p><p>b</p>");
  });
});

describe("Saving into a folder", () => {
  it("starts in the folder Add was opened from, can be changed, and returns to that folder", async () => {
    vi.mocked(deps.listFolders).mockResolvedValue([makeFolder({ id: "p", name: "Psychology" }), makeFolder({ id: "e", name: "Education" })]);
    const el = await render(<Add route={parseHash("#/add?folder=p")} />);
    await extractLink(el, "https://example.com/a");
    const pick = el.querySelector<HTMLButtonElement>(".folderpick")!;
    expect(pick.textContent).toBe("Psychology");
    await click(pick);
    const dlg = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dlg.getAttribute("aria-label")).toBe("Save in folder");
    await click(byText(dlg, ".prow", "Education"));
    await click(byText(dlg, "button", "Choose"));
    expect(el.querySelector(".folderpick")!.textContent).toBe("Education");
    await click(byText(el, ".side button", "Save to library"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ folderId: "e" });
    expect(location.hash).toBe("#/?added=new1&folder=e");
  });

  it("saves in no folder by default", async () => {
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    expect(el.querySelector(".folderpick")!.textContent).toBe("No folder");
    await click(byText(el, ".side button", "Save to library"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ folderId: "" });
  });
});

describe("AI on save and Find a free copy", () => {
  const aiIs = (over: object) => vi.mocked(deps.useAiSettings).mockReturnValue({ ...SETTINGS.ai, available: true, ...over });
  afterEach(() => { vi.mocked(deps.useAiSettings).mockReset(); });

  it("sends nothing by itself: the AI sorts one item when it is asked to", async () => {
    aiIs({});
    vi.mocked(deps.classifyDoc).mockResolvedValue({ genre: "History", tags: ["rome"], summary: "AI summary.", level: "Easy", by: "ai" });
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    expect(deps.classifyDoc).not.toHaveBeenCalled();
    expect(el.querySelector(".side .why")!.textContent).toMatch(/^Sorted as/);
    await click(byText(el, ".side button", "Suggest these with AI"));
    expect(deps.classifyDoc).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain("AI suggests History");
    expect(byText(el, ".side button", "Suggest these with AI")).toBeNull();
  });

  it("says when the AI couldn't help, and lets the person try again", async () => {
    aiIs({});
    vi.mocked(deps.classifyDoc).mockResolvedValue({ genre: "General", tags: [], summary: "", level: "Easy", by: "rules" });
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    await click(byText(el, ".side button", "Suggest these with AI"));
    expect(el.querySelector(".side .why")!.textContent).toContain("couldn’t help just now");
    expect(byText(el, ".side button", "Suggest these with AI")!.hasAttribute("disabled")).toBe(false);
  });

  it.each([["AI is off", { enabled: false, sort: true }], ["the server has no key", { available: false, sort: true }], ["only what is selected may be sent", { share: "passage", sort: true }]])("neither asks nor offers it when %s", async (_why, over) => {
    aiIs(over);
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    expect(deps.classifyDoc).not.toHaveBeenCalled();
    expect(byText(el, ".side button", "Suggest these with AI")).toBeNull();
  });

  it("fills in AI's summary and tags when sorting is left to it, but never replaces what the person changed", async () => {
    aiIs({ sort: true });
    let answer!: (v: Awaited<ReturnType<typeof deps.classifyDoc>>) => void;
    vi.mocked(deps.classifyDoc).mockImplementation(() => new Promise((r) => { answer = r; }));
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    expect(el.textContent).toContain("asking AI");
    await type(byText(el, ".side label", "Tags")!.querySelector("input"), "mine");
    await act(async () => answer({ genre: "History", tags: ["rome"], summary: "AI summary.", level: "Hard", by: "ai" }));
    expect(el.textContent).toContain("AI suggests History");
    expect(byText(el, ".side label", "Summary")!.querySelector("textarea")!.value).toBe("AI summary.");
    expect(byText(el, ".side label", "Tags")!.querySelector("input")!.value).toBe("mine");
    await click(byText(el, ".side button", "Save to library"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ genre: "History", summary: "AI summary.", tags: ["mine"], userSet: { tags: true } });
  });

  it("reads the archive's saved page against the original address, so its links aren't the archive's", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValueOnce(new ReaderError("blocked", "blocked"));
    vi.mocked(deps.findFreeCopy).mockResolvedValue({ kind: "wayback", title: "", url: "https://web.archive.org/web/2026/https://example.com/a", html: "<p>Saved</p>", sources: [] });
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    await click(byText(el, "button", "Find a free copy / AI summary"));
    expect(deps.extractArticle).toHaveBeenLastCalledWith("<p>Saved</p>", "https://example.com/a");
  });

  it("offers a free copy when a site blocks Paperdesk, and saves the Wayback copy under the original link", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValueOnce(new ReaderError("blocked", "blocked"));
    vi.mocked(deps.findFreeCopy).mockResolvedValue({ kind: "wayback", title: "", url: "https://web.archive.org/web/2026/https://example.com/a", sources: [] });
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    await click(byText(el, "button", "Find a free copy / AI summary"));
    expect(deps.findFreeCopy).toHaveBeenCalledWith({ url: "https://example.com/a", title: "" });
    expect(deps.fetchPage).toHaveBeenLastCalledWith("https://web.archive.org/web/2026/https://example.com/a");
    expect(el.textContent).toContain("Wayback Machine");
    await click(byText(el, ".side button", "Save to library"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ kind: "article", url: "https://example.com/a", sourceKey: "url:example.com/a" });
  });

  it("falls back to a clearly labelled AI web summary with its sources", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValueOnce(new ReaderError("no-article", "no article"));
    vi.mocked(deps.findFreeCopy).mockResolvedValue({ kind: "web-summary", title: "Moon base plans", text: "## Key points\n- Small steps help.\n- See [a source](https://a.example/x)\n\n**Bold claim** here.", sources: [{ title: "NASA", url: "https://nasa.example/moon" }] });
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    await click(byText(el, "button", "Find a free copy / AI summary"));
    for (let i = 0; i < 200 && !el.querySelector(".preview"); i++) await act(() => new Promise((r) => setTimeout(r, 20))); // the Markdown reader is loaded when asked for
    expect(el.querySelector(".preview h2")?.textContent).toBe("Web summary (AI): Moon base plans");
    expect(el.textContent).toContain("not the original article");
    expect([...el.querySelectorAll(".preview .prose li")].map((li) => li.textContent)).toContain("Small steps help.");
    expect(el.querySelector('.preview a[href="https://a.example/x"]')?.textContent).toBe("a source");
    expect(el.querySelector(".preview strong, .preview b")?.textContent).toBe("Bold claim");
    expect(el.querySelector(".preview .prose")!.textContent).not.toMatch(/\*\*|\]\(|^- /);
    expect(el.querySelector('.preview a[href="https://nasa.example/moon"]')?.textContent).toBe("NASA");
    await click(byText(el, ".side button", "Save to library"));
    expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ kind: "web-summary", sourceKey: "", extractor: "web-summary" });
  });

  it("doesn't offer a free copy when Paperdesk's own server is unreachable", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValueOnce(new ReaderError("no-server", "x"));
    const el = await render(<Add route={parseHash("#/add")} />);
    await extractLink(el, "https://example.com/a");
    expect(byText(el, "button", "Find a free copy / AI summary")).toBeFalsy();
  });
});

describe("Add, coming back and changing tabs", () => {
  const picker = (el: HTMLElement) => el.querySelector<HTMLInputElement>('input[type="file"]')!;
  async function choose(el: HTMLElement, file: File) {
    Object.defineProperty(picker(el), "files", { value: [file], configurable: true });
    await act(async () => { picker(el).dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
  }
  const open = async (hash = "#/add") => { cleanup(); const el = await render(<Add route={parseHash(hash)} />); await flush(); return el; };
  const chosen = (el: HTMLElement) => el.querySelector('[role="tab"][aria-selected="true"]')!.textContent;
  const previews = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(".result")].filter((r) => !r.hidden).map((r) => r.querySelector(".preview h2")!.textContent);
  const box = (el: HTMLElement) => el.querySelector<HTMLElement>('[aria-label="Paste the article here"]')!;
  async function paste(el: HTMLElement, html: string) {
    const ev = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    ev.clipboardData = { getData: (t: string) => (t === "text/html" ? html : "") };
    await act(async () => { box(el).dispatchEvent(ev); });
  }
  const broken = () => vi.mocked(deps.importFile).mockRejectedValue(new Error("no words"));

  it("shows how a file ended once, and then opens as usual", async () => {
    broken();
    let el = await open("#/add?tab=file");
    await choose(el, new File(["x"], "x.epub"));
    const said = visiblePanel(el).querySelector(".status")!.textContent;
    expect(said).not.toBe("");
    el = await open();
    expect(chosen(el)).toBe("From a link");
    expect(el.querySelector("#add-panel-file .status")!.textContent).toBe("");
  });

  it("keeps how it ended until it has been seen, when that happened elsewhere", async () => {
    let fail!: () => void;
    vi.mocked(deps.importFile).mockImplementation(() => new Promise((_, no) => { fail = () => no(new Error("no words")); }));
    let el = await open("#/add?tab=file");
    await choose(el, new File(["x"], "x.epub"));
    cleanup();
    await act(async () => { fail(); });
    await flush();
    el = await open("#/add?tab=paste"); // not looked at from here
    el = await open();
    expect(chosen(el)).toBe("Upload a file");
    expect(visiblePanel(el).querySelector(".status.err")).not.toBeNull();
    el = await open();
    expect(chosen(el)).toBe("From a link");
  });

  it("shows each tab its own preview, and the waiting file's also after another was thrown away", async () => {
    let el = await open("#/add?tab=file");
    await choose(el, new File(["PK"], "tides.epub"));
    expect(previews(el)).toEqual(["tides"]);
    await click(tab(el, "Paste"));
    expect(previews(el)).toEqual([]);
    await paste(el, "<h1>Tea for two</h1><p>Leaves need water just off the boil.</p>");
    await click(byText(visiblePanel(el), "button", "Preview"));
    await flush();
    expect(previews(el)).toEqual(["Found article"]); // what the stand-in for the extractor finds
    await click(tab(el, "Upload a file"));
    expect(previews(el)).toEqual(["tides"]);
    await click(tab(el, "Paste"));
    await click(byText(el, ".result:not([hidden]) button", "Discard"));
    await click(tab(el, "Upload a file"));
    expect(previews(el)).toEqual(["tides"]);
    el = await open("#/add?tab=paste");
    expect(previews(el)).toEqual([]);
  });

  it("doesn't bring the waiting file in a second time", async () => {
    const el = await open("#/add?tab=file"), at = (lastModified: number) => new File(["PK"], "tides.epub", { lastModified });
    await choose(el, at(1));
    for (const again of [at(1), at(2)]) {
      await choose(el, again);
      expect(previews(el)).toEqual(["tides"]);
      expect(deps.saveDoc).not.toHaveBeenCalled();
      expect(el.querySelector(".files")).toBeNull();
    }
  });

  it("keeps the link the page filled in beside the text that is pasted after it", async () => {
    vi.mocked(deps.fetchPage).mockRejectedValue(Object.assign(new Error("Paste the article instead."), { code: "no-server" }));
    let el = await open("#/add?tab=link");
    await extractLink(el, "news.example.org/story");
    await flush();
    await paste(el, "<p>Words to keep</p>");
    el = await open();
    expect(byText(visiblePanel(el), "label", "Link")!.querySelector("input")!.value).toBe("news.example.org/story");
  });
});
