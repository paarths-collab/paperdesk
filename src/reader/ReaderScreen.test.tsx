// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { docToMarkdown } from "../lib/notesMarkdown";
import type { Doc, Highlight, Note, Settings } from "../lib/types";
import { installDomStubs, installHighlightAPI, removeHighlightAPI, settle } from "./test-env";
import { defaultLayouts } from "./layouts";
import { ReaderError } from "../lib/types";

// ── Mocks for the other parts (repo, useLive, sanitize) ──
const repo = vi.hoisted(() => ({
  getDoc: vi.fn(),
  listHighlights: vi.fn(),
  listWords: vi.fn(),
  getSettings: vi.fn(),
  setSettings: vi.fn(),
  getPosition: vi.fn(),
  setPosition: vi.fn(),
  markOpened: vi.fn(),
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
  dropOtherPlace: vi.fn(),
  deviceName: () => "this-device",
}));
vi.mock("../lib/repo", () => repo);
// The Notes editor (builder H) is replaced by a stand-in that exposes the same handle.
const editor = vi.hoisted(() => ({
  flush: vi.fn(async () => {}),
  current: vi.fn(() => ({ doc: { type: "doc", content: [] }, text: "", title: "", empty: true })),
  insertBlocks: vi.fn(),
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
// AI (builder F): askAi and friends, coded to the contract.
const ai = vi.hoisted(() => {
  class AiError extends Error {
    code: string;
    constructor(code: string, message: string) { super(message); this.code = code; this.name = "AiError"; }
  }
  return {
    AiError,
    askAi: vi.fn(),
    askIfUnknown: vi.fn(),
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
import { DEFAULT_READING } from "../lib/reading";

const SETTINGS: Settings = {
  mode: "light", size: 19, leading: "normal", width: "normal", justify: false, look: "auto",
  tones: { pocket: { light: "white", dark: "black", eyesafe: "amber" }, studio: { light: "paper", dark: "night", eyesafe: "ember" }, app: { light: "paper", dark: "night", eyesafe: "amber" } },
  font: { pocket: "sourceserif", studio: "literata" }, dim: 0, colors: ["yellow", "mint", "blue", "pink", "purple"], ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false }, updatedAt: 0, ...DEFAULT_READING, setupAt: 1,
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
  Object.values(repo).forEach((f) => { if (vi.isMockFunction(f)) f.mockReset(); });
  repo.getDoc.mockResolvedValue(DOC);
  repo.listHighlights.mockResolvedValue([HL]);
  repo.listWords.mockResolvedValue([]);
  repo.getSettings.mockResolvedValue(SETTINGS);
  repo.setSettings.mockImplementation(async (p: Partial<Settings>) => ({ ...SETTINGS, ...p }));
  repo.getPosition.mockResolvedValue(undefined);
  repo.setPosition.mockResolvedValue(undefined);
  repo.markOpened.mockResolvedValue(undefined);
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
  repo.dropOtherPlace.mockResolvedValue(undefined);
  Object.values(editor).forEach((f) => (f as ReturnType<typeof vi.fn>).mockClear());
  ai.askAi.mockReset();
  ai.copyForChatGpt.mockReset().mockResolvedValue(undefined);
  ai.useAiSettings.mockReturnValue({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: true });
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
    expect(repo.markOpened).toHaveBeenCalledTimes(1);
    expect(repo.markOpened).toHaveBeenCalledWith("d1");
    expect(repo.updateDoc).not.toHaveBeenCalled();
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

  it.each([["studio", 1280], ["pocket", 375]])("tells an item saved without a language in the one its words are in, in %s", async (_, width) => {
    setWidth(width);
    repo.getDoc.mockResolvedValue({ ...DOC, title: "नदी", text: "राम नदी के किनारे रहता था और वह हर दिन वहाँ जाता था।", html: "<p>राम नदी के किनारे रहता था।</p>" });
    await render(<ReaderScreen docId="d1" />);
    expect(q(".article-body")!.getAttribute("lang")).toBe("hi");
    expect(q("h1")!.getAttribute("lang")).toBe("hi");
  });
  it("says where you go on when an item opens, and not again when only the look changes", async () => {
    // (jsdom has no layout: the saved words are far down the page.)
    Range.prototype.getClientRects = () => [{ top: 5000, bottom: 5020, left: 0, right: 10, width: 10, height: 20 }] as unknown as DOMRectList;
    repo.getPosition.mockResolvedValue({ docId: "d1", offset: 5, snippet: "is a small", updatedAt: 5 });
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    expect(document.querySelector(".kit-toast")!.textContent).toBe("Picked up where you left off");
    await resize(1100);
    expect(q(".rd-studio")).not.toBeNull();
    expect(document.querySelector(".kit-toast")).toBeNull();
  });

  it.each([["studio", 1280], ["pocket", 375]])("gives the text its language and its direction, in %s", async (_, width) => {
    setWidth(width);
    repo.getDoc.mockResolvedValue({ ...DOC, lang: "ar", title: "عادة القراءة", html: "<p>القراءة عادة يومية.</p>" });
    await render(<ReaderScreen docId="d1" />);
    for (const el of [q("h1")!, q(".article-body")!]) expect([el.getAttribute("lang"), el.getAttribute("dir")]).toEqual(["ar", "rtl"]);
    await unmount();
    repo.getDoc.mockResolvedValue(DOC); // no language known: that of the app, as before
    await render(<ReaderScreen docId="d1" />);
    expect([q(".article-body")!.getAttribute("lang"), q(".article-body")!.getAttribute("dir")]).toEqual([null, "ltr"]);
  });

  it("a chosen look wins over the width", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, look: "pocket" });
    await render(<ReaderScreen docId="d1" />);
    expect(q(".rd-pocket")).not.toBeNull();
  });

  it("saves a note edited in the Highlights list through the repo", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('[aria-label^="Notes and highlights"]'));
    expect(q(".rp-host.at-sheet.is-open")).not.toBeNull();
    await click(tab("Highlights"));
    await click(byText(".rp-note .kit-btn", "Add note"));
    await type(q<HTMLTextAreaElement>(".rp-note textarea")!, "Like a pencil");
    await click([...container.querySelectorAll(".rp-note .kit-btn")].find((b) => b.textContent === "Save note") ?? null);
    expect(repo.putHighlight).toHaveBeenCalledWith(expect.objectContaining({ id: "h1", docId: "d1", note: "Like a pencil" }));
  });

  it("says a highlight isn’t saved when the storage is full, and stores it when there is room", async () => {
    repo.putHighlight.mockRejectedValueOnce(new ReaderError("quota", "full"));
    await render(<ReaderScreen docId="d1" />);
    select("pencil");
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-color]')!.click(); await settle(80); });
    expect(toastText()).toContain("This highlight isn’t saved yet: the storage is full.");
    await vi.waitFor(() => expect(repo.putHighlight).toHaveBeenCalledTimes(2), { timeout: 8000 });
    expect(repo.putHighlight).toHaveBeenLastCalledWith(expect.objectContaining({ text: "pencil" }), { spare: true });
  }, 15_000);

  it("saves settings through the repo and applies them at once", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click([...container.querySelectorAll(".sheet .seg button")].find((b) => b.textContent === "Dark") ?? null);
    expect(repo.setSettings).toHaveBeenCalledWith({ mode: "dark" });
    expect(document.documentElement.dataset).toMatchObject({ mode: "dark", theme: "night" });
  });

  it("marks the item finished through the repo", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(byText(".goalcard .chip", "Mark as finished"));
    expect(repo.updateDoc).toHaveBeenCalledWith("d1", { done: true });
  });

  it("mounts and unmounts cleanly under StrictMode", async () => {
    await render(<StrictMode><ReaderScreen docId="d1" /></StrictMode>);
    expect(document.querySelectorAll(".kit-toolbar").length).toBe(1);
    expect([...document.head.querySelectorAll<HTMLElement>("style[data-kit]")].map((s) => s.dataset.kit).sort()).toEqual(["marks", "reader"]); // one of each
    await unmount();
    expect(document.querySelectorAll(".kit-toolbar, .kit-pop, .kit-toast").length).toBe(0);
    expect(document.head.querySelectorAll("style[data-kit]").length).toBe(0);
    expect(document.documentElement.dataset.look).toBeUndefined();
    expect(document.documentElement.dataset.panel).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--pr")).toBe("");
  });
});

describe("Links into the reader", () => {
  it("#/read/<id>?at=<place> opens there instead of where you stopped, then forgets the address", async () => {
    history.replaceState(null, "", "#/read/d1?at=48&x=Scribes%20left");
    repo.getPosition.mockResolvedValue({ docId: "d1", offset: 5, snippet: "is a small", updatedAt: 5 });
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { await settle(500); });
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
    await act(async () => { await settle(1200); });
    expect(location.hash).toBe("#/read/d1");
  });

  it("the panel a mood opens is open for this visit only", async () => {
    const shown = async () => { await render(<ReaderScreen docId="d1" />); await act(async () => { await settle(50); }); return q('.strip button[title^="Side panel"]')!.getAttribute("aria-expanded"); };
    history.replaceState(null, "", "#/read/d1?preset=focused");
    expect(await shown()).toBe("true");
    await unmount();
    history.replaceState(null, "", "#/read/d1");
    expect(await shown()).toBe("false");
    await click(q('.strip button[title^="Side panel"]')); // opened by hand: open the next time too
    await unmount();
    expect(await shown()).toBe("true");
  });

  it("?preset= puts a mood's ways to read on for this visit only", async () => {
    history.replaceState(null, "", "#/read/d1?preset=focused");
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { await settle(50); });
    expect(repo.setSettings).not.toHaveBeenCalled(); // the saved settings stay as they were
    expect(tab("Notepad")!.getAttribute("aria-selected")).toBe("true"); // Focused opens the notes beside the text
  });

  it("?do= starts with a command", async () => {
    history.replaceState(null, "", "#/read/d1?do=focus");
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { await settle(50); });
    expect(document.documentElement.dataset.focus).toBe("on");
  });
});

describe("Reading on another device", () => {
  const there = { docId: "d1", offset: 700, snippet: "word seven hundred", progress: 0.6, updatedAt: 900, by: "phone" };
  const LONG = { ...DOC, html: Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i} has quite a few words in it so that there is somewhere to go.</p>`).join("") };

  it("goes to a newer place from another device just after opening, with a way back", async () => {
    repo.getDoc.mockResolvedValue(LONG);
    repo.getPosition.mockResolvedValueOnce(undefined).mockResolvedValue(there);
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { await settle(50); });
    expect(toastText()).toContain("Moved to where you stopped on your other device");
    expect(toastText()).toContain("Go back");
  });

  it("asks first once you have started reading here, and never about its own place", async () => {
    repo.getDoc.mockResolvedValue(LONG);
    let answer: (p: unknown) => void = () => {};
    repo.getPosition.mockResolvedValueOnce(undefined).mockImplementation(() => new Promise((ok) => { answer = ok; }));
    await render(<ReaderScreen docId="d1" />);
    window.dispatchEvent(new Event("wheel"));
    await act(async () => { answer(there); await settle(20); });
    expect(byText(".rx-offer", "You’re at 60% on your other device.")).not.toBeNull();
    await click(byText(".rx-offer button", "Go there"));
    expect(byText(".rx-offer", "other device")).toBeNull();
    await unmount();
    repo.getPosition.mockReset().mockResolvedValueOnce(undefined).mockResolvedValue({ ...there, by: "this-device" });
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { await settle(30); });
    expect(container.textContent + toastText()).not.toContain("other device");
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
    await click(byText(".strip .chip", "Side panel"));
    expect(ds.panel).toBe("over");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(ds.panel).toBe("closed");
    await click(byText(".strip .chip", "Side panel"));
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
    expect(editor.insertBlocks).toHaveBeenCalledWith([{ type: "quoteCard", attrs: expect.objectContaining({ text: "pencil", title: DOC.title, docId: "d1" }) }]);
    expect(editor.flush).toHaveBeenCalled();
    expect(tab("Notepad")!.getAttribute("aria-selected")).toBe("true");
    expect(toastText()).toBe("Added to your notepad");
  });

  it("the same words reuse their highlight instead of making a second one", async () => {
    await render(<ReaderScreen docId="d1" />);
    select("small sound");
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="tonotepad"]')!.click(); await settle(80); });
    expect(repo.putHighlight).not.toHaveBeenCalled();
    expect(editor.insertBlocks).toHaveBeenCalledWith([{ type: "quoteCard", attrs: expect.objectContaining({ highlightId: "h1" }) }]);
  });

  it("Insert my highlights adds them all in reading order", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(byText(".rp-np-head .kit-btn", "Insert my highlights"));
    await act(async () => { await settle(); });
    expect(editor.insertBlocks).toHaveBeenCalledWith([{ type: "quoteCard", attrs: expect.objectContaining({ highlightId: "h1", title: DOC.title, docId: "d1" }) }]);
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
  // How far they are goes with the place (lib/repo keeps the item’s progress from it).
  const progresses = () => repo.setPosition.mock.calls.map((c) => c[0].progress);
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
    // The reader only counts a scroll that moved the page (not one it made itself).
    Object.defineProperty(window, "scrollY", { configurable: true, value: -top });
    await act(async () => { window.dispatchEvent(new Event("scroll")); await settle(400); });
  }
  beforeEach(() => {
    repo.getPosition.mockResolvedValue(SAVED);
    repo.listHighlights.mockResolvedValue([EARLY]);
    repo.listWords.mockResolvedValue([WORD]);
  });
  afterEach(() => {
    delete (document as unknown as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
  });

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
    // (Put there again while the layout settles, never anywhere else.)
    expect(scrolls().length).toBeGreaterThan(0);
    for (const call of scrolls()) expect(call).toEqual([0, 1000 + 17 * 10 + window.scrollY - 72]);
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
    // An open card holds the look as it is, so it is closed first.
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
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
    const clipped = docToMarkdown({ type: "doc", content: editor.insertBlocks.mock.calls[0][0] });
    expect(clipped).toContain("Pencils make a sound.");
    expect(clipped).toContain("[Pencil facts](https://example.com/p)");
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
    // A long book goes as passages from all over it (ask/material.ts), from the start: the picked words aren't sent.
    expect(whole).toEqual([expect.objectContaining({ label: "Part of the article (only parts of it)", text: expect.stringContaining("candour again. The very start.") })]);
    expect(q(".rp-passage")!.textContent).toContain("candour");

    const asked = await send("What does this mean?");
    expect(asked.map((c) => c.label)).toEqual(["Selected passage", "Part of the article (only parts of it)"]);
    expect(asked[1].text).toContain("The late candour line.");
    expect(q(".rp-passage")).toBeNull();

    // Two follow-ups on, it is still about the same part of the book.
    await send("Why?");
    const followUp = await send("And then?");
    expect(followUp.map((c) => c.label)).toEqual(["Part of the article (only parts of it)"]);
    expect(followUp[0].text).toContain("The late candour line.");
  });

  it.each([
    ["not-set-up", "AI isn’t set up here yet", "Open Settings"],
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
    if (code === "not-set-up" || code === "off") expect(box.querySelector("a")!.getAttribute("href")).toBe("#/settings?section=ai");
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
    ai.useAiSettings.mockReturnValue({ enabled: false, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: true });
    repo.getDoc.mockResolvedValue({ ...DOC, goal: "Learn about pencils" });
    ai.askAi.mockResolvedValue({ text: "Yes.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    expect(q(".rp-ask .rp-state")!.textContent).toContain("AI is switched off");
    expect(q<HTMLAnchorElement>(".rp-ask .rp-state a")!.getAttribute("href")).toBe("#/settings?section=ai");
    // One true sentence: nothing about what is sent, no field to type in and no count. Copying still works.
    expect(q(".rp-ask")!.textContent).not.toMatch(/is sent|Ask about this article|Today:/);
    expect(q("#rp-ask-input")).toBeNull();
    expect(byText(".rp-ask .kit-btn", "Copy for ChatGPT")).not.toBeNull();
    await act(async () => { byText(".goalcard .chip", "Am I on track?")!.click(); await settle(); });
    expect(ai.askAi).toHaveBeenCalledWith(expect.objectContaining({ task: "goal", prompt: expect.stringMatching(/^Am I on track for my goal: Learn about pencils\n/) }), expect.any(Function));
  });

  const ANSWER = { text: "Yes.", sources: [], engine: "openai", modelName: "GPT-6 Luna" };
  const send = async (words: string) => {
    await type(q<HTMLTextAreaElement>("#rp-ask-input")!, words);
    await act(async () => { q<HTMLFormElement>(".rp-composer")!.requestSubmit(); await settle(); });
  };
  const chips = () => [...container.querySelectorAll(".rp-chip")].map((c) => c.textContent);
  const askAbout = async (words: string) => {
    select(words);
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="ask"]')!.click(); await settle(); });
  };

  it("with only selected words allowed and none selected, offers nothing and sends nothing", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, ai: { ...SETTINGS.ai, share: "passage" } });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    expect(chips()).toEqual([]);
    await send("Who is Tomas?");
    expect(ai.askAi).not.toHaveBeenCalled();
    expect(q(".rp-ask [role=alert]")!.textContent).toContain("Select some words first");
    expect(q(".rp-ask [role=alert] a")!.getAttribute("href")).toBe("#/settings?section=privacy");
    expect(q<HTMLTextAreaElement>("#rp-ask-input")!.value).toBe("Who is Tomas?");
    await askAbout("pencil");
    expect(q(".rp-ask [role=alert]")).toBeNull();
    expect(chips()).toEqual(["Explain this passage"]);
  });

  it("an item without text is not asked about, unless the web is searched", async () => {
    repo.getDoc.mockResolvedValue({ ...DOC, html: '<p><img src="data:," alt=""></p>' });
    ai.askAi.mockResolvedValue(ANSWER);
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    expect(q(".rp-empty")!.textContent).toContain("There’s no text here to ask about.");
    expect(chips()).toEqual([]);
    await send("What is this?");
    expect(ai.askAi).not.toHaveBeenCalled();
    await act(async () => { q<HTMLTextAreaElement>("#rp-ask-input")!.focus(); });
    await click(q('[aria-label="Search the web"]'));
    await send("What is this?");
    expect(ai.askAi).toHaveBeenCalledTimes(1);
  });

  it("after an answer a newly picked passage can be explained with one press, and the tab says the chat is kept", async () => {
    ai.askAi.mockResolvedValue(ANSWER);
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    expect(q(".rp-ask")!.textContent).not.toContain("Kept with this item");
    await send("One?");
    expect(q(".rp-turn")!.textContent).toContain("Kept with this item. Clip what you want in your notes.");
    expect(chips()).toEqual([]);
    await askAbout("pencil");
    expect(chips()).toEqual(["Explain this passage"]);
  });

  it("a stopped question can be asked again or changed", async () => {
    ai.askAi.mockImplementationOnce((req: { signal: AbortSignal }) => new Promise((_r, reject) => { req.signal.addEventListener("abort", () => reject(Object.assign(new Error("stop"), { name: "AbortError" }))); }));
    ai.askAi.mockResolvedValue(ANSWER);
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await send("Why pencils?");
    await click(q('.chat-round[aria-label="Stop"]'));
    await act(async () => { await settle(); });
    await click(byText(".rp-turn .kit-btn", "Edit question"));
    expect(q<HTMLTextAreaElement>("#rp-ask-input")!.value).toBe("Why pencils?");
    await act(async () => { byText(".rp-turn .kit-btn", "Ask again")!.click(); await settle(); });
    expect(ai.askAi.mock.calls[1][0]).toMatchObject({ prompt: "Why pencils?" });
  });

  it("keeps the conversation when the window changes its look, and lets an answer arrive; leaving the item ends it", async () => {
    let arrive!: (r: typeof ANSWER) => void, signal!: AbortSignal;
    ai.askAi.mockImplementationOnce((req: { signal: AbortSignal }) => new Promise((ok) => { signal = req.signal; arrive = ok; }));
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await send("Why pencils?");
    await resize(375);
    expect(q(".rd-pocket")).not.toBeNull();
    expect(signal.aborted).toBe(false);
    await click(q('.tabbar [aria-label="Ask AI"]'));
    await act(async () => { arrive(ANSWER); await settle(); });
    expect(q(".rp-turn .rp-q")!.textContent).toContain("Why pencils?");
    expect(q(".rp-answer")!.textContent).toBe("Yes.");
    ai.askAi.mockImplementationOnce((req: { signal: AbortSignal }) => new Promise(() => { signal = req.signal; }));
    await send("More?");
    await unmount();
    expect(signal.aborted).toBe(true);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.tabbar [aria-label="Ask AI"]'));
    expect(q(".rp-turn")).toBeNull();
  });

  it("asking makes the panel tall on a phone, and so does the field", async () => {
    setWidth(375);
    ai.askAi.mockResolvedValue(ANSWER);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.tabbar [aria-label="Ask AI"]'));
    expect(q(".rp-host.is-full")).toBeNull();
    await act(async () => { byText(".rp-chip", "Summarise")!.click(); await settle(); });
    expect(q(".rp-host.is-full")).not.toBeNull();
    // A real press moves the focus to the button first; jsdom's click() doesn't. Without this, the field may still
    // hold the focus the panel gave it (a moment after opening), and focusing it again would say nothing.
    await act(async () => { q<HTMLButtonElement>('.rp-grip [aria-label="Make the panel smaller"]')!.focus(); });
    await click(q('.rp-grip [aria-label="Make the panel smaller"]'));
    expect(q(".rp-host.is-full")).toBeNull();
    await act(async () => { q<HTMLTextAreaElement>("#rp-ask-input")!.focus(); });
    expect(q(".rp-host.is-full")).not.toBeNull();
  });

  it("after Ask AI the notes button still opens the notes", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    const notes = () => q('.tabbar [aria-label^="Notes and highlights"]');
    await click(q('.tabbar [aria-label="Ask AI"]'));
    await click(q('.rp [aria-label="Close panel"]'));
    await click(notes());
    expect(tab("Notepad")!.getAttribute("aria-selected")).toBe("true");
    await click(tab("Highlights"));
    await click(q('.rp [aria-label="Close panel"]'));
    await click(notes());
    expect(tab("Highlights")!.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps to “only words you select” from the very first press, before the screen has the choice", async () => {
    ai.useAiSettings.mockReturnValue({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: true });
    repo.getSettings.mockResolvedValue({ ...SETTINGS, ai: { ...SETTINGS.ai, share: "passage" } });
    repo.getDoc.mockResolvedValue({ ...DOC, goal: "Learn about pencils" });
    ai.askAi.mockResolvedValue({ text: "Yes.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await act(async () => { byText(".goalcard .chip", "Am I on track?")!.click(); await settle(); });
    // The goal alone gives nothing to judge by, so nothing at all goes out, and the tab says what is missing.
    expect(ai.askAi).not.toHaveBeenCalled();
    expect(q(".rp-ask [role=alert]")!.textContent).toContain("Select some words first");
  });

  it("sends nothing of a story from beyond the place being read", async () => {
    repo.getDoc.mockResolvedValue({ ...DOC, kind: "book", goal: "Enjoy it" });
    ai.askAi.mockResolvedValue({ text: "Yes.", sources: [], engine: "openai", modelName: "GPT-6 Luna" });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await act(async () => { byText(".goalcard .chip", "Am I on track?")!.click(); await settle(); });
    const read = ai.askAi.mock.calls[0][0].context.at(-1);
    expect(read.label).toMatch(/^What has been read so far/);
    expect(read.text).toContain("pencil makes");
    expect(read.text).not.toContain("Scribes");
  });

  it("sends nothing of an item that is kept away from the AI, and says so", async () => {
    repo.getDoc.mockResolvedValue({ ...DOC, noAi: true, goal: "Learn about pencils" });
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    expect(q(".rp-ask .rp-state")!.textContent).toContain("kept away from AI");
    expect(q(".rp-composer")).toBeNull();
    await act(async () => { byText(".goalcard .chip", "Am I on track?")!.click(); await settle(); });
    expect(ai.askAi).not.toHaveBeenCalled();
    await click(q('.s-more [aria-label="More"]'));
    expect(byText(".rd-menu [role=menuitem]", "Copy for ChatGPT")).toBeNull();
    await act(async () => { byText(".rp-state .kit-btn", "Let AI help with it again")!.click(); await settle(); });
    expect(repo.updateDoc).toHaveBeenCalledWith("d1", { noAi: undefined });
  });

  it("keeps an item away from the AI from the place where it is asked", async () => {
    await render(<ReaderScreen docId="d1" />);
    await openAsk();
    await act(async () => { byText(".rp-ask button", "Keep this item away from AI")!.click(); await settle(); });
    expect(repo.updateDoc).toHaveBeenCalledWith("d1", { noAi: true });
    expect(toastText()).toContain("Nothing of it will be sent");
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

  it.each([["Search", "#rp-search-input"], ["Ask AI", "#rp-ask-input"]])("the button or menu entry “%s” puts the cursor where one types", async (name, field) => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    let press = q(`[aria-label="${name}"]`);
    if (!press) { await click(q('[aria-label="More"]')); press = byText("[role=menuitem]", name, document.body); }
    await act(async () => { press!.click(); await settle(120); });
    expect(document.activeElement).toBe(q(field));
  });

  it("so does Ask AI for selected words", async () => {
    await render(<ReaderScreen docId="d1" />);
    select("pencil");
    await act(async () => { document.querySelector<HTMLElement>('.kit-toolbar [data-act="ask"]')!.click(); await settle(120); });
    expect(document.activeElement).toBe(q("#rp-ask-input"));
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
    expect(sheet().textContent).toContain("Wide screen");
    await click(byText(".lay-seg button", "Research", sheet()));
    let saved = repo.setSettings.mock.calls.at(-1)![0].layouts;
    expect(saved.wide).toMatchObject({ preset: "research", side: 0.38, tabs: ["ask", "search", "notepad", "highlights"], contents: true });
    expect(saved.phone).toEqual(defaultLayouts().phone);
    expect(q(".rx-offer")!.textContent).toContain("Research layout");
    const names = () => [...container.querySelectorAll(".rp-tablist [role=tab]")].map((t) => t.textContent?.replace(/\d+$/, ""));
    expect(names()).toEqual(["Ask AI", "Search", "Notepad", "Highlights"]);

    await click(q('[aria-label="Move Search up"]'));
    expect(names()).toEqual(["Search", "Ask AI", "Notepad", "Highlights"]);
    saved = repo.setSettings.mock.calls.at(-1)![0].layouts;
    expect(saved.wide.preset).toBe("custom");

    await click(byText(".lay-reset .kit-btn", "Reset this screen size"));
    expect(repo.setSettings.mock.calls.at(-1)![0].layouts.wide).toEqual(defaultLayouts().wide);
    expect(names()).toEqual(["Notepad", "Highlights", "Ask AI", "Search"]);
    await click(byText(".rx-offer button", "Undo"));
    expect(repo.setSettings.mock.calls.at(-1)![0].layouts.wide.tabs).toEqual(["search", "ask", "notepad", "highlights"]);
    expect(q(".rx-offer")).toBeNull();
  });

  it("each size keeps its own text width, and phones only offer their own presets", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.top [aria-label="More"]'));
    await click(byText(".rd-menu [role=menuitem]", "Layout…"));
    const sheet = q('[role="dialog"][aria-labelledby="lay-title"]')!;
    expect([...sheet.querySelectorAll('[aria-label="Ready-made"] button')].map((b) => b.textContent)).toEqual(["Default", "Focus"]);
    await click(byText(".lay-seg button", "Small", sheet));
    expect(repo.setSettings.mock.calls.at(-1)![0].layouts.phone.textWidth).toBe("wide");
    expect(document.documentElement.dataset.width).toBe("wide");
  });

  it("a hidden bottom button stays reachable from the ⋯ menu", async () => {
    repo.getSettings.mockResolvedValue({ ...SETTINGS, layouts: { ...defaultLayouts(), phone: { ...defaultLayouts().phone, bar: ["listen", "aa"] } } });
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    expect(q('.tabbar [aria-label^="Notes and highlights"]')).toBeNull();
    await click(q('.top [aria-label="More"]'));
    await click(byText(".rd-menu [role=menuitem]", "Notes and highlights"));
    expect(q(".rp-host.is-open")).not.toBeNull();
  });

  it("the ⋯ menu leaves out what the bars show and what nothing handles", async () => {
    const names = () => [...container.querySelectorAll(".rd-menu [role=menuitem]")].map((b) => b.textContent);
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.top [aria-label="More"]'));
    for (const there of ["Ways to read", "Notes and highlights", "Ask AI", "Reading settings", "Listen"]) expect(names()).not.toContain(there);
    expect(names()).toEqual(expect.arrayContaining(["Contents", "Search", "Focus mode", "Mark as finished", "Layout…"]));
    expect(container.querySelectorAll(".rd-menu [role=separator]").length).toBe(3); // short groups
    await unmount();
    setWidth(1280);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.s-more [aria-label="More"]'));
    for (const there of ["Contents", "Ways to read", "Focus mode", "Layout…"]) expect(names()).not.toContain(there); // in the rail
    expect(names()).toEqual(expect.arrayContaining(["Search", "Notes and highlights", "Ask AI", "Mark as finished"]));
  });
});

describe("The Back button", () => {
  // What Android's Chrome has: made while something is open, it hears of Back instead of the page being left.
  const armed: { onclose: (() => void) | null; gone: boolean }[] = [];
  const back = async () => { const w = armed.filter((x) => !x.gone).at(-1); expect(w).toBeDefined(); w!.gone = true; await act(async () => { w!.onclose?.(); await settle(); }); };
  const waiting = () => armed.filter((w) => !w.gone).length;
  beforeEach(() => {
    armed.length = 0;
    vi.stubGlobal("CloseWatcher", class { onclose = null; gone = false; constructor() { armed.push(this); } destroy() { this.gone = true; } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("closes what is open, one step at a time, and only then leaves", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    expect(waiting()).toBe(0); // nothing is open: Back leaves the reader
    await click(q('[aria-label="Reading settings"]'));
    await click(q(".sheet .pill[data-opens=font]"));
    expect(q(".sheet .back")).not.toBeNull();
    await back();
    expect(q(".sheet .back")).toBeNull();
    expect(q(".sheet.is-open")).not.toBeNull();
    await back();
    expect(q(".sheet.is-open")).toBeNull();
    expect(waiting()).toBe(0);
  });

  it("closes the panel from inside a text field too", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.tabbar [aria-label="Ask AI"]'));
    const field = q<HTMLTextAreaElement>(".rp textarea")!;
    field.focus();
    await back();
    expect(q(".rp-host.is-open")).toBeNull();
    expect(waiting()).toBe(0);
  });
});

describe("Pocket sheets and focus", () => {
  it("Esc closes a sheet first, then leaves focus mode", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    const ds = document.documentElement.dataset;
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true })); });
    await click(q('[aria-label="Reading settings"]'));
    expect(q(".sheet.is-open")).not.toBeNull();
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
    await click(q('.tabbar [aria-label^="Notes and highlights"]'));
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

describe("the reading place", () => {
  const LONG = { ...DOC, html: Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i} has quite a few words in it so that there is somewhere to go.</p>`).join("") };
  const there = { docId: "d1", offset: 700, snippet: "word seven hundred", progress: 0.6, updatedAt: 900, by: "phone" };
  const later = () => act(async () => { await settle(50); });

  it("opening a highlight says nothing about another device when the place was last written there", async () => {
    repo.getDoc.mockResolvedValue(LONG);
    repo.getPosition.mockResolvedValue(there);
    history.replaceState(null, "", "#/read/d1?h=h1");
    await render(<ReaderScreen docId="d1" />);
    await later();
    expect(container.textContent + toastText()).not.toContain("other device");
  });

  it("lets what answers a press go before the further place, which comes back afterwards", async () => {
    repo.getDoc.mockResolvedValue(LONG);
    repo.getPosition.mockResolvedValue({ ...there, by: "this-device", other: { offset: 3000, snippet: "Paragraph 40", progress: 0.7, updatedAt: 800, by: "phone" } });
    await render(<ReaderScreen docId="d1" />);
    await later();
    await click(q(".help-btn"));
    await click(byText(".rescue button", "I lost focus"));
    await later();
    expect(byText(".rx-offer", "One sentence at a time")).not.toBeNull();
    await click(q('.rx-offer [aria-label="Not now"]'));
    expect(byText(".rx-offer", "You’re at 70% on your other device.")).not.toBeNull();
  });

  it("offers the further place this device's own reading replaced, and forgets it when asked to stay", async () => {
    repo.getDoc.mockResolvedValue(LONG);
    repo.getPosition.mockResolvedValue({ ...there, offset: 0, snippet: "", by: "this-device", other: { offset: 3000, snippet: "Paragraph 40", progress: 0.7, updatedAt: 800, by: "phone" } });
    await render(<ReaderScreen docId="d1" />);
    await later();
    expect(byText(".rx-offer", "You’re at 70% on your other device.")).not.toBeNull();
    await click(q('.rx-offer [aria-label="Stay here"]'));
    expect(q(".rx-offer")).toBeNull();
    expect(repo.dropOtherPlace).toHaveBeenCalledWith("d1");
  });

  it("keeps the phone look on a phone turned on its side", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse"), media: query, addEventListener() {}, removeEventListener() {} }));
    Object.defineProperty(window, "screen", { configurable: true, value: { width: 390, height: 844 } });
    try {
      setWidth(844); setHeight(390);
      await render(<ReaderScreen docId="d1" />);
      expect(q(".rd-pocket")).not.toBeNull();
    } finally { vi.unstubAllGlobals(); Object.defineProperty(window, "screen", { configurable: true, value: { width: 1280, height: 800 } }); }
  });

  it("does not change the look while something is being typed", async () => {
    setWidth(375);
    await render(<ReaderScreen docId="d1" />);
    await click(q('.tabbar [aria-label="Ask AI"]'));
    const field = q<HTMLTextAreaElement>(".rp textarea")!;
    await type(field, "Why does it");
    field.focus();
    await resize(1100);
    expect(q(".rd-pocket")).not.toBeNull();
    expect(q<HTMLTextAreaElement>(".rp textarea")!.value).toBe("Why does it");
  });

  it("keeps what was typed in the Ask field when the app is closed before it was sent", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(q(".rp-edge"));
    await click(tab("Ask"));
    await type(q<HTMLTextAreaElement>(".rp textarea")!, "Why does it matter");
    await unmount();
    await render(<ReaderScreen docId="d1" />);
    await later();
    if (!tab("Ask")) await click(q(".rp-edge"));
    await click(tab("Ask"));
    expect(q<HTMLTextAreaElement>(".rp textarea")!.value).toBe("Why does it matter");
  });

  it("follows a link to a highlight once, not again when the view is built anew", async () => {
    const marks = installHighlightAPI();
    history.replaceState(null, "", "#/read/d1?h=h1");
    await render(<ReaderScreen docId="d1" />);
    await act(async () => { await settle(500); });
    expect(marks.has("kit-flash")).toBe(true);
    await act(async () => { await settle(2000); });
    await resize(375);
    expect(q(".rd-pocket")).not.toBeNull();
    await act(async () => { await settle(500); });
    expect(marks.has("kit-flash")).toBe(false);
    await unmount();
    removeHighlightAPI();
  });
});

describe("on a phone", () => {
  beforeEach(() => setWidth(390));
  const meta = () => q(".rd-pocket .meta")!.textContent;
  const settingsSheet = () => q('[role=dialog][aria-label="Reading settings"]')!;
  const parts = () => [...settingsSheet().querySelectorAll(".parts button")].map((b) => [b.textContent, b.getAttribute("aria-current")]);

  it("says no date under the title when the text has none", async () => {
    repo.getDoc.mockResolvedValue({ ...DOC, published: "", addedAt: Date.UTC(2026, 11, 5) });
    await render(<ReaderScreen docId="d1" />);
    expect(meta()).not.toContain("2026");
    await unmount();
    repo.getDoc.mockResolvedValue({ ...DOC, published: "1919-05-10" });
    await render(<ReaderScreen docId="d1" />);
    expect(meta()).toContain("1919");
  });

  it("names no key when focus mode goes on", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(q('[aria-label="More"]'));
    await click(byText('[role="menuitem"]', "Focus mode"));
    expect(toastText()).toBe("Focus mode on");
  });

  it("opens the reading settings on the letters, with the other parts by name", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(q('.tabbar [aria-label="Reading settings"]'));
    const first = settingsSheet().querySelector(".spage")!;
    expect(first.querySelector('[aria-label="Font size"]')).not.toBeNull();
    expect(parts()).toEqual([["Text", "true"], ["Colours", null], ["More", null]]);
    await click(byText(".parts button", "Colours", settingsSheet()));
    expect(parts().map((p) => p[1])).toEqual([null, "true", null]);
    // It opens on the letters again.
    await click(q(".sheet .handle"));
    await click(q('.tabbar [aria-label="Reading settings"]'));
    expect(parts()[0]).toEqual(["Text", "true"]);
  });

  it("offers no choice of width that would change nothing", async () => {
    await render(<ReaderScreen docId="d1" />);
    expect(settingsSheet().querySelector('[aria-label="Column width"]')).toBeNull();
    await unmount();
    setWidth(600);
    await render(<ReaderScreen docId="d1" />);
    expect(settingsSheet().querySelector('[aria-label="Column width"]')).not.toBeNull();
  });

  it("dims with two buttons, so that a swipe can’t do it", async () => {
    await render(<ReaderScreen docId="d1" />);
    expect(settingsSheet().querySelector("input[type=range]")).toBeNull();
    await click(q('[aria-label="Dimmer"]'));
    expect(repo.setSettings).toHaveBeenLastCalledWith({ dim: 0.1 });
    await click(q('[aria-label="Brighter"]'));
    expect(repo.setSettings).toHaveBeenLastCalledWith({ dim: 0 });
  });

  it("keeps a page colour chosen upright after the phone is turned", async () => {
    await render(<ReaderScreen docId="d1" />);
    await click(q('.tone-cards [aria-label="Cream"], .tone-cards button:nth-child(2)'));
    const { tones } = repo.setSettings.mock.calls.at(-1)![0];
    expect([tones.pocket.light, tones.studio.light]).toEqual(["cream", "cream"]);
  });

  it("keeps Finished a quiet line once it is, with the way back beside it", async () => {
    repo.getDoc.mockResolvedValue({ ...DOC, done: true });
    await render(<ReaderScreen docId="d1" />);
    expect(q(".end .done")).toBeNull();
    expect(q(".end .finished")!.textContent).toBe("Finished");
    await click(byText(".end button", "Mark as not finished"));
    expect(repo.updateDoc).toHaveBeenLastCalledWith("d1", { done: false });
  });
});

describe("the end of a text on a desktop", () => {
  it("asks about a question only when one was written", async () => {
    await render(<ReaderScreen docId="d1" />);
    expect(q(".end p")!.textContent).toBe("You reached the end.");
    await unmount();
    repo.getDoc.mockResolvedValue({ ...DOC, goal: "Learn about pencils" });
    await render(<ReaderScreen docId="d1" />);
    expect(q(".end p")!.textContent).toBe("You reached the end. Did it answer your question?");
  });
});
