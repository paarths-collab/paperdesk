// @vitest-environment jsdom
// The real editor in jsdom: it can't lay text out, but it can load a note, show the bar and run commands.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./notesDeps", async () => ({
  ...(await import("./test-utils")).makeDeps(),
  listHighlights: vi.fn(async () => []),
  getHighlight: vi.fn(async () => undefined),
  setNoteTags: vi.fn(async () => undefined),
  getArticleNote: vi.fn(async () => undefined),
}));
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { createDocument, type Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import * as deps from "./notesDeps";
import { NotesEditor, whenSaved, type NotesEditorHandle } from "./NotesEditor";
import { docToMarkdown } from "../lib/notesMarkdown";
import { quoteCards } from "./quoteCard";
import { shelve } from "./notesNodes";
import type { Highlight } from "../lib/types";
import { SETTINGS, TestAiError, byText, cleanup, click, flush, makeNote, render } from "./test-utils";

// jsdom has no layout: give the editor's "scroll the cursor into view" something to measure.
const noRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
const noRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} }) as DOMRect;
for (const proto of [Range.prototype, Element.prototype, Text.prototype] as any[]) {
  if (!proto.getClientRects) proto.getClientRects = noRects;
  if (!proto.getBoundingClientRect) proto.getBoundingClientRect = noRect;
}
if (!(Element.prototype as any).scrollIntoView) (Element.prototype as any).scrollIntoView = () => {};

beforeEach(() => { vi.mocked(deps.useAiSettings).mockReturnValue({ ...SETTINGS.ai, available: true }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const doc = { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Plan" }] }, { type: "paragraph", content: [{ type: "text", text: "first words" }] }] };
const hl = (over: Partial<Highlight> = {}): Highlight => ({ id: "h1", docId: "d1", color: "mint", note: "", start: 10, end: 20, text: "Quoted words", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false, ...over });

async function open(note = makeNote({ id: "n7", doc, text: "Plan\nfirst words" })) {
  const handle = createRef<NotesEditorHandle>();
  const el = await render(<div className="ui"><NotesEditor note={note} handle={handle} /></div>);
  const editor = (el.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor;
  return { el, handle, editor };
}
const md = (h: React.RefObject<NotesEditorHandle | null>) => docToMarkdown(h.current!.current().doc);
async function savedDraft(handle: React.RefObject<NotesEditorHandle | null>) {
  await handle.current!.flush();
  await flush();
  const calls = vi.mocked(deps.saveNote).mock.calls;
  return calls[calls.length - 1][0] as unknown as { id: string; doc: unknown; quotes: string[]; docId: string };
}
async function act$(f: () => void) { await act(async () => { f(); }); await flush(); }

describe("closing a note", () => {
  it("whenSaved waits for the closing save, so reopening the note reads what was typed", async () => {
    let finish!: () => void;
    vi.mocked(deps.saveNote).mockImplementationOnce(() => new Promise((r) => { finish = () => r(makeNote({ id: "n9" })); }) as never);
    const { handle, editor } = await open(makeNote({ id: "n9", doc, text: "Plan\nfirst words" }));
    await act$(() => editor.commands.insertContent("more"));
    expect(handle.current!.current().text).toContain("more");
    cleanup(); // the note closes: its last save starts but has not landed
    let settled = false;
    void whenSaved("n9").then(() => { settled = true; });
    await flush();
    expect(settled).toBe(false);
    finish();
    await flush();
    expect(settled).toBe(true);
    await whenSaved("never-opened");
  });

  it("keeps text whose save failed in this browser, and brings it back when the note opens again", async () => {
    localStorage.clear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(deps.saveNote).mockRejectedValueOnce(new Error("QuotaExceededError"));
    const note = makeNote({ id: "n11", doc, text: "Plan\nfirst words", updatedAt: 1 });
    const { editor } = await open(note);
    await act$(() => editor.commands.insertContent("unsaved words"));
    cleanup(); // closing the note: its save fails
    await whenSaved("n11");
    expect(localStorage.getItem("reader:unsaved-note:n11")).toContain("unsaved words");

    const again = await open(note); // the database still has the old text
    expect(again.handle.current!.current().text).toContain("unsaved words");
    const draft = await savedDraft(again.handle);
    expect(docToMarkdown(draft.doc)).toContain("unsaved words");
    expect(localStorage.getItem("reader:unsaved-note:n11")).toBeNull(); // stored now, so the copy goes
    vi.mocked(console.error).mockRestore();
  });
});

describe("the note editor", () => {
  it("shows a stored note, with labelled tools", async () => {
    const words = vi.fn();
    const el = await render(<div className="ui"><NotesEditor note={makeNote({ doc, text: "Plan\nfirst words" })} onWords={words} /></div>);
    expect(el.querySelector(".note-prose h2")?.textContent).toBe("Plan");
    expect(words).toHaveBeenCalledWith(3);
    const bar = el.querySelector('[role="toolbar"][aria-label="Formatting"]')!;
    const labels = [...bar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Voice dictation", "Undo", "Redo", "AI", "Bold", "Italic", "Underline", "Strikethrough", "Highlight", "Bullet list", "Numbered list", "Check list", "Link", "Insert table", "Quote", "Inline code", "Code block", "Divider", "Collapsible section", "Insert… (/)", "Move up", "Move down"]);
    expect(bar.querySelector<HTMLSelectElement>("select")?.value).toBe("2");
    expect(bar.querySelector('button[aria-label="Bold"]')?.getAttribute("aria-pressed")).toBe("false");
    expect(bar.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')?.disabled).toBe(true);
  });

  it("keeps audio controls out of the way until the microphone is selected", async () => {
    const { el } = await open();
    const mic = el.querySelector('button[aria-label="Voice dictation"]')!;
    expect(el.querySelector(".dictation-bar")).toBeNull();
    await click(mic);
    expect(mic.getAttribute("aria-pressed")).toBe("true");
    expect(el.querySelector(".dictation-bar")?.textContent).toContain("Upload audio");
    await click(mic);
    expect(el.querySelector(".dictation-bar")).toBeNull();
  });

  it("hides every AI control when AI is switched off", async () => {
    vi.mocked(deps.useAiSettings).mockReturnValue({ ...SETTINGS.ai, enabled: false, available: true });
    const { el, editor } = await open();
    expect(el.querySelector('button[aria-label="AI"]')).toBeNull();
    await act$(() => editor.chain().focus("end").insertContent(" /").run());
    expect(el.querySelector('[role="listbox"]')?.textContent).toContain("Heading 1");
    expect(el.querySelector('[role="group"][aria-label="AI"]')).toBeNull();
  });

  it("inserts a 3×3 table with a header row, offers the table's controls, and saves on flush", async () => {
    const handle = createRef<NotesEditorHandle>();
    const status = vi.fn();
    const el = await render(<div className="ui"><NotesEditor note={makeNote({ id: "n7", doc, text: "Plan\nfirst words" })} handle={handle} onStatus={status} /></div>);
    expect(el.querySelector('[role="toolbar"][aria-label="Table"]')).toBeNull();
    await click(el.querySelector('button[aria-label="Insert table"]'));
    expect(el.querySelectorAll(".note-prose tr")).toHaveLength(3);
    expect(el.querySelectorAll(".note-prose th")).toHaveLength(3);
    expect(el.querySelectorAll(".note-prose td")).toHaveLength(6);
    const table = el.querySelector('[role="toolbar"][aria-label="Table"]')!;
    expect([...table.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Row above", "Row below", "Column left", "Column right", "Header row", "Delete row", "Delete column", "Delete table"]);
    await click([...table.querySelectorAll("button")].find((b) => b.textContent === "Column right")!);
    expect(el.querySelectorAll(".note-prose th")).toHaveLength(4);

    expect(status).toHaveBeenCalledWith("pending");
    expect(deps.saveNote).not.toHaveBeenCalled();
    await handle.current!.flush();
    await flush();
    expect(deps.saveNote).toHaveBeenCalledTimes(1);
    const [draft, opts] = vi.mocked(deps.saveNote).mock.calls[0] as unknown as [{ id: string; title: string; doc: unknown; text: string; quotes: string[] }, { empty: boolean }];
    expect(draft.id).toBe("n7");
    expect(draft.title).toBe("Plan");
    expect(draft.quotes).toEqual([]);
    expect(opts.empty).toBe(false);
    expect(docToMarkdown(draft.doc)).toContain("| --- | --- | --- | --- |");
    expect(status).toHaveBeenLastCalledWith("saved");

    await click([...el.querySelectorAll('[role="toolbar"][aria-label="Table"] button')].find((b) => b.textContent === "Delete table")!);
    expect(el.querySelector(".note-prose table")).toBeNull();
  });

  it("saves what is waiting when the note closes", async () => {
    const el = await render(<div className="ui"><NotesEditor note={makeNote({ id: "n8", doc, text: "Plan\nfirst words" })} /></div>);
    await click(el.querySelector('button[aria-label="Divider"]'));
    expect(deps.saveNote).not.toHaveBeenCalled();
    cleanup();
    await flush();
    expect(deps.saveNote).toHaveBeenCalledTimes(1);
    expect(docToMarkdown((vi.mocked(deps.saveNote).mock.calls[0][0] as { doc: unknown }).doc)).toContain("---");
  });
});

describe("quote cards", () => {
  it("insertBlocks drops a linked card in the highlight's colour at the end, and the note's quotes follow the cards", async () => {
    vi.mocked(deps.getHighlight).mockResolvedValue(hl());
    const { el, handle, editor } = await open(makeNote({ id: "n9", doc, text: "Plan\nfirst words", docId: "d1" }));
    await act$(() => handle.current!.insertBlocks(quoteCards([hl({ note: "My thought" })], { title: "The Article", docId: "d1" })));
    const card = el.querySelector(".note-prose .note-quote")!;
    expect(card.querySelector("blockquote")?.textContent).toBe("Quoted words");
    expect(card.textContent).toContain("My thought");
    expect(card.textContent).toContain("The Article");
    expect(card.querySelector("a")?.getAttribute("href")).toBe("#/read/d1?h=h1");
    expect((card as HTMLElement).style.getPropertyValue("--q")).toMatch(/^var\(--sw-[a-z]+\)$/);
    expect(card.textContent).not.toContain("deleted");
    // It went after the last block (the note hadn't been clicked into).
    expect(md(handle)).toMatch(/^## Plan\n\nfirst words\n\n> Quoted words/);
    let draft = await savedDraft(handle);
    expect(draft.quotes).toEqual(["h1"]);
    expect(draft.docId).toBe("d1");

    // Delete the card: the quotes list empties on the next save.
    await act$(() => { editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize); editor.commands.deleteSelection(); });
    expect(el.querySelector(".note-quote")).toBeNull();
    draft = await savedDraft(handle);
    expect(draft.quotes).toEqual([]);
  });

  it("finds a highlight that has moved to another item, and leads there", async () => {
    vi.mocked(deps.getHighlight).mockResolvedValue(hl({ docId: "book" }));
    const { el, handle } = await open();
    await act$(() => handle.current!.insertBlocks(quoteCards([hl()], { title: "The Article", docId: "d1" })));
    await flush();
    const card = el.querySelector(".note-quote")!;
    expect(card.classList.contains("is-gone")).toBe(false);
    expect(card.querySelector("a")?.getAttribute("href")).toBe("#/read/book?h=h1");
  });

  it("says so when the highlight has been deleted, keeping the words", async () => {
    vi.mocked(deps.getHighlight).mockResolvedValue(undefined);
    const { el, handle } = await open();
    await act$(() => handle.current!.insertBlocks(quoteCards([hl()], { title: "Gone Article", docId: "d1" })));
    await flush();
    const card = el.querySelector(".note-quote")!;
    expect(card.classList.contains("is-gone")).toBe(true);
    expect(card.textContent).toContain("Quoted words");
    expect(card.textContent).toMatch(/highlight was deleted/);
  });

  it("adds several in reading order, with their notes, as one undo step", async () => {
    const { el, handle } = await open();
    await act$(() => handle.current!.insertBlocks(quoteCards([hl({ id: "b", start: 50, text: "Second" }), hl({ id: "a", start: 5, text: "First", note: "why" })], { title: "Art", docId: "d1" })));
    const cards = [...el.querySelectorAll(".note-quote blockquote")].map((b) => b.textContent);
    expect(cards).toEqual(["First", "Second"]);
    expect(el.querySelector(".note-quote")?.textContent).toContain("why");
    expect((await savedDraft(handle)).quotes).toEqual(["a", "b"]);
    await click(el.querySelector('button[aria-label="Undo"]'));
    expect(el.querySelectorAll(".note-quote")).toHaveLength(0);
  });
});

describe("inserting Markdown", () => {
  it("adds headings, lists and tables as one undo step", async () => {
    const { el, handle } = await open();
    const before = md(handle);
    await act$(() => handle.current!.insertMarkdown("## Ideas\n\n- one\n- [link](https://example.com)\n\n| a | b |\n| - | - |\n| 1 | 2 |"));
    expect(el.querySelector(".note-prose h2:nth-of-type(2)")?.textContent).toBe("Ideas");
    expect(el.querySelectorAll(".note-prose li")).toHaveLength(2);
    expect(el.querySelector(".note-prose li a")?.getAttribute("href")).toBe("https://example.com");
    expect(el.querySelectorAll(".note-prose td")).toHaveLength(2);
    await click(el.querySelector('button[aria-label="Undo"]'));
    expect(md(handle)).toBe(before);
  });

  it("replaces the selection, staying inline inside a line, and reports the selected text", async () => {
    const { handle, editor } = await open();
    // Select "first" in "first words".
    const start = editor.state.doc.child(0).nodeSize + 1;
    await act$(() => editor.commands.setTextSelection({ from: start, to: start + 5 }));
    expect(handle.current!.selectionText()).toBe("first");
    await act$(() => handle.current!.insertMarkdown("**last**", { replaceSelection: true }));
    expect(md(handle)).toBe("## Plan\n\n**last** words\n");
  });
});

describe("blocks", () => {
  it("Move up and Move down swap the current block with its neighbour", async () => {
    const { el, handle, editor } = await open();
    await act$(() => editor.commands.setTextSelection(editor.state.doc.content.size - 2));
    expect(el.querySelector<HTMLButtonElement>('button[aria-label="Move down"]')?.disabled).toBe(true);
    await click(el.querySelector('button[aria-label="Move up"]'));
    expect(md(handle)).toBe("first words\n\n## Plan\n");
    await click(el.querySelector('button[aria-label="Move down"]'));
    expect(md(handle)).toBe("## Plan\n\nfirst words\n");
  });

  it("moves list items within their list", async () => {
    const { handle, editor } = await open(makeNote({ doc: { type: "doc", content: [{ type: "bulletList", content: ["a", "b", "c"].map((x) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: x }] }] })) }] }, text: "a\nb\nc" }));
    // Into "c".
    await act$(() => editor.commands.setTextSelection(editor.state.doc.content.size - 3));
    const el = document.body;
    await click(el.querySelector('button[aria-label="Move up"]'));
    expect(md(handle)).toBe("- a\n- c\n- b\n");
  });

  it("collapsible sections can be added, folded and saved", async () => {
    const { el, handle } = await open();
    await click(el.querySelector('button[aria-label="Collapsible section"]'));
    const fold = el.querySelector(".note-fold") as HTMLElement;
    expect(fold.dataset.open).toBe("true");
    expect(fold.querySelector("summary")?.textContent).toBe("Section");
    await click(fold.querySelector(".note-fold-toggle"));
    expect((el.querySelector(".note-fold") as HTMLElement).dataset.open).toBe("false");
    expect(md(handle)).toContain("<details>\n<summary>Section</summary>");
  });
});

describe("the / menu", () => {
  it("opens on /, filters as you type, and runs the choice with the keyboard", async () => {
    const { el, handle, editor } = await open();
    await act$(() => editor.chain().focus("end").insertContent(" /").run());
    const menu = el.querySelector('[role="listbox"]')!;
    expect(menu.textContent).toContain("Heading 1");
    expect(menu.textContent).toContain("Collapsible section");
    expect(menu.querySelector('[role="group"][aria-label="AI"]')?.textContent).toContain("Continue writing");
    await act$(() => editor.commands.insertContent("tab"));
    expect([...el.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual(["Table", "Make a table"]);
    await act$(() => { editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    expect(el.querySelectorAll(".note-prose th")).toHaveLength(3);
    expect(md(handle)).not.toContain("/tab");
  });

  it("closes on Escape and stays closed for that /", async () => {
    const { el, editor } = await open();
    await act$(() => editor.chain().focus("end").insertContent(" /").run());
    await act$(() => { editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    await act$(() => editor.commands.insertContent("h"));
    expect(el.querySelector('[role="listbox"]')).toBeNull();
  });
});

describe("AI actions", () => {
  async function selectFirst(editor: Editor) {
    const start = editor.state.doc.child(0).nodeSize + 1;
    await act$(() => editor.commands.setTextSelection({ from: start, to: start + 11 }));
  }

  it("previews the result and changes nothing until Replace; one Undo puts it back", async () => {
    let finish!: (v: unknown) => void;
    vi.mocked(deps.askAi).mockImplementation(((_req: unknown, onText?: (s: string) => void) => { onText?.("Fixed"); return new Promise((r) => { finish = r; }); }) as never);
    const { el, handle, editor } = await open();
    await selectFirst(editor);
    await click(el.querySelector('button[aria-label="AI"]'));
    const row = el.querySelector('[role="toolbar"][aria-label="AI"]')!;
    expect(row.textContent).toContain("Clearer");
    expect(row.textContent).toContain("Translate into");
    await click(byText(row, "button", "Fix grammar"));
    const [req] = vi.mocked(deps.askAi).mock.calls[0] as unknown as [{ task: string; prompt: string; context: { label: string; text: string }[]; signal: AbortSignal }];
    expect(req.task).toBe("note-action");
    expect(req.context[0]).toEqual({ label: "Selected text", text: "first words" });
    expect(req.signal).toBeInstanceOf(AbortSignal);
    const card = el.querySelector(".note-ai-card")!;
    expect(card.textContent).toContain("Fixed");
    expect(byText(card, "button", "Stop")).not.toBeNull();
    await act$(() => finish({ text: "Fixed **words**", sources: [], engine: "openai", modelName: "GPT-6 Luna" }));
    expect(card.textContent).toContain("GPT-6 Luna");
    expect(md(handle)).toBe("## Plan\n\nfirst words\n");
    expect([...card.querySelectorAll("footer button")].map((b) => b.textContent)).toEqual(["Replace", "Insert", "Discard", "Deeper"]);
    await click(byText(card, "button", "Replace"));
    expect(md(handle)).toBe("## Plan\n\nFixed **words**\n");
    expect(el.querySelector(".note-ai-card")).toBeNull();
    await click(byText(el.querySelector(".note-ai-done")!, "button", "Undo"));
    expect(md(handle)).toBe("## Plan\n\nfirst words\n");
  });

  it("Insert adds after the text; Discard and Deeper leave the note alone", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "An explanation.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    const { el, handle, editor } = await open();
    await selectFirst(editor);
    await click(el.querySelector('button[aria-label="AI"]'));
    await click(byText(el.querySelector('[role="toolbar"][aria-label="AI"]')!, "button", "Explain"));
    let card = el.querySelector(".note-ai-card")!;
    await click(byText(card, "button", "Deeper"));
    expect((vi.mocked(deps.askAi).mock.calls[1][0] as { model?: string }).model).toBe("deeper");
    card = el.querySelector(".note-ai-card")!;
    expect(byText(card, "button", "Deeper")).toBeNull();
    await click(byText(card, "button", "Discard"));
    expect(el.querySelector(".note-ai-card")).toBeNull();
    expect(md(handle)).toBe("## Plan\n\nfirst words\n");

    await selectFirst(editor);
    await click(el.querySelector('button[aria-label="AI"]'));
    await click(byText(el.querySelector('[role="toolbar"][aria-label="AI"]')!, "button", "Explain"));
    await click(byText(el.querySelector(".note-ai-card")!, "button", "Insert"));
    expect(md(handle)).toMatch(/^## Plan\n\nfirst words\n\nAn explanation\.\n\n\*Written by AI · GPT-6 Luna, [^*]+\*\n$/);
  });

  it("explains errors in plain English and offers Try again for a server problem", async () => {
    vi.mocked(deps.askAi).mockRejectedValueOnce(new TestAiError("server", "The AI had a problem.")).mockResolvedValueOnce({ text: "- point", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    const { el } = await open();
    await click(el.querySelector('button[aria-label="AI"]'));
    await click(byText(el.querySelector('[role="toolbar"][aria-label="AI"]')!, "button", "Key points"));
    const card = el.querySelector(".note-ai-card")!;
    expect(card.querySelector('[role="alert"]')?.textContent).toBe("The AI had a problem.");
    expect(byText(card, "button", "Use OpenAI key instead")).toBeNull();
    await click(byText(card, "button", "Try again"));
    expect(el.querySelector(".note-ai-card li")?.textContent).toBe("point");
  });

  it("says what's missing without asking the AI", async () => {
    const { el } = await open();
    await click(el.querySelector('button[aria-label="AI"]'));
    expect(byText(el.querySelector('[role="toolbar"][aria-label="AI"]')!, "button", "Summarise this article")).toBeNull();
    await click(byText(el.querySelector('[role="toolbar"][aria-label="AI"]')!, "button", "Outline from my highlights"));
    expect(deps.askAi).not.toHaveBeenCalled();
    expect(el.querySelector(".note-ai-card [role=alert]")?.textContent).toMatch(/no highlights/);
  });

  it("Suggest title and tags puts the title at the top and adds the tags", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "Title: Sleep plan\nTags: health, sleep", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    vi.mocked(deps.getNote).mockResolvedValue(makeNote({ id: "n7", tags: ["old"] }));
    const { el, handle } = await open();
    await click(el.querySelector('button[aria-label="AI"]'));
    await click(byText(el.querySelector('[role="toolbar"][aria-label="AI"]')!, "button", "Suggest title and tags"));
    await click(byText(el.querySelector(".note-ai-card")!, "button", "Use these"));
    expect(md(handle)).toBe("## Sleep plan\n\nfirst words\n");
    expect(deps.setNoteTags).toHaveBeenCalledWith("n7", ["old", "health", "sleep"]);
  });
});

describe("written in from elsewhere, or by a newer Paperdesk", () => {
  const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  const at = (updatedAt: number, ...lines: string[]) => makeNote({ id: "n5", doc: { type: "doc", content: lines.map(para) }, text: lines.join("\n"), updatedAt });
  const shown = (note: ReturnType<typeof makeNote>, handle: React.RefObject<NotesEditorHandle | null>) => <div className="ui"><NotesEditor note={note} handle={handle} /></div>;

  it("shows what another device added while nothing is being typed, and goes on in the same note", async () => {
    const handle = createRef<NotesEditorHandle>();
    const el = document.body.appendChild(document.createElement("div")), root = createRoot(el);
    const rerender = async (ui: React.ReactNode) => { await act(async () => root.render(ui)); await flush(); };
    await rerender(shown(at(1, "Shopping"), handle));
    const editor = (el.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor;
    await rerender(shown(at(2, "Shopping", "bread"), handle));
    expect(el.querySelector(".ProseMirror")!.textContent).toBe("Shoppingbread");
    expect(deps.saveNote).not.toHaveBeenCalled();
    await act$(() => editor.commands.undo()); // the other device's line is not this one's to take back
    expect(el.querySelector(".ProseMirror")!.textContent).toBe("Shoppingbread");
    await act$(() => editor.commands.insertContentAt(editor.state.doc.content.size, para("eggs")));
    await savedDraft(handle);
    const [, opts] = vi.mocked(deps.saveNote).mock.calls[0];
    expect(opts).toMatchObject({ expectedDoc: at(2, "Shopping", "bread").doc });
    await act(async () => root.unmount());
    el.remove();
  });

  it("keeps a block it doesn't know, shows its words, and saves it unchanged", async () => {
    const later = { type: "linkCard", attrs: { to: "x" }, content: [{ type: "text", text: "Water the hose" }] };
    const note = makeNote({ id: "n6", doc: { type: "doc", content: [para("Garden"), later] }, text: "Garden\nWater the hose" });
    const { el, handle, editor } = await open(note);
    expect(el.querySelector(".note-unknown")!.textContent).toContain("can’t be shown here");
    expect(el.querySelector(".note-unknown")!.textContent).toContain("Water the hose");
    await act$(() => editor.commands.insertContentAt(editor.state.doc.content.size, para("new")));
    expect((await savedDraft(handle)).doc).toMatchObject({ content: [{ type: "paragraph" }, later, { type: "paragraph" }] });
  });

  it("counts the words it shows, also those that came back from a kept copy", async () => {
    localStorage.setItem("reader:unsaved-note:n9", JSON.stringify({ doc: { type: "doc", content: [para("six words are written down here")] }, text: "six words are written down here", quotes: [], at: 5 }));
    const counted = vi.fn();
    await render(<div className="ui"><NotesEditor note={makeNote({ id: "n9", updatedAt: 1, text: "six" })} onWords={counted} /></div>);
    expect(counted).toHaveBeenLastCalledWith(6);
  });

  it("keeps the cursor in its line when another tab adds a line above it", async () => {
    const handle = createRef<NotesEditorHandle>();
    const el = document.body.appendChild(document.createElement("div")), root = createRoot(el);
    const rerender = async (ui: React.ReactNode) => { await act(async () => root.render(ui)); await flush(); };
    await rerender(shown(at(1, "Garden", "three four", "last line"), handle));
    const editor = (el.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor;
    const typed = async (words: string) => { await act$(() => editor.commands.insertContent(words)); await savedDraft(handle); return editor.getText({ blockSeparator: " / " }); };
    await act$(() => editor.commands.setTextSelection(14)); // after "three"
    await rerender(shown(at(2, "Garden plan", "bread and milk", "three four", "last line"), handle));
    expect(await typed("AND")).toBe("Garden plan / bread and milk / threeAND four / last line");
    // Changes above and below at once, as a device that was away brings them.
    vi.mocked(deps.saveNote).mockClear();
    await rerender(shown(at(Date.now(), "Garden", "bread and milk", "threeAND four", "last line", "eggs"), handle));
    expect(deps.saveNote).not.toHaveBeenCalled();
    expect(await typed("!")).toBe("Garden / bread and milk / threeAND! four / last line / eggs");
    await act(async () => root.unmount());
    el.remove();
  });

  describe("a change from elsewhere inside blocks shows exactly what is stored", () => {
    const p = (t: string) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] });
    const D = (...content: object[]) => ({ type: "doc", content });
    const table = (...rows: string[][]) => ({ type: "table", content: rows.map((r, i) => ({ type: "tableRow", content: r.map((c) => ({ type: i ? "tableCell" : "tableHeader", content: [p(c)] })) })) });
    const fold = (title: string, body: string) => ({ type: "collapsible", attrs: { open: true }, content: [{ type: "collapsibleSummary", content: [{ type: "text", text: title }] }, { type: "collapsibleContent", content: [p(body)] }] });
    /** One open editor that is handed one stored version after another. */
    async function follow(first: object) {
      const el = document.body.appendChild(document.createElement("div")), root = createRoot(el);
      const handle = createRef<NotesEditorHandle>();
      let t = Date.now();
      const put = async (doc: object) => { await act(async () => root.render(<NotesEditor note={makeNote({ id: "n5", doc, text: "x", updatedAt: (t += 60_000) })} handle={handle} />)); };
      await put(first);
      const editor = (el.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor;
      const stored = (doc: object) => createDocument(shelve(doc, editor.schema) as never, editor.schema);
      return { editor, handle, put, stored, close: async () => { await act(async () => root.unmount()); el.remove(); } };
    }

    it.each([
      ["two cells of a table", D(p("Plan"), table(["Day", "Do"], ["Mon", "milk"]), p("end")), D(p("Plan"), table(["Day", "Do"], ["Monday", "bread"]), p("end"))],
      ["a section's body and the line below it", D(p("Plan"), fold("Shop", "milk"), p("end")), D(p("Plan"), fold("Shop", "bread"), p("end now"))],
    ])("%s", async (_name, before, after) => {
      const note = await follow(before);
      await note.put(after);
      expect(note.editor.state.doc.toJSON()).toEqual(note.stored(after).toJSON());
      await note.close();
    });

    const list = (...items: string[]) => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [p(t)] })) });
    it.each([
      ["list", (x: string, y: string) => list(x, "eggs", y)],
      ["table", (x: string, y: string) => table(["What", "Where"], [x, y])],
      ["section", (x: string, y: string) => ({ ...fold("Shop", x), content: [{ type: "collapsibleSummary", content: [{ type: "text", text: "Shop" }] }, { type: "collapsibleContent", content: [p(x), p(y)] }] })],
    ])("Undo takes back one’s own words, and only those, in the same %s", async (_name, block) => {
      const note = await follow(D(p("Plan"), block("milk", "tea"), p("end")));
      let end = 0;
      note.editor.state.doc.descendants((n, at) => { if (n.isText && n.text === "milk") end = at + 4; });
      await act$(() => note.editor.commands.setTextSelection(end));
      await act$(() => note.editor.commands.insertContent(" and bread"));
      await savedDraft(note.handle);
      await note.put(D(p("Plan"), block("milk and bread", "tea bags"), p("end")));
      await act$(() => note.editor.commands.undo());
      const after = note.stored(D(p("Plan"), block("milk", "tea bags"), p("end")));
      expect(note.editor.state.doc.toJSON()).toEqual(after.toJSON());
      expect(note.editor.state.selection.from).toBe(end);
      await note.close();
    });

    it("after many random changes, with the cursor anywhere", async () => {
      let seed = 1;
      const rand = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
      const some = <T,>(f: () => T) => Array.from({ length: 1 + rand(3) }, f);
      const word = () => p(["", "a", "ab", "milk", "bread"][rand(5)]);
      const block = (depth = 0): any => {
        const k = rand(depth > 1 ? 1 : 6);
        if (k === 0) return word();
        if (k === 1) return { type: "bulletList", content: some(() => ({ type: "listItem", content: [word()] })) };
        if (k === 2) return { type: "blockquote", content: some(() => block(depth + 1)) };
        if (k === 3) { const columns = 1 + rand(3); return { type: "table", content: some(() => ({ type: "tableRow", content: Array.from({ length: columns }, () => ({ type: "tableCell", content: [word()] })) })) }; }
        if (k === 4) return { type: "collapsible", attrs: { open: true }, content: [{ type: "collapsibleSummary" }, { type: "collapsibleContent", content: some(() => block(depth + 1)) }] };
        return { type: "quoteCard", attrs: { text: "q" + rand(3), highlightId: "h" + rand(3) } };
      };
      /** Changes up to three places: words anywhere inside, or a whole block added or taken away. */
      const change = (doc: any) => {
        const next = structuredClone(doc);
        for (let i = rand(3); i >= 0; i--) {
          const lines: any[] = [];
          const walk = (n: any) => { if (n.type === "paragraph") lines.push(n); n.content?.forEach(walk); };
          walk(next);
          const k = rand(4);
          if (k < 2 && lines.length) lines[rand(lines.length)].content = word().content;
          else if (k === 2 && next.content.length > 1) next.content.splice(rand(next.content.length), 1);
          else next.content.splice(rand(next.content.length + 1), 0, block());
        }
        if (next.content.at(-1).type !== "paragraph") next.content.push(word()); // as the editor keeps it
        return next;
      };
      let doc: any = D(block(), block(), word());
      const note = await follow(doc);
      for (let i = 0; i < 150; i++) {
        doc = change(doc);
        const { state, view } = note.editor;
        view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(rand(state.doc.content.size + 1)))));
        await note.put(doc);
        expect(note.editor.state.doc.toJSON(), `change ${i}`).toEqual(note.stored(doc).toJSON());
      }
      await note.close();
    }, 20_000);
  });

  it("takes the cursor in the same moment, so that no key falls through to the page", async () => {
    const { el, handle, editor } = await open();
    act(() => {
      handle.current!.insertBlocks([], { focus: true });
      expect(document.activeElement).toBe(editor.view.dom); // before anything is awaited
    });
    expect(el.contains(document.activeElement)).toBe(true);
  });

  it("leaves a kept copy whose words are not stored when the note is opened", async () => {
    localStorage.setItem("reader:unsaved-note:n5", JSON.stringify({ doc: { type: "doc", content: [para("Garden"), para("beans")] }, text: "Garden\nbeans", quotes: [], at: 5 }));
    await render(shown(at(6, "Garden", "peas"), createRef<NotesEditorHandle>()));
    expect(localStorage.getItem("reader:unsaved-note:n5")).toContain("beans");
    localStorage.clear();
  });

  it("goes on in the recovered note in the same editor, with the cursor where it was", async () => {
    const moved = vi.fn();
    vi.mocked(deps.saveNote).mockImplementation(async (d) => makeNote({ ...(d as object), id: "other", title: "Recovered: Garden", updatedAt: 3 }));
    const h = createRef<NotesEditorHandle>();
    const el = document.body.appendChild(document.createElement("div")), root = createRoot(el);
    const rerender = async (note: ReturnType<typeof makeNote>) => { await act(async () => root.render(<div className="ui"><NotesEditor note={note} onMoved={moved} handle={h} /></div>)); await flush(); };
    await rerender(at(1, "Garden", "first", "last"));
    const editor = (el.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor;
    await act$(() => { editor.commands.setTextSelection(14); editor.commands.insertContent(" peas"); }); // the end of the second line
    await savedDraft(h);
    expect(moved).toHaveBeenCalledWith(expect.objectContaining({ id: "other" }));
    await rerender(moved.mock.calls[0][0]);
    expect((el.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor).toBe(editor);
    expect(el.querySelector(".warn-note a")).toBeNull();
    await act$(() => editor.commands.insertContent(" and hose"));
    expect(editor.getText({ blockSeparator: " / " })).toBe("Garden / first peas and hose / last");
    expect(await savedDraft(h)).toMatchObject({ id: "other", title: "Recovered: Garden" });
    await act(async () => root.unmount());
    el.remove();
  });

  it("stores a new note with its first words, not after a pause", async () => {
    const { editor } = await open(makeNote({ id: "n8", updatedAt: 0, doc: { type: "doc", content: [{ type: "paragraph" }] }, text: "" }));
    await act$(() => editor.commands.insertContent("C"));
    expect(deps.saveNote).toHaveBeenCalledTimes(1);
  });
});

describe("an AI answer never takes away what it wasn't given and gave back", () => {
  const t = (text: string, marks?: object[]) => ({ type: "text", text, ...(marks ? { marks } : {}) });
  const p = (...content: object[]) => ({ type: "paragraph", content });
  const item = (...content: object[]) => ({ type: "listItem", content: [p(...content)] });
  const card = { type: "quoteCard", attrs: { docId: "d1", highlightId: "h1", color: "mint", text: "Quoted words", note: "my remark", title: "A book" } };
  const rich = { type: "doc", content: [
    { type: "heading", attrs: { level: 2 }, content: [t("Why I read slowly")] },
    p(t("I has "), t("three", [{ type: "bold" }]), t(" reasons, see "), t("this page", [{ type: "link", attrs: { href: "https://example.com/" } }]), t(".")),
    { type: "bulletList", content: [item(t("Focus are hard")), item(t("Words is long"))] },
    { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p(t("Buy a lamp"))] }] },
    card,
    p(t("The end")),
  ] };
  /** An AI that corrects exactly what it was sent. */
  const corrects = () => vi.mocked(deps.askAi).mockImplementation((async (req: { context: { text: string }[] }) => ({ text: req.context[0].text.replace("I has", "I have").replace("are hard", "is hard"), sources: [], engine: "openai", modelName: "M" })) as never);
  const sent = () => (vi.mocked(deps.askAi).mock.calls[0][0] as unknown as { context: { text: string }[] }).context;
  async function run(el: Element, label: string) {
    await click(el.querySelector('button[aria-label="AI"]'));
    await click(byText(el.querySelector('[role="toolbar"][aria-label="AI"]')!, "button", label));
    return el.querySelector(".note-ai-card")!;
  }
  const openRich = (doc: object = rich) => open(makeNote({ id: "n7", doc, text: "Why I read slowly" }));

  it("keeps headings, bold, links, lists, ticks and quote cards through a rewrite, in one step of Undo", async () => {
    corrects();
    const { el, handle, editor } = await openRich();
    const before = md(handle);
    await act$(() => editor.commands.selectAll());
    const made = await run(el, "Fix grammar");
    expect(sent()).toHaveLength(1);
    expect(sent()[0].text).toContain("**three**");
    expect(sent()[0].text).not.toMatch(/Quoted words|my remark|A book/);
    await click(byText(made, "button", "Replace"));
    expect(md(handle)).toBe(before.replace("I has", "I have").replace("are hard", "is hard"));
    expect(deps.keepNoteVersion).toHaveBeenCalledWith("n7");
    await act$(() => editor.commands.undo());
    expect(md(handle)).toBe(before);
  });

  // Shopping > Fruit (Apples, Pears), Bread > The end
  const nested = (() => {
    const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
    const li = (text: string, ...more: object[]) => ({ type: "listItem", content: [p(text), ...more] });
    const ul = (...content: object[]) => ({ type: "bulletList", content });
    return { type: "doc", content: [p("Shopping"), ul(li("Fruit", ul(li("Apples are red"), li("Pears"))), li("Bread")), p("The end")] };
  })();
  async function pick(editor: Editor, first: string, last: string) {
    let from = 0, to = 0;
    editor.state.doc.descendants((n, pos) => {
      if (n.text?.includes(first) && !from) from = pos + n.text.indexOf(first);
      if (n.text?.includes(last)) to = pos + n.text.indexOf(last) + last.length;
    });
    await act$(() => editor.commands.setTextSelection({ from, to }));
  }

  it.each([["Apples", "Pears"], ["ples", "Pea"]])("leaves a nested list as it was when an unchanged answer replaces %s to %s", async (first, last) => {
    corrects();
    const { el, handle, editor } = await openRich(nested);
    const before = md(handle);
    await pick(editor, first, last);
    await click(byText(await run(el, "Fix grammar"), "button", "Replace"));
    expect(sent()[0].text.startsWith(`- ${first}`)).toBe(true);
    expect(md(handle)).toBe(before);
  });

  it.each([["Pears", "Bread"], ["Pears", "The end"]])("offers only Insert from an inner list to further out (%s to %s)", async (first, last) => {
    corrects();
    const { el, editor } = await openRich(nested);
    await pick(editor, first, last);
    const made = await run(el, "Fix grammar");
    expect(byText(made, "button", "Replace")).toBeNull();
    expect(byText(made, "button", "Insert")).not.toBeNull();
    expect(made.textContent).toContain("would lose some of your layout");
  });

  it("sends nothing of a heading that names a kept-away item, selected alone or in part", async () => {
    vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d1", noAi: true }]);
    const quote = { type: "quoteCard", attrs: { docId: "d1", highlightId: "h1", color: "mint", text: "Quoted", note: "", title: "Why attention wanders" } };
    const note = { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Notes on Why attention wanders" }] }, quote, { type: "paragraph", content: [{ type: "text", text: "My own thought." }] }] };
    const { el, editor } = await openRich(note);
    for (const [first, last] of [["Notes", "wanders"], ["attention", "wanders"]]) {
      await pick(editor, first, last);
      const made = await run(el, "Clearer");
      expect(made.querySelector("[role=alert]")?.textContent).toBe("What you keep away from AI was left out.");
      await click(byText(made, "button", "Discard"));
    }
    expect(deps.askAi).not.toHaveBeenCalled();
    vi.mocked(deps.docLocks).mockResolvedValue([]);
  });

  it("replaces part of a list without joining or splitting its lines", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "- is hard\n- Words are long", sources: [], engine: "openai", modelName: "M" });
    const { el, handle, editor } = await openRich();
    let from = 0, to = 0;
    editor.state.doc.descendants((n, pos) => {
      if (n.text?.startsWith("Focus")) from = pos + "Focus ".length;
      if (n.text?.startsWith("Words")) to = pos + n.text.length;
    });
    await act$(() => editor.commands.setTextSelection({ from, to }));
    await click(byText(await run(el, "Fix grammar"), "button", "Replace"));
    expect(md(handle)).toContain("- Focus is hard\n- Words are long\n\n- [x] Buy a lamp");
  });

  it("offers no Replace when the answer was cut short or stopped", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "first", sources: [], engine: "openai", modelName: "M", incomplete: true } as never);
    const { el, editor } = await open();
    await act$(() => editor.commands.selectAll());
    let made = await run(el, "Shorter");
    expect(byText(made, "button", "Replace")).toBeNull();
    expect(made.textContent).toContain("can’t replace your words");
    await click(byText(made, "button", "Discard"));
    vi.mocked(deps.askAi).mockImplementation((async (req: { signal: AbortSignal }, on?: (s: string) => void) => {
      on?.("first");
      return new Promise((_, no) => req.signal.addEventListener("abort", () => no(new DOMException("stop", "AbortError"))));
    }) as never);
    made = await run(el, "Shorter");
    await click(byText(made, "button", "Stop"));
    expect(byText(el.querySelector(".note-ai-card")!, "button", "Replace")).toBeNull();
    expect(byText(el.querySelector(".note-ai-card")!, "button", "Insert")).not.toBeNull();
  });

  it("puts the answer below when the selected text changed meanwhile", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "Better words", sources: [], engine: "openai", modelName: "M" });
    const { el, handle, editor } = await open();
    const start = editor.state.doc.child(0).nodeSize + 1;
    await act$(() => editor.commands.setTextSelection({ from: start, to: start + 11 }));
    const made = await run(el, "Clearer");
    await act$(() => editor.commands.insertContentAt(start + 5, " new"));
    await click(byText(made, "button", "Replace"));
    expect(md(handle)).toContain("first new words\n\nBetter words\n\n*Written by AI");
  });

  it("outlines highlights without the names linked in their notes that are kept away", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "- point", sources: [], engine: "openai", modelName: "M" });
    vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d2", noAi: true }]);
    vi.mocked(deps.docPlaces).mockResolvedValue([{ id: "d2", title: "My diagnosis letter" }] as never);
    vi.mocked(deps.listHighlights).mockResolvedValue([hl({ note: "compare with [[My diagnosis letter]]" })]);
    const { el } = await open(makeNote({ id: "n7", docId: "d1", doc, text: "Plan\nfirst words" }));
    await run(el, "Outline from my highlights");
    expect(JSON.stringify(sent())).toContain("compare with (a link)");
    expect(JSON.stringify(sent())).not.toContain("diagnosis");
    vi.mocked(deps.docLocks).mockResolvedValue([]);
    vi.mocked(deps.docPlaces).mockResolvedValue([]);
    vi.mocked(deps.listHighlights).mockResolvedValue([]);
  });

  it("outlines highlights without the lines of their notes that name a kept-away item, and asks no more once one does", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "- point", sources: [], engine: "openai", modelName: "M" });
    vi.mocked(deps.docPlaces).mockResolvedValue([{ id: "d2", title: "My diagnosis letter" }] as never);
    vi.mocked(deps.listHighlights).mockResolvedValue([hl({ note: "as in My diagnosis letter\nsleep early" })]);
    const { el } = await open(makeNote({ id: "n7", docId: "d1", doc, text: "Plan\nfirst words" }));
    vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d2", noAi: true }]);
    let made = await run(el, "Outline from my highlights");
    expect(JSON.stringify(sent())).toContain("sleep early");
    expect(JSON.stringify(sent())).not.toContain("diagnosis");
    await click(byText(made, "button", "Discard"));
    vi.mocked(deps.askAi).mockClear();
    vi.mocked(deps.docLocks).mockResolvedValue([]);
    made = await run(el, "Outline from my highlights");
    vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d2", noAi: true }]);
    await click(byText(made, "button", "Deeper"));
    expect(deps.askAi).toHaveBeenCalledTimes(1);
    vi.mocked(deps.docLocks).mockResolvedValue([]);
    vi.mocked(deps.docPlaces).mockResolvedValue([]);
    vi.mocked(deps.listHighlights).mockResolvedValue([]);
  });

  it("sends nothing of code selected in a block that names a kept-away item", async () => {
    vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d2", noAi: true }]);
    vi.mocked(deps.docPlaces).mockResolvedValue([{ id: "d2", title: "My diagnosis letter" }] as never);
    const { el, editor } = await openRich({ type: "doc", content: [{ type: "codeBlock", attrs: { language: null }, content: [t("see My diagnosis letter")] }] });
    await act$(() => editor.commands.setTextSelection({ from: 1, to: 24 }));
    const made = await run(el, "Clearer");
    expect(made.querySelector("[role=alert]")?.textContent).toBe("What you keep away from AI was left out.");
    expect(deps.askAi).not.toHaveBeenCalled();
    vi.mocked(deps.docLocks).mockResolvedValue([]);
    vi.mocked(deps.docPlaces).mockResolvedValue([]);
  });

  it("asks nothing again once something that went along is kept away", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "- point", sources: [], engine: "openai", modelName: "M" });
    const { el } = await openRich();
    const made = await run(el, "Key points");
    expect(JSON.stringify(sent())).toContain("Quoted words");
    vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d1", noAi: true }]);
    await click(byText(made, "button", "Deeper"));
    expect(deps.askAi).toHaveBeenCalledTimes(1);
    expect(el.querySelector(".note-ai-card [role=alert]")?.textContent).toContain("keep away from AI since");
  });

  it("asks nothing again either when only a heading went, and what it names is kept away since", async () => {
    vi.mocked(deps.askAi).mockResolvedValue({ text: "Better", sources: [], engine: "openai", modelName: "M" });
    vi.mocked(deps.docLocks).mockResolvedValue([]);
    const { el, editor } = await open(makeNote({ id: "n7", text: "x", doc: { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [t("Notes on A book")] }, card, p(t("The end"))] } }));
    await act$(() => editor.commands.setTextSelection({ from: 1, to: 16 }));
    const made = await run(el, "Clearer");
    expect(JSON.stringify(sent())).toContain("Notes on A book");
    vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d1", noAi: true }]);
    await click(byText(made, "button", "Deeper"));
    expect(deps.askAi).toHaveBeenCalledTimes(1);
    expect(el.querySelector(".note-ai-card [role=alert]")?.textContent).toContain("keep away from AI since");
  });
});
