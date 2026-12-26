// @vitest-environment jsdom
// The notepad's editor is a big part of its own. It comes when it is needed, and what was meant for it isn't lost on the way.
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Doc, Highlight, Note } from "../lib/types";
import type { NotepadApi } from "./NotepadTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DOC = { id: "d1", title: "On rest" } as Doc, MARK = { id: "h1", docId: "d1", text: "sleep", start: 3 } as Highlight;
const ed = { insertQuote: vi.fn(), insertHighlights: vi.fn(), insertMarkdown: vi.fn(), flush: vi.fn(async () => {}) };

let root: Root, box: HTMLElement, asked: number, gone: boolean;
const said = vi.fn(), pad = createRef<NotepadApi>();
let show: (shown: boolean) => Promise<void>;
const settle = () => act(async () => { await vi.dynamicImportSettled(); await new Promise((r) => setTimeout(r, 0)); });

beforeEach(async () => {
  vi.resetModules();
  asked = 0; gone = false;
  Object.values(ed).forEach((f) => f.mockClear());
  said.mockClear();
  vi.doMock("../lib/repo", () => ({ getArticleNote: async () => undefined, newArticleNote: (docId: string) => ({ id: "n1", docId }) as Note }));
  vi.doMock("../ui/SaveFailed", () => ({ SaveFailed: () => null }));
  vi.doMock("../ui/NotesEditor", async () => {
    asked++;
    if (gone) throw new TypeError("Failed to fetch dynamically imported module");
    const { useImperativeHandle } = await import("react");
    return { NotesEditor: (p: { handle?: React.Ref<unknown> }) => { useImperativeHandle(p.handle, () => ed, []); return <div className="fake-editor" />; } };
  });
  const { NotepadTab } = await import("./NotepadTab");
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  show = async (shown) => {
    await act(async () => root.render(<NotepadTab ref={pad} doc={DOC} highlights={[MARK]} shown={shown} toast={said} />));
    await settle();
  };
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.doUnmock("../ui/NotesEditor"); });

it("doesn't load the editor until the notepad is looked at", async () => {
  await show(false);
  expect(asked).toBe(0);
  expect(box.querySelector(".fake-editor")).toBeNull();
  await show(true);
  expect(asked).toBe(1);
  expect(box.querySelector(".fake-editor")).toBeTruthy();
  await show(false);
  await show(true);
  expect(asked).toBe(1);
});

it("fetches the editor for something that is put into the notepad, also when nobody looks at it", async () => {
  await show(false);
  const done = Promise.all([pad.current!.clip("**A thought**"), pad.current!.quote(MARK)]);
  await settle();
  await done;
  expect(ed.insertMarkdown).toHaveBeenCalledWith("**A thought**");
  expect(ed.insertQuote).toHaveBeenCalledWith(MARK, { title: "On rest", docId: "d1" });
  expect(asked).toBe(1);
});

it("says so when the editor can't be loaded, tells who is waiting, and tries again", async () => {
  gone = true;
  await show(false);
  const refused = expect(pad.current!.clip("lost?")).rejects.toThrow("The notepad couldn’t be loaded.");
  await settle();
  await refused;
  await show(true);
  expect(box.querySelector('[role="alert"]')!.textContent).toContain("What you wrote is safe.");
  gone = false;
  await act(async () => box.querySelector<HTMLButtonElement>("[role=alert] button")!.click());
  await settle();
  expect(box.querySelector(".fake-editor")).toBeTruthy();
  expect(ed.insertMarkdown).not.toHaveBeenCalled(); // its caller was told, and will ask again
});
