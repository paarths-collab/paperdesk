// @vitest-environment jsdom
// The notepad's editor is a big part of its own. It comes when it is needed, and nothing that is meant for the notepad waits for it or gets lost on the way.
import "fake-indexeddb/auto";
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
const settle = () => act(async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 2)); });
const docOf = (...lines: string[]) => ({ type: "doc", content: lines.map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })) });
const written = () => (note ? docToMarkdown(note.doc).trim() : "");
const waiting = () => box.querySelector("textarea");
const press = (name: string) => act(async () => [...box.querySelectorAll<HTMLButtonElement>("[role=alert] button")].find((x) => x.textContent === name)!.click());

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
  vi.doMock("../lib/repo", () => ({ getArticleNote: async () => note, getNote: async (id: string) => (note?.id === id ? note : undefined), newArticleNote: (docId: string) => ({ id: "n1", docId, text: "" }) as Note, saveNote }));
  localStorage.clear();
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

it("opens the editor at once when the notepad is looked at", async () => {
  arrive();
  await show(false);
  expect(box.querySelector(".fake-editor")).toBeNull();
  await show(true);
  expect(box.querySelector(".fake-editor")).toBeTruthy();
  expect([ed.opened, ed.added, ed.focused]).toEqual([[""], [], false]);
  expect(saveNote).not.toHaveBeenCalled(); // nothing typed: nothing stored
});

it("fetches the editor in an idle moment, before anyone looks", async () => {
  let idle = () => {};
  vi.stubGlobal("requestIdleCallback", (run: () => void) => { idle = run; return 1; });
  vi.stubGlobal("cancelIdleCallback", () => {});
  arrive();
  await show(false);
  await act(async () => idle());
  await settle();
  expect(box.querySelector(".fake-editor")).toBeTruthy();
  vi.unstubAllGlobals();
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

it("holds the cursor while the editor is on its way, and hands it over", async () => {
  await show(true);
  const place = waiting()!;
  expect([place.placeholder, place.readOnly]).toEqual(["Opening your notepad…", true]);
  await act(async () => place.focus());
  await act(async () => place.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))); // only the window lost the focus
  arrive();
  await settle();
  expect([waiting(), ed.added, ed.focused]).toEqual([null, [], true]);
});

it("doesn't take the cursor from someone who is reading", async () => {
  await show(true);
  await act(async () => { waiting()!.focus(); waiting()!.blur(); });
  arrive();
  await settle();
  expect(ed.focused).toBe(false);
});

it("starts from the words that were kept aside, and lets the copy go only once they are stored", async () => {
  note = { id: "n1", docId: "d1", title: "Before", text: "Before", updatedAt: 1, doc: docOf("Before") } as unknown as Note;
  localStorage.setItem("reader:unsaved-note:n1", JSON.stringify({ doc: docOf("Before", "Written last night"), text: "Before\nWritten last night", quotes: [], at: 5 }));
  await show(false);
  full = true;
  await act(async () => { await pad.current!.clip("Milk").catch(() => {}); });
  expect(localStorage.getItem("reader:unsaved-note:n1")).not.toBeNull();
  full = false;
  await act(async () => { await pad.current!.quote(MARK); });
  expect(written()).toMatch(/^Before\n\nWritten last night\n\n> Sleep well/);
  expect(localStorage.getItem("reader:unsaved-note:n1")).toBeNull();
});

it("lets the notepad that replaces it (a phone turned round) wait for what is still being stored", async () => {
  let land!: () => void;
  saveNote.mockImplementationOnce((draft: Note) => new Promise((done) => { land = () => done((note = { ...draft, updatedAt: 2 })); }));
  await show(false);
  let stored!: Promise<void>;
  await act(async () => { stored = pad.current!.quote(MARK); });
  await settle();
  await act(async () => root.unmount());
  root = createRoot(box);
  arrive();
  await show(true);
  expect(ed.opened).toEqual([]);
  await act(async () => { land(); await stored; });
  await settle();
  expect(ed.opened).toEqual([written()]);
});

it("says so when the editor can't be loaded, goes on taking quotes, and offers a reload once trying again didn't help", async () => {
  note = { id: "n1", docId: "d1", text: "Before", doc: docOf("Before") } as unknown as Note;
  gone = true;
  await show(true);
  arrive();
  await settle();
  const said = () => box.querySelector('[role="alert"]')!.textContent;
  expect(said()).toContain("What’s in it is safe");
  expect([waiting(), said()!.includes("reload")]).toEqual([null, false]);
  await act(async () => { await pad.current!.clip("Clipped"); });
  expect(written()).toBe("Before\n\nClipped");
  const asks = () => [...box.querySelectorAll("button")].find((b) => b.textContent === "Try again")!;
  asks().focus();
  await press("Try again");
  await settle();
  expect(said()).toContain("or reload the page");
  expect(document.activeElement).toBe(asks()); // not the page, where letters are commands
  gone = false;
  await press("Try again");
  await settle();
  expect([ed.opened, ed.focused]).toEqual([[written()], true]); // the cursor went along, not to the page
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
