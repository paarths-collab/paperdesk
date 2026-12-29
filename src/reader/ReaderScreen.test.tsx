// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Doc, Highlight, Note, Settings } from "../lib/types";
import { installDomStubs, installHighlightAPI, removeHighlightAPI, settle } from "./test-env";
import { defaultLayouts } from "./layouts";

// ── Mocks for the other parts (repo, useLive, sanitize) ──
const repo = vi.hoisted(() => ({
  getDoc: vi.fn(),
  listHighlights: vi.fn(),
  listWords: vi.fn(),
  getSettings: vi.fn(),
  setSettings: vi.fn(),
  getPosition: vi.fn(),
  setPosition: vi.fn(),
  putHighlight: vi.fn(),
  removeHighlight: vi.fn(),
  updateDoc: vi.fn(),
  quotedHighlightIds: vi.fn(),
  getArticleNote: vi.fn(),
  newArticleNote: vi.fn(),
  getNote: vi.fn(),
  listNotes: vi.fn(),
  newNote: vi.fn(),
  saveNote: vi.fn(),
  searchAll: vi.fn(),
}));
vi.mock("../lib/repo", () => repo);
// The Notes editor (builder H) is replaced by a stand-in that exposes the same handle.
const editor = vi.hoisted(() => ({
  flush: vi.fn(async () => {}),
  current: vi.fn(() => ({ doc: { type: "doc", content: [] }, text: "", title: "", empty: true })),
  insertQuote: vi.fn(),
  insertHighlights: vi.fn(),
  insertMarkdown: vi.fn(),
  selectionText: vi.fn(() => ""),
}));
vi.mock("../ui/NotesEditor", async () => {
  const React = await import("react");
  return {
    NotesEditor(p: { note: { id: string; docId: string }; handle?: React.Ref<unknown> }) {
      React.useImperativeHandle(p.handle, () => editor, []);
      return React.createElement("div", { className: "fake-editor", "data-note": p.note.id, "data-doc": p.note.docId });
    },
  };
});
vi.mock("../ui/notesNodes", () => ({ quoteAttrs: (h: Highlight, s?: { title: string; docId: string }) => ({ highlightId: h.id, docId: s?.docId || h.docId, color: h.color, text: h.text, note: h.note, title: s?.title || "" }) }));
// AI (builder F): askAi and friends, coded to the contract.
const ai = vi.hoisted(() => {
  class AiError extends Error {
    code: string;
    constructor(code: string, message: string) { super(message); this.code = code; this.name = "AiError"; }
  }
  return {
    AiError,
    askAi: vi.fn(),
    copyForChatGpt: vi.fn(),
    engineName: (e: string) => ({ openai: "OpenAI key", codex: "Codex (your plan)", claude: "Claude (your plan)" } as Record<string, string>)[e] || e,
    useAiSettings: vi.fn(),
    useAiUsage: vi.fn(),
  };
});
vi.mock("../lib/ai", () => ai);
vi.mock("../lib/useLive", async () => {
  const React = await import("react");
  return {
    // Runs the query once per deps change (no live updates needed here).
    useLive<T>(query: () => Promise<T> | T, deps: unknown[], initial: T): T {
      const [v, setV] = React.useState<T>(initial);
      React.useEffect(() => {
        let on = true;
        Promise.resolve(query()).then((x) => { if (on) setV(x); });
        return () => { on = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return v;
    },
  };
});
const sanitize = vi.hoisted(() => vi.fn((html: string) => html.replace(/<script[\s\S]*?<\/script>/g, "")));
vi.mock("../lib/extract/index", () => ({ sanitizeArticle: sanitize }));

import { ReaderScreen, STABLE_MS } from "./ReaderScreen";

const SETTINGS: Settings = {
  mode: "light", size: 19, leading: "normal", width: "normal", justify: false, look: "auto",
  tones: { pocket: { light: "white", dark: "black", eyesafe: "amber" }, studio: { light: "paper", dark: "night", eyesafe: "ember" }, app: { light: "paper", dark: "night", eyesafe: "amber" } },
  font: { pocket: "sourceserif", studio: "literata" }, dim: 0, colors: ["yellow", "mint", "blue", "pink", "purple"], ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "" }, updatedAt: 0,
};
const DOC: Doc = {
  id: "d1", folderId: "", kind: "article", title: "The Long Way Through a Sentence", author: "Mara Ellison", siteName: "Sample", url: "https://example.com/a",
  sourceKey: "url:example.com/a", html: "<p>There is a small sound a pencil makes.</p><h2>Margins</h2><p>Scribes left notes.</p><script>alert(1)</script>",
  text: "", words: 400, leadImage: "", published: "", summary: "Why slow reading matters.", genre: "Reading & Writing", tags: ["essay"],
  userSet: {}, previewOnly: false, extractor: "test", addedAt: 1, openedAt: 0, progress: 0, done: false, updatedAt: 1, deleted: false,
};
const HL: Highlight = {
  id: "h1", docId: "d1", color: "mint", note: "", start: 11, end: 22, text: "small sound", prefix: "There is a ", suffix: " a pencil makes.",
  section: "Introduction", created: 1, updatedAt: 1, deleted: false,
};

const NOTE: Note = { id: "n1", title: "Reading list", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Reading list" }] }] }, text: "Reading list", pinned: false, docId: "", tags: [], quotes: [], created: 1, updatedAt: 1, deleted: false };
const PAD: Note = { ...NOTE, id: "pad", title: "Pad of another article", docId: "d9" };

let container: HTMLDivElement;
let root: Root | null = null;
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render(node: React.ReactNode) {
  await act(async () => { root = createRoot(container); root.render(node); });
  await act(async () => { await settle(); });
}
async function unmount() {
  await act(async () => { root?.unmount(); });
  root = null;
}
function setWidth(w: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
}
function setHeight(h: number) {
  Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
}
/** Resize and wait until the layout follows (it waits for a stable size). */
async function resize(w: number, h = window.innerHeight) {
  setWidth(w); setHeight(h);
  await act(async () => { window.dispatchEvent(new Event("resize")); await settle(STABLE_MS + 80); });
}
const tab = (name: string) => [...container.querySelectorAll<HTMLElement>(".rp-tablist [role=tab]")].find((b) => b.textContent?.startsWith(name)) ?? null;
const byText = (sel: string, text: string, root: ParentNode = container) => [...root.querySelectorAll<HTMLElement>(sel)].find((b) => b.textContent?.includes(text)) ?? null;
async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
/** Select words in the article's first paragraph. */
function select(text: string) {
  const p = container.querySelector(".article-body p")!.firstChild as Text;
  const i = p.data.indexOf(text);
  const r = document.createRange();
  r.setStart(p, i); r.setEnd(p, i + text.length);
  const sel = window.getSelection()!;
  sel.removeAllRanges(); sel.addRange(r);
}
const toastText = () => document.querySelector(".kit-toast")?.textContent ?? "";
const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel);
async function click(el: Element | null) {
  expect(el).not.toBeNull();
  await act(async () => { (el as HTMLElement).click(); });
}

beforeEach(() => {
  installDomStubs();
  document.body.innerHTML = "";
  container = document.createElement("div");
  document.body.append(container);
  for (const k of Object.keys(document.documentElement.dataset)) delete document.documentElement.dataset[k];
  Object.values(repo).forEach((f) => f.mockReset());
  repo.getDoc.mockResolvedValue(DOC);
  repo.listHighlights.mockResolvedValue([HL]);
  repo.listWords.mockResolvedValue([]);
  repo.getSettings.mockResolvedValue(SETTINGS);
  repo.setSettings.mockImplementation(async (p: Partial<Settings>) => ({ ...SETTINGS, ...p }));
  repo.getPosition.mockResolvedValue(undefined);
  repo.setPosition.mockResolvedValue(undefined);
  repo.putHighlight.mockResolvedValue(undefined);
  repo.removeHighlight.mockResolvedValue(undefined);
  repo.updateDoc.mockImplementation(async (_id: string, p: Partial<Doc>) => ({ ...DOC, ...p }));
  repo.quotedHighlightIds.mockResolvedValue(new Set());
  repo.getArticleNote.mockResolvedValue(undefined);
  repo.newArticleNote.mockImplementation((docId: string) => ({ ...NOTE, id: "pad-new", title: "", text: "", doc: { type: "doc", content: [{ type: "paragraph" }] }, docId, created: 0, updatedAt: 0 }));
  repo.getNote.mockImplementation(async (id: string) => (id === NOTE.id ? NOTE : undefined));
  repo.listNotes.mockResolvedValue([NOTE, PAD]);
  repo.newNote.mockReturnValue({ ...NOTE, id: "fresh", title: "", text: "", doc: { type: "doc", content: [{ type: "paragraph" }] }, created: 0, updatedAt: 0 });
  repo.saveNote.mockImplementation(async (d: Partial<Note>) => ({ ...NOTE, ...d }));
  repo.searchAll.mockResolvedValue({ docs: [], highlights: [], notes: [] });
  Object.values(editor).forEach((f) => (f as ReturnType<typeof vi.fn>).mockClear());
  ai.askAi.mockReset();
  ai.copyForChatGpt.mockReset().mockResolvedValue(undefined);
  ai.useAiSettings.mockReturnValue({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", available: true });
  ai.useAiUsage.mockReturnValue({ quick: { used: 3, limit: 80 }, deeper: { used: 0, limit: 5 }, web: { used: 4, limit: 4 }, day: "2026-11-10" });
  try { localStorage.clear(); } catch { /* none */ }
  history.replaceState(null, "", "#/read/d1");
  window.getSelection()?.removeAllRanges();
  setWidth(1280);
  setHeight(800);
});
afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
});

describe("ReaderScreen", () => {
  it("says so, with a way back to the library, when the item is missing or deleted", async () => {
    repo.getDoc.mockResolvedValue(undefined);
    await render(<ReaderScreen docId="gone" />);
    expect(container.textContent).toContain("This isn’t in your library");
    expect(q<HTMLAnchorElement>(".rd-missing a")!.getAttribute("href")).toBe("#/inbox");
    expect(q(".rd-pocket, .rd-studio")).toBeNull();
    expect(repo.updateDoc).not.toHaveBeenCalled();
  });

  it("opens Studio on a wide screen, with the article sanitized, and records the opening", async () => {
    await render(<ReaderScreen docId="d1" />);
    expect(q(".rd-studio")).not.toBeNull();
    expect(sanitize).toHaveBeenCalledWith(DOC.html);
    expect(q(".article-body")!.innerHTML).not.toContain("<script");
    expect(q(".article-body")!.textContent).toContain("small sound");
    expect(repo.updateDoc).toHaveBeenCalledWith("d1", { openedAt: expect.any(Number) });
    expect(document.documentElement.dataset).toMatchObject({ view: "reader", look: "studio", theme: "paper" });
    expect(q<HTMLAnchorElement>(".rail a")!.getAttribute("href")).toBe("#/inbox");
  });

  it("opens Pocket under 640px, and switches only once a new window size has held for a second", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    expect(q(".rd-pocket")).not.toBeNull();
    expect(document.documentElement.dataset.look).toBe("pocket");
    expect(q(".tabbar .badge")!.textContent).toBe("1");
    expect(q<HTMLAnchorElement>(".top a")!.getAttribute("href")).toBe("#/inbox");

    // A size reported only for a moment (iPadOS while switching apps) changes nothing.
    setWidth(1100);
    await act(async () => { window.dispatchEvent(new Event("resize")); await settle(200); });
    expect(q(".rd-pocket")).not.toBeNull();
    await act(async () => { await settle(STABLE_MS); });
    expect(q(".rd-pocket")).toBeNull();
    expect(q(".rd-studio")).not.toBeNull();
    expect(document.querySelectorAll(".kit-toolbar").length).toBe(1); // the old engine is gone
  });

  it("a chosen look wins over the width", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, look: "pocket" });
    await render(<ReaderScreen docId="d1" />);
    expect(q(".rd-pocket")).not.toBeNull();
  });

  it("saves a note edited in the Highlights list through the repo", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('[aria-label="Notes and highlights"]'));
    expect(q(".rp-host.at-sheet.is-open")).not.toBeNull();
    await click(tab("Highlights"));
    await click(byText(".rp-note .kit-btn", "Add note"));
    await type(q<HTMLTextAreaElement>(".rp-note textarea")!, "Like a pencil");
    await click([...container.querySelectorAll(".rp-note .kit-btn")].find((b) => b.textContent === "Save note") ?? null);
    expect(repo.putHighlight).toHaveBeenCalledWith(expect.objectContaining({ id: "h1", docId: "d1", note: "Like a pencil" }));
  });

  it("saves settings through the repo and applies them at once", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click([...container.querySelectorAll(".sheet .seg button")].find((b) => b.textContent === "Dark") ?? null);
    expect(repo.setSettings).toHaveBeenCalledWith({ mode: "dark" });
    expect(document.documentElement.dataset).toMatchObject({ mode: "dark", theme: "night" });
  });

  it("marks the item finished through the repo", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(byText(".goalcard .chip", "Mark as read"));
    expect(repo.updateDoc).toHaveBeenCalledWith("d1", { done: true });
  });

  it("mounts and unmounts cleanly under StrictMode", async () => {
    await render(<StrictMode><ReaderScreen docId="d1" /></StrictMode>);
    expect(document.querySelectorAll(".kit-toolbar").length).toBe(1);
    expect(document.head.querySelectorAll("style[data-kit]").length).toBe(1);
    await unmount();
    expect(document.querySelectorAll(".kit-toolbar, .kit-pop, .kit-toast").length).toBe(0);
    expect(document.head.querySelectorAll("style[data-kit]").length).toBe(0);
    expect(document.documentElement.dataset.look).toBeUndefined();
    expect(document.documentElement.dataset.panel).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--pr")).toBe("");
  });
});

describe("Side panel", () => {
  it("docks on the right on wide screens, is resizable from the keyboard, and goes below the article at 640–1023px", async () => {
    setWidth(1300);
    await render(<ReaderScreen docId="d1" />);
    const ds = document.documentElement.dataset;
    expect(ds.panel).toBe("closed");
    await click(q(".rp-edge"));
    expect(ds.panel).toBe("docked");
    expect(ds.panelSide).toBe("right");
    expect(document.documentElement.style.getPropertyValue("--pr")).toBe("390px"); // 30% of 1300
    const sep = q('[role="separator"]')!;
    expect(sep.getAttribute("aria-valuenow")).toBe("390");
    await act(async () => { sep.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); await settle(600); });
    expect(repo.setSettings).toHaveBeenCalledWith({ layouts: expect.objectContaining({ wide: expect.objectContaining({ side: 0.318, preset: "custom" }) }) });

    await resize(900, 1100);
    expect(ds.panel).toBe("below");
    expect(q(".rp-host.at-below.is-open")).not.toBeNull();
    // Focus mode keeps a docked or below panel (the CSS hides it) and Esc leaves focus.
    await click(q('.rail [aria-label="Focus mode"]'));
    expect(ds.focus).toBe("on");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(ds.focus).toBe("off");
  });

  it("moves below when the text would get narrower than about 600px beside it", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, layouts: { ...defaultLayouts(), wide: { ...defaultLayouts().wide, side: 0.45, onOpen: "open" } } });
    setWidth(1100); setHeight(900);
    await render(<ReaderScreen docId="d1" />);
    expect(document.documentElement.dataset.panel).toBe("below");
  });

  it("an overlay panel closes with Esc before focus mode is left, and focus mode closes an overlay", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, layouts: { ...defaultLayouts(), middle: { ...defaultLayouts().middle, panel: "over" } } });
    setWidth(900);
    await render(<ReaderScreen docId="d1" />);
    const ds = document.documentElement.dataset;
    expect(ds.panel).toBe("closed");
    await click(byText(".strip .chip", "Research"));
    expect(ds.panel).toBe("over");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(ds.panel).toBe("closed");
    await click(byText(".strip .chip", "Research"));
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true })); });
    expect(ds.focus).toBe("on");
    expect(ds.panel).toBe("closed");
    await click(q(".focus-exit"));
    expect(ds.focus).toBe("off");
  });

  it("remembers open or closed on this device only, and backslash toggles it", async () => {
    setWidth(1440);
    await render(<ReaderScreen docId="d1" />);
    const ds = document.documentElement.dataset;
    expect(ds.panel).toBe("closed");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", bubbles: true })); });
    expect(ds.panel).toBe("docked");
    expect(localStorage.getItem("reader:panel-open:wide")).toBe("1");
    expect(repo.setSettings).not.toHaveBeenCalled(); // not synced
    await unmount();
    await render(<ReaderScreen docId="d1" />);
    expect(ds.panel).toBe("docked");
    // Folded, it leaves a slim edge tab.
    await click(q(".rp-close"));
    expect(ds.panel).toBe("closed");
    await click(q(".rp-edge"));
    expect(ds.panel).toBe("docked");
  });

  it("tabs follow the layout's order, work with arrow keys, and a hidden tab stays in the ⋯ menu", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, layouts: { ...defaultLayouts(), wide: { ...defaultLayouts().wide, tabs: ["highlights", "notepad", "ask"] } } });
    setWidth(1300);
    await render(<ReaderScreen docId="d1" />);
    const names = [...container.querySelectorAll(".rp-tablist [role=tab]")].map((t) => t.textContent?.replace(/\d+$/, ""));
    expect(names).toEqual(["Highlights", "Notepad", "Ask AI"]);
    expect(tab("Highlights")!.getAttribute("aria-selected")).toBe("true");
    expect(q("#rp-panel-highlights")!.getAttribute("aria-labelledby")).toBe("rp-tab-highlights");
    await act(async () => { tab("Highlights")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(tab("Notepad")!.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("Notepad"));
    await click(q('[aria-label="Panel options"]'));
    await click(byText(".rp-menu [role=menuitem]", "Open Search"));
    expect(tab("Search")!.getAttribute("aria-selected")).toBe("true");
  });
});

describe("Notepad", () => {
  it("opens the article's notepad (a new one is not stored until something is typed)", async () => {
    await render(<ReaderScreen docId="d1" />);
    expect(repo.getArticleNote).toHaveBeenCalledWith("d1");
    expect(repo.newArticleNote).toHaveBeenCalledWith("d1");
    expect(q(".fake-editor")!.getAttribute("data-doc")).toBe("d1");
    expect(repo.saveNote).not.toHaveBeenCalled();
  });

  it("To notepad from the selection toolbar makes the highlight and drops a quote card", async () => {
    await render(<ReaderScreen docId="d1" />);
    select("pencil");
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="tonotepad"]')!.click(); await settle(80); });
    expect(repo.putHighlight).toHaveBeenCalledWith(expect.objectContaining({ text: "pencil", docId: "d1" }));
    expect(editor.insertQuote).toHaveBeenCalledWith(expect.objectContaining({ text: "pencil" }), { title: DOC.title, docId: "d1" });
    expect(editor.flush).toHaveBeenCalled();
    expect(tab("Notepad")!.getAttribute("aria-selected")).toBe("true");
    expect(toastText()).toBe("Added to your notepad");
  });

  it("the same words reuse their highlight instead of making a second one", async () => {
    await render(<ReaderScreen docId="d1" />);
    select("small sound");
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="tonotepad"]')!.click(); await settle(80); });
    expect(repo.putHighlight).not.toHaveBeenCalled();
    expect(editor.insertQuote).toHaveBeenCalledWith(expect.objectContaining({ id: "h1" }), expect.anything());
  });

  it("Insert my highlights adds them all in reading order", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(byText(".rp-np-head .kit-btn", "Insert my highlights"));
    await act(async () => { await settle(); });
    expect(editor.insertHighlights).toHaveBeenCalledWith([expect.objectContaining({ id: "h1" })], { title: DOC.title, docId: "d1" });
  });

  it("Send to note… lists standalone notes and adds a quote card with the highlight id to the one picked", async () => {
    await render(<ReaderScreen docId="d1" />);
    select("pencil");
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="sendnote"]')!.click(); await settle(); });
    const dlg = q('[role="dialog"][aria-label="Send to note"]')!;
    expect(dlg.textContent).toContain("Reading list");
    expect(dlg.textContent).not.toContain("Pad of another article");
    await act(async () => { byText(".rp-hit", "Reading list", dlg)!.click(); await settle(); });
    const saved = repo.saveNote.mock.calls.at(-1)![0] as Note;
    expect(saved.id).toBe("n1");
    const hid = (repo.putHighlight.mock.calls[0][0] as Highlight).id;
    expect(saved.quotes).toContain(hid);
    expect(JSON.stringify(saved.doc)).toContain(`"highlightId":"${hid}"`);
    expect(q('[aria-label="Send to note"]')).toBeNull();
    expect(toastText()).toContain("Sent to “Reading list”");
  });

  it("highlights used in notes get the “In notes” marker", async () => {
    const reg = installHighlightAPI();
    repo.quotedHighlightIds.mockResolvedValue(new Set(["h1"]));
    await render(<ReaderScreen docId="d1" />);
    await click(tab("Highlights"));
    expect(q(".rp-note")!.textContent).toContain("In notes");
    expect(reg.get("kit-innotes")?.ranges.length).toBe(1);
    await unmount();
    removeHighlightAPI();
  });

  it("#/read/<id>?h=<highlight> scrolls to the highlight instead of the saved place", async () => {
    history.replaceState(null, "", "#/read/d1?h=h1");
    repo.getPosition.mockResolvedValue({ docId: "d1", offset: 30, snippet: "pencil", updatedAt: 1 });
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { await settle(500); });
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
    // A ↗ link followed while reading jumps again.
    (window.scrollTo as ReturnType<typeof vi.fn>).mockClear();
    history.replaceState(null, "", "#/read/d1?h=h1");
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); await settle(300); });
    expect(window.scrollTo).toHaveBeenCalled();
  });
});

describe("Jumping to a highlight or a saved word", () => {
  // Offsets in the text: "small sound" 11, "sound" 17, "pencil" 25, "Margins" 38, "Scribes" 45, "left" 53.
  const WORD: Highlight = { ...HL, id: "w1", start: 25, end: 31, text: "pencil", prefix: "small sound a ", suffix: " makes.", lookup: { meaning: "A thing to write with.", sentence: "There is a small sound a pencil makes." } };
  const EARLY = { ...HL, id: "h1" };
  const SAVED = { docId: "d1", offset: 45, snippet: "Scribes left notes.", updatedAt: 1 };
  const scrolls = () => (window.scrollTo as ReturnType<typeof vi.fn>).mock.calls;
  /** Smooth scrolls are jumps; going back to a kept place scrolls straight there. */
  const jumps = () => scrolls().filter((c) => typeof c[0] === "object").length;
  const offsets = () => repo.setPosition.mock.calls.map((c) => c[0].offset);
  const progresses = () => repo.updateDoc.mock.calls.map((c) => c[1].progress).filter((p) => p !== undefined);
  const wait = (ms: number) => act(async () => { await settle(ms); });
  async function follow(id: string) {
    history.replaceState(null, "", `#/read/d1?h=${id}`);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); await settle(150); });
  }
  /** Scroll until these words are the ones just under the header, and wait for the place to be saved. */
  async function readAt(words: string) {
    const article = q(".article-body")!, walk = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
    let node = walk.nextNode() as Text;
    while (!node.data.includes(words)) node = walk.nextNode() as Text;
    const offset = node.data.indexOf(words), top = -20 * article.textContent!.indexOf(words) - 100;
    article.getBoundingClientRect = () => ({ top, bottom: top + 3000, left: 0, right: 600, width: 600, height: 3000, x: 0, y: top, toJSON() {} });
    (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = () => ({ offsetNode: node, offset });
    await act(async () => { window.dispatchEvent(new Event("scroll")); await settle(400); });
  }
  beforeEach(() => {
    repo.getPosition.mockResolvedValue(SAVED);
    repo.listHighlights.mockResolvedValue([EARLY]);
    repo.listWords.mockResolvedValue([WORD]);
  });
  afterEach(() => { delete (document as unknown as { caretPositionFromPoint?: unknown }).caretPositionFromPoint; });

  it("goes to a saved word, clears the address, and the same link works again in the open book", async () => {
    history.replaceState(null, "", "#/read/d1?h=w1");
    await render(<ReaderScreen docId="d1" />);
    await wait(150);
    expect(jumps()).toBe(1);
    expect(toastText()).toBe("");
    await wait(1500);
    expect(location.hash).toBe("#/read/d1");
    await follow("w1");
    expect(jumps()).toBe(2);
    await wait(1500);
    expect(location.hash).toBe("#/read/d1");
    expect(jumps()).toBe(2);
  });

  it.each([
    ["it was removed", "gone"],
    ["its text has gone", "lost"],
  ])("says so when the place can't be found: %s", async (_why, id) => {
    repo.listWords.mockResolvedValue([{ ...WORD, id: "lost", text: "nowhere in the book" }]);
    await render(<ReaderScreen docId="d1" />);
    await follow(id);
    expect(toastText()).toBe("Couldn’t find that place in the book any more");
    expect(jumps()).toBe(0);
    // Nothing moved, so scrolling back is saved as usual.
    await readAt("small sound");
    expect(offsets()).toEqual([11]);
  });

  it.each([["a saved word", "w1"], ["a highlight", "h1"]])("an early jump to %s keeps the saved place and progress until you read past it", async (_what, id) => {
    history.replaceState(null, "", `#/read/d1?h=${id}`);
    await render(<ReaderScreen docId="d1" />);
    await wait(150);
    await readAt("small sound");
    await readAt("Margins");
    expect(offsets()).toEqual([]);
    expect(progresses()).toEqual([]);
    await readAt("left");
    expect(offsets()).toEqual([53]);
    expect(progresses()).toHaveLength(1);
    // From here on it saves as usual, backwards too.
    await readAt("small sound");
    expect(offsets()).toEqual([53, 11]);
  });

  it("jumping in an open book keeps the place you had read to, even after a second jump", async () => {
    await render(<ReaderScreen docId="d1" />);
    await readAt("left");
    expect(offsets()).toEqual([53]);
    await follow("h1");
    await readAt("small sound");
    await follow("w1");
    await readAt("pencil");
    await readAt("Scribes");
    expect(offsets()).toEqual([53]);
    await readAt("notes.");
    expect(offsets()).toEqual([53, 58]);
  });

  it("a rebuilt view stays at the current spot and does not jump again", async () => {
    Range.prototype.getClientRects = function () {
      const top = 1000 + this.startOffset * 10;
      return [{ top, bottom: top + 20, left: 0, right: 10, width: 10, height: 20, x: 0, y: top, toJSON() {} }] as unknown as DOMRectList;
    };
    history.replaceState(null, "", "#/read/d1?h=w1");
    await render(<ReaderScreen docId="d1" />);
    await wait(150);
    await readAt("sound a");
    expect(jumps()).toBe(1);
    (window.scrollTo as ReturnType<typeof vi.fn>).mockClear();
    await resize(375);
    await wait(150);
    expect(q(".rd-pocket")).not.toBeNull();
    expect(scrolls()).toEqual([[0, 1000 + 17 * 10 - 72]]);
    expect(offsets()).toEqual([]);
  });

  it("with no saved place, and with no link, places are saved as usual", async () => {
    repo.getPosition.mockResolvedValue(undefined);
    history.replaceState(null, "", "#/read/d1?h=w1");
    await render(<ReaderScreen docId="d1" />);
    await wait(150);
    await readAt("pencil");
    expect(offsets()).toEqual([25]);
    await unmount();

    repo.setPosition.mockClear();
    repo.getPosition.mockResolvedValue(SAVED);
    history.replaceState(null, "", "#/read/d1");
    await render(<ReaderScreen docId="d1" />);
    await readAt("small sound");
    expect(offsets()).toEqual([11]);
  });
});

describe("Meaning", () => {
  const WORD: Highlight = { ...HL, id: "w1", start: 25, end: 31, text: "pencil", prefix: "small sound a ", suffix: " makes.", lookup: { meaning: "A thing to write with.", sentence: "There is a small sound a pencil makes." } };
  const card = () => document.querySelector<HTMLElement>(".kit-meaning");
  const tapMeaning = async (text: string) => {
    select(text);
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="meaning"]')!.click(); await settle(); });
  };
  /** askAi answers only when told to. */
  function heldAnswers() {
    const waiting: { resolve(v: unknown): void; reject(e: unknown): void }[] = [];
    ai.askAi.mockImplementation(() => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); }));
    return waiting;
  }
  const ANSWER = { text: "To say what you really think.", sources: [], engine: "openai", modelName: "Quick" };

  it("explains the words and saves them once with their sentence, and keeps them out of the highlights", async () => {
    ai.askAi.mockResolvedValue(ANSWER);
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    expect(card()!.textContent).toContain("To say what you really think.");
    expect(card()!.textContent).toContain("Saved to My Words");
    expect(ai.askAi).toHaveBeenCalledTimes(1);
    expect(ai.askAi.mock.calls[0][0].context).toEqual([
      { label: "Selected words", text: "pencil" },
      { label: "Sentence", text: "There is a small sound a pencil makes." },
      { label: "Paragraph", title: DOC.title, text: "There is a small sound a pencil makes." },
    ]);
    expect(repo.putHighlight).toHaveBeenCalledTimes(1);
    expect(repo.putHighlight.mock.calls[0][0]).toMatchObject({
      docId: "d1", text: "pencil", start: 25, end: 31, note: "", deleted: false,
      lookup: { meaning: "To say what you really think.", sentence: "There is a small sound a pencil makes." },
    });
    await click(tab("Highlights"));
    expect(container.querySelectorAll(".rp-note")).toHaveLength(1);
  });

  it("asks and saves once when Meaning is tapped again, before or just after the answer", async () => {
    const waiting = heldAnswers();
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    await tapMeaning("pencil");
    expect(waiting).toHaveLength(1);
    await act(async () => { waiting[0].resolve(ANSWER); await settle(); });
    expect(card()!.textContent).toContain("To say what you really think.");
    await tapMeaning("pencil"); // the list of words hasn't caught up here
    expect(card()!.textContent).toContain("To say what you really think.");
    expect(ai.askAi).toHaveBeenCalledTimes(1);
    expect(repo.putHighlight).toHaveBeenCalledTimes(1);
  });

  it("still saves when the card was closed or the view was rebuilt before the answer", async () => {
    const waiting = heldAnswers();
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    await resize(375);
    expect(q(".rd-pocket")).not.toBeNull();
    expect(card()).toBeNull();
    await tapMeaning("pencil"); // joins the lookup the old view started
    expect(waiting).toHaveLength(1);
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(card()).toBeNull();
    await act(async () => { waiting[0].resolve(ANSWER); await settle(); });
    expect(repo.putHighlight).toHaveBeenCalledTimes(1);
  });

  it("joins the running lookup when the book is closed and opened again before the answer", async () => {
    const waiting = heldAnswers();
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    await unmount();
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    expect(waiting).toHaveLength(1);
    await act(async () => { waiting[0].resolve(ANSWER); await settle(); });
    expect(card()!.textContent).toContain("Saved to My Words");
    expect(repo.putHighlight).toHaveBeenCalledTimes(1);
  });

  it("saves a word after the book was closed, and looks it up afresh if it was removed before coming back", async () => {
    const waiting = heldAnswers();
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    await unmount();
    await act(async () => { waiting[0].resolve(ANSWER); await settle(); });
    expect(repo.putHighlight).toHaveBeenCalledTimes(1);
    await render(<ReaderScreen docId="d1" />); // the list of words is empty: it was removed in My Words
    await tapMeaning("pencil");
    expect(waiting).toHaveLength(2);
    await act(async () => { waiting[1].resolve(ANSWER); await settle(); });
    expect(repo.putHighlight).toHaveBeenCalledTimes(2);
  });

  it("keeps the word another tab saved at the same place meanwhile, instead of saving a second one", async () => {
    const waiting = heldAnswers();
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    repo.listWords.mockResolvedValue([WORD]);
    await act(async () => { waiting[0].resolve(ANSWER); await settle(); });
    expect(repo.putHighlight).not.toHaveBeenCalled();
    expect(card()!.textContent).toContain("A thing to write with.");
    await act(async () => { card()!.querySelector<HTMLElement>('[data-x="remove"]')!.click(); await settle(); });
    expect(repo.removeHighlight).toHaveBeenCalledWith("w1");
  });

  it("saves nothing when it fails or is cut short, and Try again asks again", async () => {
    ai.askAi.mockRejectedValueOnce(new ai.AiError("network", ""));
    ai.askAi.mockResolvedValueOnce({ ...ANSWER, incomplete: true });
    ai.askAi.mockResolvedValueOnce(ANSWER);
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    const again = async () => act(async () => { card()!.querySelector<HTMLElement>('[data-x="retry"]')!.click(); await settle(); });
    await again();
    expect(repo.putHighlight).not.toHaveBeenCalled();
    await again();
    expect(ai.askAi).toHaveBeenCalledTimes(3);
    expect(card()!.textContent).toContain("To say what you really think.");
    expect(repo.putHighlight).toHaveBeenCalledTimes(1);
  });

  it("still shows the meaning when saving fails, and says the word wasn't saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    ai.askAi.mockResolvedValue(ANSWER);
    repo.putHighlight.mockRejectedValueOnce(new Error("Couldn’t save: storage is full."));
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    expect(card()!.textContent).toContain("To say what you really think.");
    expect(card()!.textContent).toContain("wasn’t saved");
    expect(card()!.textContent).not.toContain("Saved to My Words");
    await tapMeaning("pencil");
    expect(repo.putHighlight).toHaveBeenCalledTimes(2);
    expect(card()!.textContent).toContain("Saved to My Words");
  });

  it("opens a saved word without asking; Remove and Undo go through the repo with its meaning", async () => {
    repo.listWords.mockResolvedValue([WORD]);
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    expect(card()!.textContent).toContain("A thing to write with.");
    expect(ai.askAi).not.toHaveBeenCalled();
    await act(async () => { card()!.querySelector<HTMLElement>('[data-x="remove"]')!.click(); await settle(); });
    expect(repo.removeHighlight).toHaveBeenCalledWith("w1");
    await act(async () => { document.querySelector<HTMLElement>(".kit-toast button")!.click(); await settle(); });
    expect(repo.putHighlight.mock.calls[0][0]).toMatchObject({ id: "w1", docId: "d1", lookup: WORD.lookup, deleted: false });
  });

  it("a word removed straight after it was saved is looked up afresh next time", async () => {
    ai.askAi.mockResolvedValue(ANSWER);
    await render(<ReaderScreen docId="d1" />);
    await tapMeaning("pencil");
    await act(async () => { card()!.querySelector<HTMLElement>('[data-x="remove"]')!.click(); await settle(); });
    expect(repo.removeHighlight).toHaveBeenCalledWith(repo.putHighlight.mock.calls[0][0].id);
    await tapMeaning("pencil");
    expect(ai.askAi).toHaveBeenCalledTimes(2);
    expect(repo.putHighlight).toHaveBeenCalledTimes(2);
  });

  it("Esc closes the card and leaves an open side panel alone", async () => {
    repo.listWords.mockResolvedValue([WORD]);
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", bubbles: true })); });
    expect(q(".rp-host.is-open")).not.toBeNull();
    await tapMeaning("pencil");
    const esc = () => act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await esc();
    expect(card()).toBeNull();
    expect(q(".rp-host.is-open")).not.toBeNull();
    await esc();
    expect(q(".rp-host.is-open")).toBeNull();
  });
});

describe("Ask AI", () => {
  const openAsk = async () => { await click(tab("Ask AI")); };

  it("streams an answer about the selected passage, with the model, sources and Clip to note", async () => {
    ai.askAi.mockImplementation(async (_req: unknown, onText?: (s: string) => void) => {
      onText?.("Pencils make");
      onText?.("Pencils make a sound.");
      return { text: "Pencils make a sound.", sources: [{ title: "Pencil facts", url: "https://example.com/p" }, { title: "Bad", url: "javascript:alert(1)" }], engine: "openai", modelName: "GPT-6 Luna" };
    });
    await render(<ReaderScreen docId="d1" />);
    select("pencil");
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="ask"]')!.click(); await settle(); });
    expect(tab("Ask AI")!.getAttribute("aria-selected")).toBe("true");
    expect(q(".rp-passage")!.textContent).toContain("pencil");
    await act(async () => { q<HTMLTextAreaElement>("#rp-ask-input")!.focus(); });
    await click(q('[aria-label^="Select model"]'));
    await click(byText(".chat-menu button", "Deeper"));
    await click(q('[aria-label="Search the web"]'));
    await type(q<HTMLTextAreaElement>("#rp-ask-input")!, "Why?");
    await act(async () => { q<HTMLFormElement>(".rp-composer")!.requestSubmit(); await settle(); });
    const req = ai.askAi.mock.calls[0][0];
    expect(req).toMatchObject({ task: "ask", prompt: "Why?", model: "deeper", web: true });
    expect(req.context).toEqual([{ label: "Selected passage", title: "Introduction", text: "pencil" }, expect.objectContaining({ label: "Article" })]);
    expect(q(".rp-answer")!.textContent).toBe("Pencils make a sound.");
    expect(q(".rp-engine")!.textContent).toBe("GPT-6 Luna · OpenAI key · web search");
    const links = [...container.querySelectorAll<HTMLAnchorElement>(".rp-sources a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://example.com/p"]);
    expect(links[0].getAttribute("rel")).toContain("noopener");
    await act(async () => { byText(".rp-turn .kit-btn", "Clip to note")!.click(); await settle(); });
    expect(editor.insertMarkdown).toHaveBeenCalledWith(expect.stringContaining("Pencils make a sound."));
    expect(editor.insertMarkdown.mock.calls[0][0]).toContain("[Pencil facts](https://example.com/p)");
  });

  it("follow-ups send the conversation so far; Stop ends an answer", async () => {
    ai.askAi.mockResolvedValueOnce({ text: "First answer.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await type(q<HTMLTextAreaElement>("#rp-ask-input")!, "One?");
    await act(async () => { q<HTMLFormElement>(".rp-composer")!.requestSubmit(); await settle(); });
    let abort: AbortSignal | undefined;
    ai.askAi.mockImplementationOnce((req: { signal: AbortSignal }) => new Promise((_r, reject) => { abort = req.signal; req.signal.addEventListener("abort", () => reject(Object.assign(new Error("stop"), { name: "AbortError" }))); }));
    await type(q<HTMLTextAreaElement>("#rp-ask-input")!, "Two?");
    await act(async () => { q<HTMLFormElement>(".rp-composer")!.requestSubmit(); await settle(); });
    expect(ai.askAi.mock.calls[1][0].history).toEqual([{ role: "user", text: "One?" }, { role: "assistant", text: "First answer." }]);
    // A question asked while an answer is streaming is refused out loud, and the draft is kept.
    await type(q<HTMLTextAreaElement>("#rp-ask-input")!, "Three?");
    await act(async () => { q<HTMLFormElement>(".rp-composer")!.requestSubmit(); await settle(); });
    expect(ai.askAi).toHaveBeenCalledTimes(2);
    expect(toastText()).toContain("Wait for the current answer");
    expect(q<HTMLTextAreaElement>("#rp-ask-input")!.value).toBe("Three?");
    expect(q(".rp-turns")!.getAttribute("aria-live")).toBeNull();
    expect(q('.rp-ask > [role="status"]')!.textContent).toBe("Answering…");
    await click(q('.chat-round[aria-label="Stop"]'));
    await act(async () => { await settle(); });
    expect(abort?.aborted).toBe(true);
    expect(container.textContent).toContain("Stopped.");
  });

  it("in a long book, whole-article buttons ignore the picked passage; questions and follow-ups stay around it", async () => {
    const filler = "Nothing much happens here. ".repeat(3_000);
    repo.getDoc.mockResolvedValue({ ...DOC, html: `<p>candour again. The very start. ${filler}</p><p>${filler} The late candour line. ${filler}</p>` });
    ai.askAi.mockResolvedValue({ text: "Answer.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    const send = async (text: string) => {
      await type(q<HTMLTextAreaElement>("#rp-ask-input")!, text);
      await act(async () => { q<HTMLFormElement>(".rp-composer")!.requestSubmit(); await settle(); });
      return ai.askAi.mock.calls.at(-1)![0].context as { label: string; text: string }[];
    };
    await render(<ReaderScreen docId="d1" />);
    const late = container.querySelectorAll(".article-body p")[1].firstChild as Text;
    const r = document.createRange();
    r.setStart(late, late.data.indexOf("candour")); r.setEnd(late, late.data.indexOf("candour") + "candour".length);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(r);
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="ask"]')!.click(); await settle(); });

    await act(async () => { byText(".rp-chip", "Summarise")!.click(); await settle(); });
    const whole = ai.askAi.mock.calls[0][0].context;
    expect(whole).toEqual([expect.objectContaining({ label: "Article", text: expect.stringMatching(/^candour again\. The very start\./) })]);
    expect(q(".rp-passage")!.textContent).toContain("candour");

    const asked = await send("What does this mean?");
    expect(asked.map((c) => c.label)).toEqual(["Selected passage", "Part of the article, around the selected passage"]);
    expect(asked[1].text).toContain("The late candour line.");
    expect(q(".rp-passage")).toBeNull();

    // Two follow-ups on, it is still about the same part of the book.
    await send("Why?");
    const followUp = await send("And then?");
    expect(followUp.map((c) => c.label)).toEqual(["Part of the article, around the selected passage"]);
    expect(followUp[0].text).toContain("The late candour line.");
  });

  it.each([
    ["not-set-up", "AI isn’t set up yet", "Open Settings"],
    ["off", "AI is switched off", "Open Settings"],
    ["limit", "You’ve reached today’s limit", "Web 4 of 4"],
    ["network", "Couldn’t reach Paperdesk’s server", "Try again"],
  ])("says %s in plain English, with no answer", async (code, title, extra) => {
    ai.askAi.mockRejectedValue(new ai.AiError(code, ""));
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await click(byText(".rp-chip", "Summarise"));
    await act(async () => { await settle(); });
    const box = q(".rp-state.is-error")!;
    expect(box.textContent).toContain(title);
    expect(box.textContent).toContain(extra);
    expect(q(".rp-answer")).toBeNull();
    if (code === "not-set-up" || code === "off") expect(box.querySelector("a")!.getAttribute("href")).toBe("#/settings");
  });

  it("a retired helper code is treated as a plain server problem, with Try again and no Mac wording", async () => {
    ai.askAi.mockRejectedValueOnce(new ai.AiError("waiting-mac", "")).mockResolvedValueOnce({ text: "Done.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await click(byText(".rp-chip", "Key points"));
    await act(async () => { await settle(); });
    expect(q(".rp-state.is-error")!.textContent).not.toMatch(/Mac|helper|device/i);
    await act(async () => { byText(".rp-state .kit-btn", "Try again")!.click(); await settle(); });
    expect(ai.askAi.mock.calls[1][0]).toMatchObject({ task: "goal" });
    expect(q(".rp-answer")!.textContent).toBe("Done.");
  });

  it("with AI off it says so up front, linking to Settings; goal helpers ask with task “goal”", async () => {
    ai.useAiSettings.mockReturnValue({ enabled: false, engine: "openai", model: "quick", effort: "auto", country: "", available: true });
    repo.getDoc.mockResolvedValue({ ...DOC, goal: "Learn about pencils" });
    ai.askAi.mockResolvedValue({ text: "Yes.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    expect(q(".rp-ask .rp-state")!.textContent).toContain("AI is switched off");
    expect(q<HTMLAnchorElement>(".rp-ask .rp-state a")!.getAttribute("href")).toBe("#/settings");
    await act(async () => { byText(".goalcard .chip", "Am I on track?")!.click(); await settle(); });
    expect(ai.askAi).toHaveBeenCalledWith(expect.objectContaining({ task: "goal", prompt: "Am I on track for my goal: Learn about pencils" }), expect.any(Function));
  });

  it("Copy for ChatGPT copies the article, from the Ask tab and the ⋯ menu, with a toast", async () => {
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await act(async () => { byText(".rp-foot .kit-btn", "Copy for ChatGPT")!.click(); await settle(); });
    expect(ai.copyForChatGpt).toHaveBeenCalledWith(expect.objectContaining({ title: DOC.title, url: DOC.url, text: expect.stringContaining("small sound") }));
    expect(toastText()).toContain("Copied for ChatGPT");
    await click(q('.s-more [aria-label="More"]'));
    await act(async () => { byText(".rd-menu [role=menuitem]", "Copy for ChatGPT")!.click(); await settle(); });
    expect(ai.copyForChatGpt).toHaveBeenCalledTimes(2);
  });
});

describe("Search", () => {
  it("finds matches in the article and across the library", async () => {
    repo.searchAll.mockResolvedValue({
      docs: [{ ...DOC, id: "d2", title: "Pencil history" }],
      highlights: [{ ...HL, id: "h9", docId: "d2", text: "a pencil line" }],
      notes: [{ ...NOTE, title: "Pencil notes", text: "Pencil notes\nmore" }],
    });
    repo.getDoc.mockImplementation(async (id: string) => (id === "d1" ? DOC : { ...DOC, id, title: "Pencil history" }));
    await render(<ReaderScreen docId="d1" />);
    await click(tab("Search"));
    await type(q<HTMLInputElement>("#rp-search-input")!, "pencil");
    await act(async () => { await settle(350); });
    expect(container.textContent).toContain("1 of 1");
    await click(q(".rp-hit"));
    expect(window.scrollTo).toHaveBeenCalled();
    const hrefs = [...container.querySelectorAll<HTMLAnchorElement>("a.rp-hit")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["#/read/d2", "#/read/d2?h=h9", "#/notes/n1"]);
    expect(container.textContent).toContain("Pencil history");
  });

  it("“/” opens the Search tab", async () => {
    setWidth(1100);
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })); await settle(100); });
    expect(document.documentElement.dataset.panel).toBe("docked");
    expect(tab("Search")!.getAttribute("aria-selected")).toBe("true");
  });
});

describe("Layouts", () => {
  it("presets, tab order with Move up / down, and Reset with a 10-second Undo", async () => {
    setWidth(1300);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.rail [aria-label="Layout"]'));
    const sheet = () => q('[role="dialog"][aria-labelledby="lay-title"]')!;
    expect(sheet().textContent).toContain("Wide (1024px and up)");
    await click(byText(".lay-seg button", "Research", sheet()));
    let saved = repo.setSettings.mock.calls.at(-1)![0].layouts;
    expect(saved.wide).toMatchObject({ preset: "research", side: 0.38, tabs: ["ask", "search", "notepad", "highlights"], contents: true });
    expect(saved.phone).toEqual(defaultLayouts().phone);
    expect(q(".rd-undo")!.textContent).toContain("Research layout");
    const names = () => [...container.querySelectorAll(".rp-tablist [role=tab]")].map((t) => t.textContent?.replace(/\d+$/, ""));
    expect(names()).toEqual(["Ask AI", "Search", "Notepad", "Highlights"]);

    await click(q('[aria-label="Move Search up"]'));
    expect(names()).toEqual(["Search", "Ask AI", "Notepad", "Highlights"]);
    saved = repo.setSettings.mock.calls.at(-1)![0].layouts;
    expect(saved.wide.preset).toBe("custom");

    await click(byText(".lay-reset .kit-btn", "Reset this screen size"));
    expect(repo.setSettings.mock.calls.at(-1)![0].layouts.wide).toEqual(defaultLayouts().wide);
    expect(names()).toEqual(["Notepad", "Highlights", "Ask AI", "Search"]);
    await click(byText(".rd-undo button", "Undo"));
    expect(repo.setSettings.mock.calls.at(-1)![0].layouts.wide.tabs).toEqual(["search", "ask", "notepad", "highlights"]);
    expect(q(".rd-undo")).toBeNull();
  });

  it("each size keeps its own text width, and phones only offer their own presets", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.top [aria-label="More"]'));
    await click(byText(".rd-menu [role=menuitem]", "Layout…"));
    const sheet = q('[role="dialog"][aria-labelledby="lay-title"]')!;
    expect([...sheet.querySelectorAll('[aria-label="Preset"] button')].map((b) => b.textContent)).toEqual(["Default", "Focus"]);
    await click(byText(".lay-seg button", "Margins S", sheet));
    expect(repo.setSettings.mock.calls.at(-1)![0].layouts.phone.textWidth).toBe("wide");
    expect(document.documentElement.dataset.width).toBe("wide");
  });

  it("a hidden bottom button stays reachable from the ⋯ menu", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, layouts: { ...defaultLayouts(), phone: { ...defaultLayouts().phone, bar: ["listen", "aa"] } } });
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    expect(q('.tabbar [aria-label="Notes and highlights"]')).toBeNull();
    await click(q('.top [aria-label="More"]'));
    await click(byText(".rd-menu [role=menuitem]", "Notes and highlights"));
    expect(q(".rp-host.is-open")).not.toBeNull();
  });
});

describe("Pocket sheets and focus", () => {
  it("Esc closes a sheet first, then leaves focus mode", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    const ds = document.documentElement.dataset;
    await click(q('[aria-label="Reading settings"]'));
    expect(q(".sheet.is-open")).not.toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true })); });
    expect(ds.focus).toBe("on");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(q(".sheet.is-open")).toBeNull();
    expect(ds.focus).toBe("on");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(ds.focus).toBe("off");
  });

  it("the notes sheet opens at half height, grows, and Esc closes it", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.tabbar [aria-label="Notes and highlights"]'));
    expect(document.documentElement.dataset.panel).toBe("sheet");
    expect(q(".rp-host.is-full")).toBeNull();
    await click(q('.rp-grip [aria-label="Make the panel taller"]'));
    expect(q(".rp-host.is-full")).not.toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.documentElement.dataset.panel).toBe("closed");
  });

  it("shows the size and steps it through the repo", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    expect(q(".pair .val")!.textContent).toBe("19");
    await click(q('[aria-label="Larger"]'));
    expect(repo.setSettings).toHaveBeenCalledWith({ size: 20 });
    expect(q(".pair .val")!.textContent).toBe("20");
  });
});
