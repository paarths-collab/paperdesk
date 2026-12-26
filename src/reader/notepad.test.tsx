// @vitest-environment jsdom
// The notepad's editor is a big part of its own. It comes when it is needed, and nothing that is meant for the notepad waits for it or gets lost on the way.
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { docToMarkdown, type PMNode } from "../lib/notesMarkdown";
import type { Doc, Highlight, Note } from "../lib/types";
import type { NotepadApi } from "./NotepadTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DOC = { id: "d1", title: "On rest" } as Doc, MARK = { id: "h1", docId: "d1", text: "Sleep well", note: "", color: "yellow", start: 3 } as Highlight;
/** The editor's stand-in: `opened` is the note it was given, `added` what was put into it. */
const ed = { opened: [] as string[], added: [] as string[], focused: false, insertBlocks(nodes: PMNode[], o?: { focus?: boolean }) { if (nodes.length) ed.added.push(said(nodes)); ed.focused ||= !!o?.focus; }, flush: vi.fn(async () => {}) };
const said = (nodes: PMNode[]) => docToMarkdown({ type: "doc", content: nodes }).trim();

let root: Root, box: HTMLElement, note: Note | undefined, arrive: () => void, gone: boolean, full: boolean;
const toast = vi.fn(), pad = createRef<NotepadApi>(), saveNote = vi.fn();
let show: (shown: boolean) => Promise<void>;
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
const written = () => (note ? docToMarkdown(note.doc).trim() : "");
const early = () => box.querySelector("textarea");
async function write(words: string) {
  const el = early()!;
  await act(async () => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, words);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  vi.resetModules();
  Object.assign(ed, { opened: [], added: [], focused: false });
  note = undefined; gone = full = false;
  const here = new Promise<void>((done) => { arrive = done; });
  toast.mockClear();
  saveNote.mockReset().mockImplementation(async (draft: Note, o: { expectedDoc: unknown }) => {
    if (full) throw new Error("no room");
    expect(o.expectedDoc).toEqual(note?.doc);
    return (note = { ...draft });
  });
  vi.doMock("../lib/repo", () => ({ getArticleNote: async () => note, newArticleNote: (docId: string) => ({ id: "n1", docId, text: "" }) as Note, saveNote }));
  vi.doMock("../ui/SaveFailed", () => ({ SaveFailed: () => null }));
  vi.doMock("../ui/NotesEditor", async () => {
    await here;
    if (gone) throw new TypeError("Failed to fetch dynamically imported module");
    const { useImperativeHandle } = await import("react");
    return { NotesEditor: (p: { note: Note; handle?: React.Ref<unknown> }) => { useImperativeHandle(p.handle, () => { ed.opened.push(p.note.doc ? docToMarkdown(p.note.doc).trim() : ""); return ed; }, []); return <div className="fake-editor" />; } };
  });
  const { NotepadTab } = await import("./NotepadTab");
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  show = async (shown) => {
    await act(async () => root.render(<NotepadTab ref={pad} doc={DOC} highlights={[MARK]} shown={shown} toast={toast} />));
    await settle();
  };
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.doUnmock("../ui/NotesEditor"); });

it("opens the editor when the notepad is looked at, not before", async () => {
  arrive();
  await show(false);
  expect(box.querySelector(".fake-editor")).toBeNull();
  expect(early()!.placeholder).toContain("Start writing…");
  await show(true);
  expect(box.querySelector(".fake-editor")).toBeTruthy();
  expect([ed.opened, ed.added, ed.focused]).toEqual([[""], [], false]);
  expect(saveNote).not.toHaveBeenCalled(); // nothing typed: nothing stored
});

it("stores what is put into it without the editor, one after the other", async () => {
  await show(false);
  await act(async () => { await Promise.all([pad.current!.clip("**A thought**"), pad.current!.quote(MARK)]); });
  expect(written()).toMatch(/^\*\*A thought\*\*\n\n> Sleep well/);
  expect(note).toMatchObject({ docId: "d1", title: "A thought", quotes: ["h1"] });
  expect(ed.opened).toEqual([]);
  arrive();
  await show(true);
  expect(ed.opened).toEqual([written()]); // it starts with them in it
  await act(async () => { await pad.current!.clip("More"); });
  expect(ed.added).toEqual(["More"]); // from now on the editor does it
  expect(saveNote).toHaveBeenCalledTimes(2);
});

it("takes along what is typed before the editor is there, and one can go on writing", async () => {
  await show(true);
  expect(box.querySelector(".rp-np-status")!.textContent).toBe("Opening your notepad…");
  await write("Look for this\nlater");
  arrive();
  await settle();
  expect(early()).toBeNull();
  expect([ed.added, ed.focused]).toEqual([["Look for this\n\nlater"], true]);
  expect(saveNote).not.toHaveBeenCalled(); // the editor saves it
});

it("waits for the end of a word that is still being put together", async () => {
  await show(true);
  await write("नम");
  const say = (what: string) => act(async () => { early()!.dispatchEvent(new CompositionEvent(what, { bubbles: true })); });
  await say("compositionstart");
  arrive();
  await settle();
  expect(early()).toBeTruthy();
  await write("नमस्ते");
  await say("compositionend");
  expect([early(), ed.added]).toEqual([null, ["नमस्ते"]]);
});

it("keeps the words of someone who leaves before the editor is there", async () => {
  await show(true);
  await write("Don’t forget");
  await act(async () => root.unmount());
  await settle();
  expect(written()).toBe("Don’t forget");
  root = createRoot(box);
});

it("keeps the words when the editor can't be loaded, says so, and tries again", async () => {
  note = { id: "n1", docId: "d1", text: "Before", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Before" }] }, { type: "paragraph" }] } } as unknown as Note;
  gone = true;
  await show(true);
  await write("Typed meanwhile");
  arrive();
  await settle();
  expect(box.querySelector('[role="alert"]')!.textContent).toContain("What you wrote is safe");
  expect(document.activeElement).toBe(early()); // one can go on writing
  await act(async () => { await pad.current!.clip("Clipped"); });
  expect(written()).toBe("Before\n\nClipped");
  await show(false); // closed: the words are stored without the editor
  expect(written()).toBe("Before\n\nClipped\n\nTyped meanwhile");
  expect(early()!.value).toBe("");
  await show(true);
  await write("And more");
  gone = false;
  await act(async () => box.querySelector<HTMLButtonElement>("[role=alert] button")!.click());
  await settle();
  expect([ed.opened, ed.added]).toEqual([[written()], ["And more"]]);
});

it("tells whoever asked when it can't be stored, and goes on with the next", async () => {
  await show(false);
  full = true;
  const lost = expect(pad.current!.clip("lost?")).rejects.toThrow("no room");
  await settle();
  await lost;
  full = false;
  await act(async () => { await pad.current!.clip("kept"); });
  expect(written()).toBe("kept");
});
