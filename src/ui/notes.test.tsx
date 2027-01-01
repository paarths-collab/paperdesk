// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// The notes functions and the live query are the real ones (on fake-indexeddb); the rest of deps is stubbed.
vi.mock("./deps", async () => {
  const repo = await import("../lib/repo");
  return {
    ...(await import("./test-utils")).makeDeps(),
    listNotes: repo.listNotes, getNote: repo.getNote, newNote: repo.newNote, saveNote: repo.saveNote,
    pinNote: repo.pinNote, removeNote: repo.removeNote, restoreNote: repo.restoreNote,
    useLive: (await import("../lib/useLive")).useLive,
  };
});
// Tiptap needs a real browser's layout, so the editor is replaced by a plain text box that saves the same
// way (title from the first line, the note's JSON, its text).
vi.mock("./NotesEditor", async () => {
  const { useImperativeHandle, useRef } = await import("react");
  const { saveNote } = await import("../lib/repo");
  const toDoc = (text: string) => ({ type: "doc", content: text.split("\n").map((l) => ({ type: "paragraph", content: l ? [{ type: "text", text: l }] : [] })) });
  return {
    whenSaved: async () => {},
    NotesEditor(props: { note: { id: string; text: string }; fresh?: boolean; handle?: unknown; onStatus?: (s: string) => void; onWords?: (n: number) => void; onMoved?: (to: unknown) => void }) {
      const text = useRef(props.note.text);
      useImperativeHandle(props.handle as never, () => ({
        flush: async () => {},
        current: () => ({ doc: toDoc(text.current), text: text.current, title: text.current.split("\n")[0], empty: !text.current.trim() }),
      }));
      return (
        <textarea
          aria-label="Note"
          data-fresh={props.fresh ? "yes" : "no"}
          defaultValue={props.note.text}
          onChange={async (e) => {
            text.current = e.target.value;
            // Words ending "(clash)" stand for a note that had changed elsewhere: they go into a note of their own.
            if (text.current.endsWith("(clash)")) return props.onMoved?.(await saveNote({ id: "recovered", title: "Recovered: A", doc: toDoc(text.current), text: text.current }, { empty: false }));
            await saveNote({ id: props.note.id, title: text.current.split("\n")[0], doc: toDoc(text.current), text: text.current }, { empty: !text.current.trim() });
            props.onStatus?.("saved");
          }}
        />
      );
    },
  };
});
import { act } from "react";
import { db, setCurrentUser } from "../lib/db";
import { listNotes, putHighlight, saveNote } from "../lib/repo";
import Notes, { allTags, filterNotes, parseTags, sortNotes, whenEdited } from "./Notes";
import { filterHighlights, noteFromHighlights } from "./NotesHighlights";
import * as deps from "./deps";
import { docToMarkdown } from "../lib/notesMarkdown";
import type { Highlight } from "../lib/types";
import { cleanHref } from "../lib/notesMarkdown";
import { restoreFromTrash } from "../lib/trash";
import { useRoute } from "./router";
import { byText, cleanup, click, flush, makeDoc, makeNote, render, SETTINGS, submit, type } from "./test-utils";

function Screen() {
  return <div className="ui"><Notes route={useRoute()} /></div>;
}
async function go(hash: string) {
  await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await settle();
}
/** Let the database, the live query and React catch up. */
async function settle() {
  for (let i = 0; i < 4; i++) { await act(async () => { await new Promise((r) => setTimeout(r, 8)); }); }
  await flush();
}
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const store = (id: string, ...lines: string[]) => saveNote({ id, title: lines[0], doc: { type: "doc", content: lines.map(para) }, text: lines.join("\n") });

let n = 0;
beforeEach(() => { setCurrentUser(`notes-ui-${Date.now()}-${n++}`); location.hash = "#/notes"; });
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); vi.mocked(deps.getSettings).mockReset(); });

describe("the Notes screen", () => {
  it("creates a personal note from the Add screen link and keeps it after reopening", async () => {
    location.hash = "#/notes?new=1";
    const el = await render(<Screen />);
    await settle();
    expect(location.hash).toMatch(/^#\/notes\/[0-9a-f-]{36}$/);
    const id = decodeURIComponent(location.hash.slice("#/notes/".length));
    await type(el.querySelector("textarea")!, "My personal ideas\nWrite something for myself.");
    await settle();
    expect((await listNotes())[0]).toMatchObject({ id, docId: "", title: "My personal ideas" });
    cleanup();
    const reopened = await render(<Screen />);
    await settle();
    expect(reopened.querySelector("textarea")!.value).toContain("Write something for myself.");
  });

  it("empty state → new note → typed → in the list → opened again", async () => {
    const el = await render(<Screen />);
    await settle();
    expect(el.textContent).toContain("No notes yet");
    expect(el.querySelector('input[type="search"]')).toBeNull();

    await click(byText(el, "button", "Write your first note"));
    await settle();
    expect(location.hash).toMatch(/^#\/notes\/[0-9a-f-]{36}$/);
    const id = decodeURIComponent(location.hash.slice("#/notes/".length));
    const box = el.querySelector("textarea")!;
    expect(box.dataset.fresh).toBe("yes");
    // Nothing typed yet: nothing stored.
    expect(await db().notes.count()).toBe(0);

    await type(box, "zz test shopping\nmilk and bread");
    await settle();
    expect((await listNotes()).map((x) => x.title)).toEqual(["zz test shopping"]);
    expect(el.querySelector(".note-status")?.textContent).toContain("Saved");

    await go("#/notes");
    expect(el.querySelector("textarea")).toBeNull();
    const row = el.querySelector<HTMLAnchorElement>("a.note-row")!;
    expect(row.querySelector(".note-row-title")?.textContent).toBe("zz test shopping");
    expect(row.querySelector(".note-row-text")?.textContent).toBe("milk and bread");
    expect(row.getAttribute("href")).toBe(`#/notes/${id}`);
    expect(el.textContent).not.toContain("No notes yet");

    await go(row.getAttribute("href")!);
    const again = el.querySelector("textarea")!;
    expect(again.value).toBe("zz test shopping\nmilk and bread");
    // What is stored wins over the unsaved draft the note started as.
    expect(again.dataset.fresh).toBe("no");
    expect(el.querySelector('a.note-row[aria-current="true"]')).not.toBeNull();
  });

  it("lists pinned notes first, then the last edited, and searches title and text", async () => {
    await store("a", "Alpha", "about apples");
    await new Promise((r) => setTimeout(r, 3));
    await store("b", "Beta", "about pears");
    await new Promise((r) => setTimeout(r, 3));
    await store("c", "Gamma", "more apples");
    const el = await render(<Screen />);
    await settle();
    const titles = () => [...el.querySelectorAll(".note-row-title")].map((x) => x.textContent);
    expect(titles()).toEqual(["Gamma", "Beta", "Alpha"]);

    await go("#/notes/a");
    await click(el.querySelector('button[aria-label="Pin this note"]'));
    await settle();
    expect(titles()).toEqual(["Alpha", "Gamma", "Beta"]);
    expect(el.querySelector('button[aria-label="Unpin this note"]')?.getAttribute("aria-pressed")).toBe("true");

    await type(el.querySelector('input[type="search"]'), "APPLES");
    await settle();
    expect(titles()).toEqual(["Alpha", "Gamma"]);
    await type(el.querySelector('input[type="search"]'), "nothing like this");
    await settle();
    expect(el.textContent).toContain("Nothing matches");
  });

  it("deletes with Undo, and copies or downloads the note as Markdown", async () => {
    await store("k", "Keep me", "a line");
    const writeText = vi.fn(async (_s: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const el = await render(<Screen />);
    await go("#/notes/k");

    await click(el.querySelector('button[aria-label="More for this note"]'));
    await click(byText(el, '[role="menuitem"]', "Copy as Markdown"));
    expect(writeText).toHaveBeenCalledWith("Keep me\n\na line\n");

    await click(el.querySelector('button[aria-label="More for this note"]'));
    await click(byText(el, '[role="menuitem"]', "Delete note"));
    await settle();
    expect(location.hash).toBe("#/notes");
    expect(await listNotes()).toEqual([]);
    expect(el.textContent).toContain("No notes yet");
    expect(el.querySelector(".note-undo")?.textContent).toContain("Deleted “Keep me”");

    await click(byText(el, ".note-undo button", "Undo"));
    await settle();
    expect((await listNotes()).map((x) => x.title)).toEqual(["Keep me"]);
    expect(location.hash).toBe("#/notes/k");
    expect(el.querySelector("textarea")?.value).toBe("Keep me\na line");
  });

  it("keeps the same editor when its words go into a recovered note", async () => {
    await store("a", "A");
    location.hash = "#/notes/a";
    const el = await render(<Screen />);
    await settle();
    const box = el.querySelector("textarea")!;
    await type(box, "A (clash)");
    await settle();
    expect(location.hash).toBe("#/notes/recovered");
    expect(el.querySelector("textarea")).toBe(box); // a new editor would have lost the cursor
    await go("#/notes/a");
    expect(el.querySelector("textarea")!.value).toBe("A");
    expect(el.querySelector("textarea")).not.toBe(box);
  });

  it("says so when the note in the address isn't there", async () => {
    const el = await render(<Screen />);
    await go("#/notes/gone");
    expect(el.textContent).toContain("That note isn’t here any more");
  });
});

const hl = (over: Partial<Highlight> = {}): Highlight => ({ id: "h1", docId: "d1", color: "yellow", note: "", start: 0, end: 5, text: "words", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false, ...over });
const word = (over: Partial<Highlight> = {}) => hl({ lookup: { meaning: "What it means.", sentence: "The sentence." }, ...over });

describe("tags, article notepads, the Highlights view and My Words", () => {
  it("adds and removes tags, filters by tag, and finds notes by tag", async () => {
    await store("t1", "Groceries", "milk");
    await new Promise((r) => setTimeout(r, 3));
    await store("t2", "Trip", "passport");
    const el = await render(<Screen />);
    await go("#/notes/t1");
    await click(byText(el, ".note-tags button", "Add tags"));
    await type(el.querySelector('.note-tags input'), "home, Weekly ,home");
    await submit(el.querySelector(".note-tag-add"));
    await settle();
    expect((await listNotes()).find((x) => x.id === "t1")?.tags).toEqual(["home", "Weekly"]);
    expect([...el.querySelectorAll(".note-tags .note-tag")].map((t) => t.textContent)).toEqual(["home", "Weekly"]);
    expect(el.querySelector('a.note-row[href="#/notes/t1"] .note-row-tags')?.textContent).toBe("homeWeekly");

    await go("#/notes");
    await click(byText(el, ".note-tag-filter .chip", "home"));
    await settle();
    expect([...el.querySelectorAll(".note-row-title")].map((x) => x.textContent)).toEqual(["Groceries"]);
    await click(byText(el, ".note-tag-filter .chip", "home"));
    await type(el.querySelector('input[type="search"]'), "weekly");
    await settle();
    expect([...el.querySelectorAll(".note-row-title")].map((x) => x.textContent)).toEqual(["Groceries"]);

    await go("#/notes/t1");
    await click(el.querySelector('button[aria-label="Remove the tag home"]'));
    await settle();
    expect((await listNotes()).find((x) => x.id === "t1")?.tags).toEqual(["Weekly"]);
  });

  it("lists article notepads under From articles, with the article's title and a link, and searches the title", async () => {
    vi.mocked(deps.getDoc).mockImplementation((async (id: string) => (id === "d1" ? makeDoc({ id: "d1", title: "Why we sleep" }) : undefined)) as never);
    await store("s1", "My own", "thoughts");
    await saveNote({ id: "a1", title: "Reading notes", doc: { type: "doc", content: [para("Reading notes")] }, text: "Reading notes", docId: "d1" });
    const el = await render(<Screen />);
    await settle();
    expect([...el.querySelectorAll(".note-section")].map((x) => x.textContent)).toEqual(["Notes", "From articles"]);
    const art = el.querySelector<HTMLAnchorElement>(".note-row-article")!;
    expect(art.textContent).toBe("Why we sleep");
    expect(art.getAttribute("href")).toBe("#/read/d1");

    await type(el.querySelector('input[type="search"]'), "sleep");
    await settle();
    expect([...el.querySelectorAll(".note-row-title")].map((x) => x.textContent)).toEqual(["Reading notes"]);

    await go("#/notes/a1");
    expect(el.querySelector(".note-article a")?.getAttribute("href")).toBe("#/read/d1");
    expect(el.querySelector(".note-article")?.textContent).toContain("Why we sleep");
  });

  it("shows every highlight, filters by what its colour stands for and by article, and makes a note of quote cards from a selection", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "First article" }), makeDoc({ id: "d2", title: "Second article" })]);
    vi.mocked(deps.allHighlights).mockResolvedValue([
      hl({ id: "x", docId: "d1", text: "Later bit", start: 40, created: 3 }),
      hl({ id: "y", docId: "d1", text: "Early bit", start: 2, color: "mint", note: "good", created: 2 }),
      hl({ id: "z", docId: "d2", text: "Other one", created: 1, color: "blue" }),
    ] as never);
    const el = await render(<Screen />);
    await go("#/notes?view=highlights");
    const texts = () => [...el.querySelectorAll(".hl-row blockquote")].map((x) => x.textContent);
    expect(texts()).toEqual(["Later bit", "Early bit", "Other one"]);
    await click(byText(el, ".hl-colors .chip", "Actionable"));
    await settle();
    expect(texts()).toEqual(["Early bit"]);
    await click(byText(el, ".hl-colors .chip", "Everything"));
    await click(byText(el, "button", "More filters"));
    const pick = el.querySelector<HTMLSelectElement>(".hl-morepanel select")!;
    await act(async () => { pick.value = "d1"; pick.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();
    expect(texts()).toEqual(["Early bit", "Later bit"]);
    expect(el.querySelector(".hl-src a")?.getAttribute("href")).toBe("#/read/d1?h=y");

    await click(byText(el, "button", "Select all shown"));
    expect(el.querySelector(".hl-bar")?.textContent).toContain("2 selected");
    await click(byText(el, ".hl-bar button", "Make a note from these"));
    await settle();
    const made = (await listNotes())[0];
    expect(location.hash).toBe(`#/notes/${made.id}`);
    expect(made.title).toBe("Notes on First article");
    expect(made.quotes).toEqual(["y", "x"]);
    expect(docToMarkdown(made.doc)).toContain('> Early bit\n>\n> *Note:* good\n>\n> — First article [↗](#/read/d1?h=y "mint")');
  });

  it("calls a highlight what the person calls its colour; two colours with one name are one, and a plain colour keeps its own name", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "First article" })]);
    vi.mocked(deps.getSettings).mockResolvedValue({ ...SETTINGS, meanings: { ...SETTINGS.meanings, mint: { label: "For the essay", does: "none" }, lime: { label: "For the essay", does: "none" }, blue: { label: "", does: "none" } } });
    vi.mocked(deps.allHighlights).mockResolvedValue(["mint", "blue", "lime", "coral"].map((color, i) => hl({ id: color, docId: "d1", text: `Bit in ${color}`, color, created: 9 - i })) as never);
    const el = await render(<Screen />);
    await go("#/notes?view=highlights");
    expect([...el.querySelectorAll(".hl-colors .chip")].map((x) => x.textContent)).toEqual(["Everything", "Confusing", "Blue", "For the essay", "More filters"]);
    expect([...el.querySelectorAll(".hl-what")].map((x) => x.textContent)).toEqual(["For the essay", "Blue", "For the essay", "Confusing"]);
    await click(byText(el, ".hl-colors .chip", "For the essay"));
    await settle();
    expect([...el.querySelectorAll(".hl-row blockquote")].map((x) => x.textContent)).toEqual(["Bit in mint", "Bit in lime"]);
  });

  it("says how to mark when nothing is marked, and offers the text under way or something to add", async () => {
    vi.mocked(deps.allHighlights).mockResolvedValue([]);
    vi.mocked(deps.listDocs).mockResolvedValue([]);
    const el = await render(<Screen />);
    await go("#/notes?view=highlights");
    expect(el.querySelector(".hl-view .empty")!.textContent).toContain("Select a few words while you read");
    expect(byText(el, ".hl-view a.btn", "Add something to read")!.getAttribute("href")).toBe("#/add");
    cleanup();
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "new", addedAt: 9 }), makeDoc({ id: "going", addedAt: 1, openedAt: 5, progress: 0.3 })]);
    const again = await render(<Screen />);
    await settle();
    expect(byText(again, ".hl-view a.btn", "Try it now")!.getAttribute("href")).toBe("#/read/going");
  });

  it("leaves out the highlights of an item in Trash until it comes back", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "Kept" }), makeDoc({ id: "d2", title: "Binned", deleted: true })]);
    vi.mocked(deps.allHighlights).mockResolvedValue([hl({ id: "x", docId: "d1", text: "Stays" }), hl({ id: "y", docId: "d2", text: "Gone with it" })] as never);
    const el = await render(<Screen />);
    await go("#/notes?view=highlights");
    expect([...el.querySelectorAll(".hl-row blockquote")].map((x) => x.textContent)).toEqual(["Stays"]);
  });

  it("draws a long list of highlights in steps, and selects all of them, drawn or not", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "First article" })]);
    vi.mocked(deps.allHighlights).mockResolvedValue(Array.from({ length: 230 }, (_, i) => hl({ id: `h${i}`, docId: "d1", text: `Bit ${i}`, start: i * 10, created: 230 - i, color: i % 2 ? "mint" : "yellow" })) as never);
    const el = await render(<Screen />), n = () => el.querySelectorAll(".hl-row").length;
    await go("#/notes?view=highlights");
    expect(n()).toBe(100);
    await click(byText(el, "button", "Show more (130)"));
    expect(n()).toBe(200);
    await click(byText(el, ".hl-colors .chip", "Actionable"));
    await settle();
    expect(n()).toBe(100); // another list starts from the top
    await click(byText(el, "button", "Select all shown"));
    expect(el.querySelector(".hl-bar")?.textContent).toContain("115 selected");
  });

  it("lists saved words newest first, with the meaning, the sentence and a link to the place in the book", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "First book" })]);
    await putHighlight(word({ id: "w1", text: "genial", created: 1, lookup: { meaning: "Friendly and warm.", sentence: "He was a genial host." } }));
    await putHighlight(word({ id: "w2", text: "cut no ice", created: 2, lookup: { meaning: "Had no effect.", sentence: "It cut no ice with her." } }));
    await putHighlight(hl({ id: "x", text: "An ordinary highlight", created: 3 }));
    const el = await render(<Screen />);
    await settle();
    await click(byText(el, ".note-views a", "My Words"));
    await go("#/notes?view=words");
    expect(el.querySelector('.note-views a[aria-current="page"]')?.textContent).toBe("My Words");
    expect([...el.querySelectorAll(".word-text")].map((x) => x.textContent)).toEqual(["cut no ice", "genial"]);
    const link = el.querySelectorAll<HTMLAnchorElement>(".word-row a")[1];
    expect(link.getAttribute("href")).toBe("#/read/d1?h=w1");
    for (const part of ["Friendly and warm.", "He was a genial host.", "First book"]) expect(link.textContent).toContain(part);
    expect(link.querySelector("button")).toBeNull();
    // Highlights and notes are still their own views.
    await go("#/notes?view=highlights");
    expect(el.querySelector(".word-row")).toBeNull();
    expect(el.querySelector('.note-views a[aria-current="page"]')?.textContent).toBe("Highlights");
  });

  it("shows a note of your own on a saved word", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "First book" })]);
    await putHighlight(word({ id: "w1", text: "genial", created: 1, note: "my own thought" }));
    await putHighlight(word({ id: "w2", text: "cut no ice", created: 2 }));
    const el = await render(<Screen />);
    await go("#/notes?view=words");
    expect([...el.querySelectorAll(".word-row")].map((r) => r.querySelector(".hl-note")?.textContent)).toEqual([undefined, "my own thought"]);
  });

  it("lists the word cards made with “Add to my words” too, and names what the AI wrote", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "First book" })]);
    const card = (over: object) => ({ id: "c1", kind: "word", docId: "d1", highlightId: "h9", front: "limited", back: "Not much of it.", context: "Time is limited.", source: "me", created: 5, updatedAt: 1, ...over });
    vi.mocked(deps.allCards).mockResolvedValue([card({}), card({ id: "c2", front: "scarce", back: "Rare.", source: "ai", highlightId: "", created: 1 }), card({ id: "c3", kind: "basic", front: "A question" })] as never);
    await putHighlight(word({ id: "w1", text: "genial", created: 3 }));
    const el = await render(<Screen />);
    await go("#/notes?view=words");
    expect([...el.querySelectorAll(".word-text")].map((x) => x.textContent)).toEqual(["limited", "genial", "scarce"]);
    const rows = [...el.querySelectorAll(".word-row")];
    expect(rows.map((r) => r.querySelector("a")!.getAttribute("href"))).toEqual(["#/read/d1?h=h9", "#/read/d1?h=w1", "#/read/d1"]);
    expect(rows[0].textContent).toContain("Not much of it.");
    expect(el.textContent).toContain("Explanations from Meaning are written by AI. They can be wrong.");
    expect(rows.map((r) => r.textContent!.includes("Written by AI. It can be wrong."))).toEqual([false, false, true]);
    await click(el.querySelector('button[aria-label="Remove limited"]'));
    expect(deps.removeCard).toHaveBeenCalledWith("c1");
    vi.mocked(deps.allCards).mockResolvedValue([]); // (the stand-ins keep what they were told from test to test)
  });

  it("writes a saved word’s formula out", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([]);
    await putHighlight(word({ id: "w1", text: "12 a pill", words: "1/2 a pill", wordsFor: "12 a pill" }));
    const el = await render(<Screen />);
    await go("#/notes?view=words");
    expect(el.querySelector(".word-text")?.textContent).toBe("1/2 a pill");
  });

  it("says how to save a first word when there are none", async () => {
    const el = await render(<Screen />);
    await go("#/notes?view=words");
    expect(el.querySelector(".empty")?.textContent).toBe("No words yet.Select a word while you read and tap Meaning.");
  });

  it("keeps a word whose book was removed, without a link, and waits for the books before saying so", async () => {
    let loaded!: (docs: ReturnType<typeof makeDoc>[]) => void;
    vi.mocked(deps.listDocs).mockReturnValue(new Promise((r) => { loaded = r; }));
    await putHighlight(word({ id: "w1", docId: "gone", text: "genial", lookup: { meaning: "Friendly and warm.", sentence: "He was a genial host." } }));
    const el = await render(<Screen />);
    await go("#/notes?view=words");
    expect(el.textContent).not.toContain("Book removed");
    expect(el.querySelector('.hl-view[aria-busy="true"]')).not.toBeNull();
    await act(async () => loaded([makeDoc({ id: "d1", title: "First book" })]));
    await settle();
    const row = el.querySelector(".word-row")!;
    for (const part of ["genial", "Friendly and warm.", "He was a genial host.", "Book removed"]) expect(row.textContent).toContain(part);
    expect(row.querySelector("a")).toBeNull();
    expect(row.querySelector('button[aria-label="Remove genial"]')).not.toBeNull();
  });

  it("removes a word, which can then be restored from Trash with its meaning", async () => {
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "First book" })]);
    await putHighlight(word({ id: "w1", text: "genial", created: 1 }));
    await putHighlight(word({ id: "w2", text: "cut no ice", created: 2 }));
    const el = await render(<Screen />);
    await go("#/notes?view=words");
    await click(el.querySelector('button[aria-label="Remove genial"]'));
    await settle();
    const texts = () => [...el.querySelectorAll(".word-text")].map((x) => x.textContent);
    expect(texts()).toEqual(["cut no ice"]);
    expect(location.hash).toBe("#/notes?view=words");
    await act(async () => { await restoreFromTrash("highlights", "w1"); });
    await settle();
    expect(texts()).toEqual(["cut no ice", "genial"]);
    expect(el.querySelectorAll(".word-meaning")[1].textContent).toBe("What it means.");
  });

  it("Ask this note sends the note to the AI and shows the answer", async () => {
    vi.mocked(deps.askAi).mockImplementation((async (_req: unknown, onText?: (s: string) => void) => { onText?.("It says"); return { text: "It says **milk**.", sources: [], engine: "openai", modelName: "GPT-6 Luna" }; }) as never);
    await store("q1", "Groceries", "milk");
    const el = await render(<Screen />);
    await go("#/notes/q1");
    await click(el.querySelector('button[aria-label="Ask this note"]'));
    const panel = el.querySelector('aside[aria-label="Ask this note"]')!;
    await click(panel.querySelector('[aria-label^="Select model"]'));
    await click(byText(panel, "button", "GPT-6.2 Sol"));
    await click(panel.querySelector('[aria-label^="Thinking effort"]'));
    await type(panel.querySelector("textarea"), "What do I need?");
    await submit(panel.querySelector("form"));
    await settle();
    const [req] = vi.mocked(deps.askAi).mock.calls[0] as unknown as [{ task: string; prompt: string; context: { label: string; text: string }[] }];
    expect(req).toMatchObject({ task: "ask-note", modelId: "gpt-6.2-sol", effort: "low" });
    expect(req.prompt).toContain("What do I need?");
    expect(req.context[0].text).toContain("milk");
    expect(panel.querySelector(".note-ask-msg.assistant strong")?.textContent).toBe("milk");
  });

  it("hides AI when it is switched off", async () => {
    vi.mocked(deps.useAiSettings).mockReturnValue({ enabled: false, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: true });
    await store("q2", "Plain", "note");
    const el = await render(<Screen />);
    await go("#/notes/q2");
    expect(el.querySelector('button[aria-label="Ask this note"]')).toBeNull();
    vi.mocked(deps.useAiSettings).mockReset();
  });
});

describe("notes helpers", () => {
  it("tags and highlight helpers", () => {
    expect(parseTags(" #a, b ,a,, c d ")).toEqual(["a", "b", "c d"]);
    expect(allTags([makeNote({ tags: ["x", "y"] }), makeNote({ tags: ["y"] })])).toEqual([{ tag: "y", n: 2 }, { tag: "x", n: 1 }]);
    const n1 = makeNote({ id: "1", title: "One", text: "One", tags: ["Work"], docId: "d" });
    expect(filterNotes([n1], "", { tag: "work" })).toHaveLength(1);
    expect(filterNotes([n1], "sleep", { articleTitle: () => "Sleep book" })).toHaveLength(1);
    const rows = [{ h: hl({ id: "a", color: "green", start: 9, created: 1 }), title: "T", docGone: false }, { h: hl({ id: "b", start: 1, created: 2 }), title: "T", docGone: false }];
    expect(filterHighlights(rows, { kind: "action" }).map((r) => r.h.id)).toEqual(["a"]);
    expect(filterHighlights(rows, { doc: "d1" }).map((r) => r.h.id)).toEqual(["b", "a"]);
    expect(noteFromHighlights([...rows, { h: hl({ id: "c", docId: "d2" }), title: "U", docGone: false }]).title).toBe("Highlights from 2 articles");
  });

  it("sorts, filters and dates", () => {
    const a = makeNote({ id: "a", title: "A", text: "A\nfoo", updatedAt: 1 });
    const b = makeNote({ id: "b", title: "B", text: "B\nbar", updatedAt: 3 });
    const c = makeNote({ id: "c", title: "C", text: "C\nfoo bar", updatedAt: 2, pinned: true });
    expect(sortNotes([a, b, c]).map((x) => x.id)).toEqual(["c", "b", "a"]);
    expect(filterNotes([a, b, c], " FOO ").map((x) => x.id)).toEqual(["a", "c"]);
    expect(filterNotes([a, b, c], "foo bar").map((x) => x.id)).toEqual(["c"]);
    expect(filterNotes([a, b, c], "  ")).toHaveLength(3);
    const now = new Date(2026, 10, 10, 15, 0).getTime();
    expect(whenEdited(0, now)).toBe("");
    expect(whenEdited(new Date(2026, 10, 9, 23, 0).getTime(), now)).toBe("Yesterday");
    expect(whenEdited(new Date(2026, 10, 10, 9, 5).getTime(), now)).toMatch(/9[:.]05/);
    expect(whenEdited(new Date(2025, 2, 4).getTime(), now)).toContain("2025");
  });
  it("only lets web and mail links through", () => {
    expect(cleanHref(" example.com/a ")).toBe("https://example.com/a");
    expect(cleanHref("http://x.test")).toBe("http://x.test");
    expect(cleanHref("someone@example.com")).toBe("mailto:someone@example.com");
    expect(cleanHref("localhost:5173/x")).toBe("https://localhost:5173/x");
    expect(cleanHref("javascript:alert(1)")).toBe("");
    expect(cleanHref("file:///etc/passwd")).toBe("");
    expect(cleanHref("")).toBe("");
  });
});
