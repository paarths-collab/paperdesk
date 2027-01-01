// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { act } from "react";
import { ReaderError, type Doc } from "../lib/types";
import * as deps from "./deps";
import { Add } from "./Add";
import { FileDrop } from "./FileDrop";
import { clearFiles, dropOne, filesIn, queueNow, setQueueKeep, stopFiles } from "./file-queue";
import { parseHash } from "./router";
import { byText, cleanup, click, flush, imported, makeDoc, makeFolder, render } from "./test-utils";
import { Toaster } from "./toast";

// The list outlives the screen: each test starts without one.
afterEach(async () => { cleanup(); stopFiles(); dropOne(); await flush(); clearFiles(); await setQueueKeep(true); vi.resetAllMocks(); location.hash = ""; });

const book = (name: string) => new File(["PK"], name);
const open = (hash = "#/add?tab=file") => render(<Add route={parseHash(hash)} />);
async function choose(el: HTMLElement, ...files: File[]) {
  const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
}
/** Files that take until `finish` is called, one after the other. */
function slowly() {
  let done: () => void;
  vi.mocked(deps.importFile).mockImplementation((f, onProgress, o) => new Promise((yes, no) => {
    onProgress?.({ text: "Chapter 1 of 4", done: 1, total: 4 });
    o?.signal?.addEventListener("abort", () => no(o.signal!.reason));
    done = () => yes(imported(f));
  }));
  return async () => { done(); await flush(); };
}
const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(".file")];
const says = (el: HTMLElement) => rows(el).map((r) => `${r.querySelector("b")!.textContent}: ${r.querySelector(".file-state")!.textContent}`);
const heading = (el: HTMLElement) => el.querySelector(".files-top p")!.textContent;
const looksLike = (doc: Doc) => vi.mocked(deps.findDoubles).mockImplementation((async (d: { title: string }) => (d.title === "Emma again" ? [{ doc, why: "title" }] : [])) as never);

describe("Several files", () => {
  it("saves them straight away in the folder, and says what came of each", async () => {
    vi.mocked(deps.listFolders).mockResolvedValue([makeFolder({ id: "n", name: "Novels" })]);
    vi.mocked(deps.findBySource).mockImplementation(async (key) => (key === "file:Known.epub" ? makeDoc({ id: "k", title: "A known book" }) : undefined));
    vi.mocked(deps.importFile).mockImplementation(async (f) => { if (f.name === "Bad.epub") throw new ReaderError("no-article", "This file is damaged, so it can’t be opened."); return imported(f); });
    looksLike(makeDoc({ id: "e", title: "Emma", progress: 0.4 }));
    const el = await open("#/add?tab=file&folder=n");
    await choose(el, book("Dracula.epub"), book("Known.epub"), book("Bad.epub"), book("Emma again.epub"));
    await flush(20);
    expect(says(el)).toEqual([
      "Dracula: Added", "A known book: Already in your library", "Bad.epub: Couldn’t open: This file is damaged, so it can’t be opened.", "Emma again.epub: This looks like “Emma”, which you already have (40% read).",
    ]);
    expect(heading(el)).toBe("Done: 1 added, 1 already in your library, 1 to look at, 1 couldn’t be opened.");
    expect(vi.mocked(deps.saveDoc).mock.calls.map(([d]) => [d.title, d.folderId])).toEqual([["Dracula", "n"]]);
    expect(rows(el).map((r) => r.querySelector("a")?.getAttribute("href"))).toEqual(["#/read/new1", "#/read/k", undefined, "#/read/e"]);
    expect(el.querySelector(".result")).toBeNull();
    // Not a whole shelf of books in memory.
    expect(queueNow().rows[0].doc).toEqual({ id: "new1", title: "Dracula" });

    (byText(rows(el)[3], "button", "Add it anyway") as HTMLElement).focus();
    await click(document.activeElement);
    expect(says(el)[3]).toBe("Emma again: Added");
    expect(document.activeElement).toBe(rows(el)[3]); // the button is gone, and "Open" is next
    expect(vi.mocked(deps.saveDoc).mock.calls[1][0]).toMatchObject({ title: "Emma again", folderId: "n" });
  });

  it("shows how far it is, takes more meanwhile, and leaves out the rest when stopped", async () => {
    const finish = slowly(), el = await open();
    await choose(el, book("One.epub"), book("Two.epub"));
    await flush();
    expect(heading(el)).toBe("0 of 2 files");
    expect(says(el)).toEqual(["One.epub: Chapter 1 of 4…", "Two.epub: Waiting"]);
    expect(rows(el)[0].querySelector<HTMLElement>(".bar span")!.style.width).toBe("25%");
    await choose(el, book("Three.epub"));
    await finish();
    expect(says(el)).toEqual(["One: Added", "Two.epub: Chapter 1 of 4…", "Three.epub: Waiting"]);
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true); // two would be lost
    await click(byText(el, ".files button", "Stop"));
    expect(says(el)).toEqual(["One: Added", "Two.epub: Not added", "Three.epub: Not added"]);
    expect(heading(el)).toBe("Stopped: 1 added, 2 not added.");
    const now = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(now);
    expect(now.defaultPrevented).toBe(false);
    await click(byText(rows(el)[1], "button", "Add"));
    await finish();
    expect(says(el)[1]).toBe("Two: Added");
  });

  it("goes on when you leave the screen, says when it is done, and is still there when you come back", async () => {
    const finish = slowly(), el = await open();
    await choose(el, book("One.epub"), book("Two.epub"));
    await flush();
    cleanup();
    const home = await render(<Toaster />);
    await finish();
    await finish();
    expect(home.textContent).toContain("2 files added.");
    expect(heading(await open("#/add"))).toBe("Done: 2 added.");
  });

  it("moves them to another folder, and keeps or lets go of the original files", async () => {
    vi.mocked(deps.listFolders).mockResolvedValue([makeFolder({ id: "n", name: "Novels" })]);
    let n = 0;
    vi.mocked(deps.saveDoc).mockImplementation(async (d) => makeDoc({ ...d, id: `b${++n}` }));
    vi.mocked(deps.importFile).mockImplementation(async (f) => imported(f, { left: 3 }));
    const el = await open(), one = book("One.epub"), two = book("Two.epub");
    await choose(el, one, two);
    await flush(20);
    expect(vi.mocked(deps.putFile).mock.calls.map(([f]) => [f.docId, f.name])).toEqual([["b1", "One.epub"], ["b2", "Two.epub"]]);
    await click(el.querySelector('.files [aria-label="Keep the original files on this device"]'));
    expect(vi.mocked(deps.removeFile).mock.calls.map(([id]) => id)).toEqual(["b1", "b2"]);
    expect(el.querySelector(".files")!.textContent).toContain("Some pictures are only in the original files.");
    await click(el.querySelector(".files .folderpick"));
    await click(byText(el.querySelector('[role="dialog"]')!, ".prow", "Novels"));
    await click(byText(el.querySelector('[role="dialog"]')!, "button", "Choose"));
    expect(deps.moveDocs).toHaveBeenCalledWith(["b1", "b2"], "n");
    (byText(el, "button", "Clear the list") as HTMLElement).focus();
    await click(document.activeElement);
    expect(el.querySelector(".files")).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('input[type="file"]'));
  });

  it("says when there is no room for an original", async () => {
    vi.mocked(deps.putFile).mockRejectedValue(new Error("full"));
    const el = await open();
    await choose(el, book("One.epub"), book("Two.epub"));
    await flush(20);
    expect(says(el)[0]).toBe("One: Added. There was no room to keep the original file too.");
  });

  it("keeps the rows that wait for an answer when more files are chosen", async () => {
    vi.mocked(deps.importFile).mockImplementation(async (f) => { if (f.name === "Bad.epub") throw new ReaderError("no-article", "This file is damaged, so it can’t be opened."); return imported(f); });
    looksLike(makeDoc({ id: "e", title: "Emma" }));
    const el = await open();
    await choose(el, book("Dracula.epub"), book("Bad.epub"), book("Emma again.epub"));
    await flush(20);
    await choose(el, book("One.epub"), book("Two.epub"));
    await flush(20);
    expect(says(el).map((r) => r.split(":")[0])).toEqual(["Bad.epub", "Emma again.epub", "One", "Two"]);
  });

  it("leaves a file that is ready where it is when another is dropped on it", async () => {
    vi.mocked(deps.importFile).mockImplementation(async (f) => imported(f));
    const el = await open();
    await choose(el, book("Emma.epub"));
    await flush();
    await choose(el, book("Dracula.epub"));
    await flush();
    expect(el.querySelector(".preview h2")?.textContent).toBe("Emma");
    expect(says(el)).toEqual(["Dracula: Added"]);
  });
});

/** A drag from the desktop, as far as the app looks at it. */
const drag = (type: string, files: File[], types = ["Files"]) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: { files, items: [], types } });
const send = (e: Event, to: EventTarget = document.body) => act(async () => { to.dispatchEvent(e); });

describe("Dropping files anywhere", () => {
  it("shows where they go, and brings them to the Add screen", async () => {
    location.hash = "#/";
    const el = await render(<FileDrop />);
    await send(drag("dragover", []));
    expect(el.textContent).toBe("Drop to add to your library");
    await send(drag("drop", [book("Emma.epub")]));
    await flush();
    expect(el.textContent).toBe("");
    expect(location.hash).toBe("#/add?tab=file");
    const add = await open(location.hash);
    await flush(20);
    expect(add.querySelector(".preview h2")?.textContent).toBe("Emma");
  });

  it("stays on the Add screen when you are there, and doesn’t take files twice", async () => {
    location.hash = "#/add?tab=paste";
    const el = await render(<><Add route={parseHash("#/add?tab=paste")} /><FileDrop /></>);
    await send(drag("drop", [book("Emma.epub")]));
    await flush(20);
    expect(location.hash).toBe("#/add?tab=paste");
    expect(byText(el, '[role="tab"]', "Upload a file")!.getAttribute("aria-selected")).toBe("true");
    expect(deps.importFile).toHaveBeenCalledTimes(1);
    await send(drag("drop", [book("Dracula.epub")]), el.querySelector("label.drop")!);
    await flush(20);
    expect(deps.importFile).toHaveBeenCalledTimes(2);
  });

  it("leaves text, links and the page’s own pictures alone", async () => {
    const el = await render(<FileDrop />), text = drag("dragover", [], ["text/plain"]);
    await send(text);
    expect(text.defaultPrevented).toBe(false);
    await send(new Event("dragstart", { bubbles: true }));
    await send(drag("dragover", []));
    expect(el.textContent).toBe("");
    await send(new Event("dragend", { bubbles: true }));
    await send(drag("dragover", []));
    expect(el.textContent).toBe("Drop to add to your library");
  });

  it("says so when a dropped folder holds nothing that can be read", async () => {
    const entry = { isDirectory: true, isFile: false, createReader: () => ({ readEntries: (done: (x: unknown[]) => void) => done([]) }) };
    const el = await render(<><Add route={parseHash("#/add?tab=file")} /><Toaster /></>);
    const drop = new Event("drop", { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
    drop.dataTransfer = { files: [new File([], "photos")], items: [{ kind: "file", webkitGetAsEntry: () => entry }] };
    await act(async () => { el.querySelector("label.drop")!.dispatchEvent(drop); });
    await flush();
    expect(el.textContent).toContain("Nothing in this folder can be opened here.");
    expect(deps.importFile).not.toHaveBeenCalled();
  });

  it("finds the books inside a folder, in order", async () => {
    const file = (name: string) => ({ isFile: true, isDirectory: false, name, file: (done: (f: File) => void) => done(book(name)) });
    // A folder is given out in portions.
    const folder = (name: string, ...portions: unknown[][]) => ({ isFile: false, isDirectory: true, name, createReader: () => ({ readEntries: (done: (e: unknown[]) => void) => done(portions.shift() ?? []) }) });
    const entries = [folder("Books", [file("10.epub"), file("2.epub"), file("cover.jpg")], [folder("More", [file("a.pdf"), file(".hidden.epub")])]), file("letter.odt")];
    const data = { files: [book("Books"), book("letter.odt")], items: entries.map((e) => ({ kind: "file", webkitGetAsEntry: () => e })) } as unknown as DataTransfer;
    expect((await filesIn(data)).map((f) => f.name)).toEqual(["2.epub", "10.epub", "a.pdf", "letter.odt"]);
  });
});

describe("A text file whose letters had to be guessed", () => {
  const letters = (el: HTMLElement) => [...el.querySelectorAll("label")].find((l) => l.textContent!.startsWith("Letters look wrong?"))?.querySelector("select");

  it("asks which alphabet it is, and reads it that way", async () => {
    vi.mocked(deps.importFile).mockImplementation(async (f, _, o) => ({ ...imported(f), encoding: o?.encoding ?? "western" }));
    const el = await open();
    await choose(el, book("old.txt"));
    await flush();
    const select = letters(el)!;
    expect(select.value).toBe("western");
    await act(async () => { select.value = "cyrillic"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    expect(vi.mocked(deps.importFile).mock.calls.at(-1)![2]).toMatchObject({ encoding: "cyrillic" });
    expect(letters(el)!.value).toBe("cyrillic");
  });

  it("asks nothing about other files", async () => {
    vi.mocked(deps.importFile).mockImplementation(async (f) => imported(f));
    const el = await open();
    await choose(el, book("Emma.epub"));
    await flush();
    expect(letters(el)).toBeUndefined();
  });
});
