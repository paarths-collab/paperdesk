import "fake-indexeddb/auto";
// Test helpers (not part of the app). Use with:
//   vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { vi } from "vitest";
import { act, useEffect, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Double, Group, Traces } from "../lib/duplicates";
import type { Imported, Progress } from "../lib/import";
import { DEFAULT_READING } from "../lib/reading";
import type { Doc, Folder, Note, Settings } from "../lib/types";

export const SETTINGS: Settings = {
  mode: "light", size: 19, leading: "normal", width: "normal", justify: false, look: "auto",
  tones: {
    pocket: { light: "white", dark: "black", eyesafe: "amber" },
    studio: { light: "paper", dark: "night", eyesafe: "ember" },
    app: { light: "white", dark: "night", eyesafe: "amber" },
  },
  font: { pocket: "sourceserif", studio: "literata" }, dim: 0,
  colors: ["yellow", "mint", "blue", "pink", "purple"], ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false }, updatedAt: 0, ...DEFAULT_READING, setupAt: 1,
};

export function makeDoc(over: Partial<Doc> = {}): Doc {
  return {
    id: "d1", kind: "article", title: "A title", author: "", siteName: "example.com", url: "https://example.com/a",
    sourceKey: "url:example.com/a", html: "<p>Hello</p>", text: "Hello", words: 500, leadImage: "", published: "",
    summary: "", genre: "General", tags: [], userSet: {}, previewOnly: false, folderId: "", extractor: "test",
    addedAt: 1, openedAt: 0, progress: 0, done: false, updatedAt: 1, deleted: false, ...over,
  };
}

export function makeFolder(over: Partial<Folder> = {}): Folder {
  return { id: "f1", name: "Folder", parentId: "", created: 1, updatedAt: 1, deleted: false, ...over };
}

export function makeNote(over: Partial<Note> = {}): Note {
  return { id: "n1", title: "A note", doc: { type: "doc", content: [{ type: "paragraph" }] }, text: "A note", pinned: false, docId: "", tags: [], quotes: [], created: 1, updatedAt: 1, deleted: false, ...over };
}

/** Stands in for src/lib/ai.ts's AiError in screen tests. */
export class TestAiError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

const ReaderStub = ({ docId }: { docId: string }) => <div data-testid="reader">Reading {docId}</div>;

export function makeDeps() {
  // A simple stand-in for Dexie's liveQuery hook: runs the query once per deps change.
  function useLive<T>(query: () => Promise<T> | T, deps: unknown[], initial: T): T {
    const [v, setV] = useState<T>(initial);
    useEffect(() => {
      let live = true;
      Promise.resolve(query()).then((x) => { if (live) setV(x); });
      return () => { live = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
    return v;
  }
  const listDocs = vi.fn(async () => [] as Doc[]);
  const hearts = new Set<string>();
  return {
    listHearts: vi.fn(async () => [...hearts]),
    setHeart: vi.fn(async (key: string, on: boolean) => { if (on) hearts.add(key); else hearts.delete(key); }),
    listDocs,
    docTitles: vi.fn(async () => (await listDocs()).map(({ id, title, noAi }) => ({ id, title, noAi }))),
    docLocks: vi.fn(async () => (await listDocs()).map(({ id, noAi }) => ({ id, noAi }))),
    docFolders: vi.fn(async () => [] as Pick<Doc, "id" | "folderId">[]),
    keepNoteVersion: vi.fn(async () => {}),
    docPlaces: vi.fn(async () => (await listDocs()).map(({ id, title, noAi, folderId, tags, deleted }) => ({ id, title, noAi, folderId, tags, deleted }))),
    getDoc: vi.fn(async () => undefined),
    findBySource: vi.fn(async (_key: string): Promise<Doc | undefined> => undefined),
    findRemoved: vi.fn(async (_key: string): Promise<Doc | undefined> => undefined),
    saveDoc: vi.fn(async (d: Partial<Doc>) => makeDoc({ ...d, id: "new1" })),
    updateDoc: vi.fn(async (id: string, p: Partial<Doc>) => makeDoc({ id, ...p })),
    removeDoc: vi.fn(async () => {}),
    allHighlights: vi.fn(async () => []),
    getSettings: vi.fn(async () => SETTINGS),
    setSettings: vi.fn(async (p: Partial<Settings>) => ({ ...SETTINGS, ...p })),
    takeLook: vi.fn(async () => {}),
    DEFAULT_SETTINGS: SETTINGS,
    listFolders: vi.fn(async () => [] as Folder[]),
    createFolder: vi.fn(async (name: string, parentId = "") => makeFolder({ id: "f-new", name, parentId })),
    renameFolder: vi.fn(async (id: string, name: string) => makeFolder({ id, name })),
    moveFolder: vi.fn(async (id: string, parentId: string) => makeFolder({ id, parentId })),
    removeFolder: vi.fn(async () => ({ items: 0, folders: 0 })),
    moveDocs: vi.fn(async (ids: string[]) => ids.length),
    longMatches: vi.fn(async () => new Map<string, unknown>()),
    searchTexts: vi.fn(async function* () { /* nothing found */ }),
    ...studyDeps(),
    ...fileDeps(),
    askData: vi.fn(async (): Promise<{ data: unknown; by: string }> => { throw new TestAiError("not-set-up", "AI isn’t set up yet."); }),
    listNotes: vi.fn(async () => [] as Note[]),
    getNote: vi.fn(async (_id: string): Promise<Note | undefined> => undefined),
    newNote: vi.fn(() => makeNote({ id: "n-new", title: "", text: "", created: 0, updatedAt: 0 })),
    saveNote: vi.fn(async (d: Pick<Note, "id" | "title" | "doc" | "text">): Promise<Note | undefined> => makeNote(d)),
    pinNote: vi.fn(async (id: string, pinned: boolean): Promise<Note | undefined> => makeNote({ id, pinned })),
    removeNote: vi.fn(async (_id: string) => {}),
    restoreNote: vi.fn(async (id: string): Promise<Note | undefined> => makeNote({ id })),
    useLive,
    isCloudConfigured: vi.fn(() => false),
    signIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    useSession: vi.fn(() => ({ ready: true, userId: null as string | null, email: null as string | null, local: true })),
    startSync: vi.fn(),
    syncNow: vi.fn(async () => {}),
    useSyncStatus: vi.fn(() => ({ state: "local" as const, lastSyncedAt: null })),
    exportFiles: vi.fn(async () => [new Blob(["{}"], { type: "application/json" })]),
    exportNotesMarkdown: vi.fn(async () => new Blob(["# Notes"], { type: "text/markdown" })),
    importAll: vi.fn(async () => ({ docs: 2, highlights: 3, notes: 1 })),
    fetchPage: vi.fn(async (url: string) => ({ html: "<html><body><p>x</p></body></html>", url })),
    extractArticle: vi.fn(async (_html: string, url: string) => result({ url })),
    extractPasted: vi.fn(async (_html: string, link?: string) => result({ url: link || "", extractor: "paste" })),
    pdfToResult: vi.fn(async () => ({ ...result({ url: "" }), sourceKey: "pdf:a.pdf:10", pages: 3 })),
    sanitizeArticle: vi.fn((html: string) => html),
    sourceKeyForUrl: vi.fn((u: string) => "url:" + u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")),
    classify: vi.fn(() => ({ genre: "Science", tags: ["space"], summary: "A summary.", level: "Easy" })),
    GENRES: ["Science", "History", "General"],
    readerScreen: { get: () => ReaderStub, reset: () => {} },
    applyAppearance: vi.fn(),
    mirrorAppearance: vi.fn(),
    // Step 2: AI (src/lib/ai.ts). By default AI isn't available, as on a machine without the key.
    askAi: vi.fn(async (): Promise<{ text: string; sources: { title: string; url: string }[]; engine: "openai" | "codex" | "claude"; modelName: string }> => { throw new TestAiError("not-set-up", "AI isn’t set up yet."); }),
    AiError: TestAiError,
    useAiUsage: vi.fn((): null | { quick: { used: number; limit: number }; deeper: { used: number; limit: number }; web: { used: number; limit: number }; day: string } => null),
    useAiSettings: vi.fn(() => ({ ...SETTINGS.ai, available: false })),
    classifyDoc: vi.fn(async (_i: { title: string; text: string }) => ({ genre: "Science", tags: ["space"], summary: "A summary.", level: "Easy", by: "rules" as "ai" | "rules" })),
    findFreeCopy: vi.fn(async (_i: { url?: string; title: string }): Promise<{ kind: "unpaywall" | "wayback" | "web-summary"; title: string; url?: string; html?: string; text?: string; sources: { title: string; url: string }[] }> => ({ kind: "web-summary", title: "", sources: [] })),
    copyForChatGpt: vi.fn(async () => {}),
    useHelperStatus: vi.fn((_active: boolean): null | { state: "local" | "unknown" | "never" | "online" | "offline"; lastSeen: number | null; claude: "ready" | "missing" | "error"; codex: "ready" | "missing" | "error"; claudeNote: string; codexNote: string } => ({ state: "local", lastSeen: null, claude: "missing", codex: "missing", claudeNote: "", codexNote: "" })),
    seenAgo: vi.fn((t: number | null) => (t === null ? "never" : "just now")),
  };
}

/** An empty study shelf: lists give nothing, saving gives back what was saved. */
function studyDeps() {
  const none = () => vi.fn(async () => [] as unknown[]), saved = (id: string) => vi.fn(async (x: object) => ({ id, ...x })), changed = () => vi.fn(async (id: string, x: object) => ({ id, ...x })), gone = () => vi.fn(async (_id: string) => {});
  return {
    listCards: none(), allCards: none(), cardsFor: none(), dueCards: none(), addCards: vi.fn(async (cards: object[]) => cards.map((c, i) => ({ id: `card${i}`, ...c }))), addCard: saved("card0"), updateCard: changed(), removeCard: gone(),
    gradeCard: vi.fn(async () => undefined as unknown), undoGrade: vi.fn(async (c: object) => [c]),
    listTasks: none(), addTask: saved("task0"), updateTask: changed(), removeTask: gone(),
    listSessions: none(), saveSession: saved("session0"), removeSession: gone(),
    listBookmarks: none(), listPresets: none(), savePreset: saved("preset0"), removePreset: gone(),
    getKept: vi.fn(async () => undefined as unknown), listKept: none(), keep: vi.fn(async (docId: string, kind: string, key: string, data: unknown, by = "") => ({ id: "kept0", docId, kind, key, data, by })), removeKept: gone(),
    putFile: vi.fn(async () => {}), getFile: vi.fn(async () => undefined as unknown), removeFile: gone(), filesSize: vi.fn(async () => ({ files: 0, bytes: 0 })), soundSize: vi.fn(async () => ({ files: 0, bytes: 0 })), removeAllSounds: vi.fn(async () => {}),
  };
}

/** Files and doubles: every file turns out to be a small book, and nothing looks like anything else. */
function fileDeps() {
  return {
    ACCEPT: ".epub,.pdf",
    fileKey: vi.fn(async (f: File) => `file:${f.name}`),
    importFile: vi.fn(async (f: File, _onProgress?: (p: Progress) => void, _o?: { signal?: AbortSignal; key?: string }) => imported(f)),
    wasStopped: (e: unknown) => (e as Error | null)?.name === "AbortError",
    findDoubles: vi.fn(async () => [] as Double[]), findGroups: vi.fn(async (_not: Set<string>) => [] as Group[]),
    pairKey: (a: string, b: string) => [a, b].sort().join(" "),
    tracesOf: vi.fn(async (_id: string): Promise<Traces> => ({ highlights: 0, notes: 0, cards: 0, tasks: 0 })),
    saidTraces: (t: Traces) => (t.highlights ? `${t.highlights} highlights` : ""),
    saidProgress: (d: Pick<Doc, "progress">) => (d.progress ? `${Math.round(d.progress * 100)}% read` : ""),
    restoreFromTrash: vi.fn(async () => {}),
  };
}
/** What comes out of a file. */
export const imported = (f: File, over: Partial<Imported> = {}): Imported => ({
  result: result({ title: f.name.replace(/\.\w+$/, ""), url: "", siteName: "", html: "<p>Body text</p>", extractor: "epub" }), kind: "book", sourceKey: `file:${f.name}`, kick: `Book · ${f.name}`,
  summary: "", tags: [], genre: "", pages: 0, left: 0, keepOriginal: true, ...over,
});

export function result(over: Record<string, unknown> = {}) {
  return {
    title: "Found article", author: "Ann Writer", siteName: "example.com", published: "", url: "https://example.com/a",
    html: "<p>Body text</p><img src='https://example.com/i.png'>", text: "Body text", words: 460, leadImage: "",
    previewOnly: false, extractor: "defuddle", notes: [] as string[], ...over,
  };
}

// ── Rendering without extra libraries ──
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let roots: { root: Root; el: HTMLElement }[] = [];

export async function render(ui: ReactNode) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  roots.push({ root, el });
  await act(async () => { root.render(ui); });
  await flush();
  return el;
}

export function cleanup() {
  for (const { root, el } of roots) { act(() => root.unmount()); el.remove(); }
  roots = [];
}

/** Let pending promises and effects settle. */
export async function flush(times = 5) {
  for (let i = 0; i < times; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

export async function click(el: Element | null) {
  if (!el) throw new Error("Nothing to click");
  await act(async () => { (el as HTMLElement).click(); });
  await flush();
}

/** Set an input's value the way React notices. */
export async function type(el: Element | null, value: string) {
  if (!el) throw new Error("No input");
  const input = el as HTMLInputElement;
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
  await act(async () => { input.dispatchEvent(new Event("input", { bubbles: true })); });
}

export async function submit(form: Element | null) {
  if (!form) throw new Error("No form");
  await act(async () => { (form as HTMLFormElement).requestSubmit(); });
  await flush();
}

export const byText = (root: ParentNode, selector: string, text: string | RegExp) =>
  [...root.querySelectorAll(selector)].find((e) => (typeof text === "string" ? e.textContent?.includes(text) : text.test(e.textContent || ""))) || null;
