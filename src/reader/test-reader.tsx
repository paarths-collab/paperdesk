import "fake-indexeddb/auto";
// Shows one part of the reader in a test: the real engine, commands, sheets and offers, around a small article.
// Not a test file itself. See sheet.test.tsx for how it is used; database calls (src/lib/study.ts…) work for real.
import { act, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import { DEFAULT_READING } from "../lib/reading";
import { visitFor, type Visit } from "../lib/presets";
import type { Doc, Highlight, Preset, Settings } from "../lib/types";
import { Dock } from "./dock";
import { create, type HighlightOp, type KitApi, type NarrationState } from "./kit";
import type { Panel } from "./panel";
import { ReaderProvider, useReaderCore, useReaderValue, type Reader, type Start } from "./reader";
import { installDomStubs, installHighlightAPI, settle } from "./test-env";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const ARTICLE = `
<p>Everyone loses the thread now and then. You reach the bottom of a page and nothing on it has stayed with you.</p>
<h2>What attention does</h2>
<p>Attention works like a spotlight. It makes a small area bright and leaves the rest in the dark.</p>
<p>Working memory is the other half of the story. It holds only a few ideas at once, perhaps four.</p>
<h2>What helps</h2>
<p>Testing yourself is the strongest of these habits. Psychologists call this the testing effect.</p>`;
export const SETTINGS: Settings = {
  mode: "light", size: 19, leading: "normal", width: "normal", justify: false, look: "auto",
  tones: { pocket: { light: "white", dark: "black", eyesafe: "amber" }, studio: { light: "paper", dark: "night", eyesafe: "ember" }, app: { light: "paper", dark: "night", eyesafe: "amber" } },
  font: { pocket: "sourceserif", studio: "literata" }, dim: 0, colors: ["yellow", "blue", "coral", "mint", "purple", "orange"],
  ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false }, updatedAt: 0, ...DEFAULT_READING, setupAt: 1,
};
export const DOC: Doc = {
  id: "d1", folderId: "", kind: "article", title: "Why attention wanders", author: "Ann Writer", siteName: "Sample", url: "https://example.com/a", sourceKey: "url:example.com/a",
  html: ARTICLE, text: "", words: 80, leadImage: "", published: "", summary: "", genre: "Psychology & Mind", tags: [], userSet: {}, previewOnly: false, extractor: "test",
  addedAt: 1, openedAt: 0, progress: 0, done: false, updatedAt: 1, deleted: false,
};

export interface Shown {
  /** The reader as the parts see it right now. */
  readonly r: Reader;
  api: KitApi;
  /** Everything on the page (sheets and bars are drawn in the document's body too). */
  page: HTMLElement;
  /** What the parts asked for: settings saved, messages shown, highlights changed, panel tabs opened. */
  saved: Partial<Settings>[];
  toasts: { msg: string; action?: { label: string; run(): void } }[];
  ops: HighlightOp[];
  opened: string[];
  /** Runs a command as a key or button would, and waits for the screen. */
  run(id: Parameters<Reader["run"]>[0], arg?: Parameters<Reader["run"]>[1]): Promise<boolean>;
  /** Anything that changes the screen goes through here. */
  act(fn: () => unknown): Promise<void>;
  /** Presses the button with this name (its label or its words). */
  press(name: string | RegExp): Promise<void>;
  button(name: string | RegExp): HTMLElement | null;
  close(): Promise<void>;
}
export interface ShowOptions { html?: string; doc?: Partial<Doc>; settings?: Partial<Settings>; highlights?: Highlight[]; look?: Reader["look"]; size?: Reader["size"]; preset?: Preset; start?: Start }

export async function showPart(part: ReactNode, o: ShowOptions = {}): Promise<Shown> {
  installDomStubs();
  installHighlightAPI();
  const page = document.createElement("div");
  document.body.append(page);
  const saved: Shown["saved"] = [], toasts: Shown["toasts"] = [], ops: HighlightOp[] = [], opened: string[] = [];
  let now: Reader | null = null, root: Root | null = null;
  const doc = { ...DOC, ...o.doc };

  function Bench() {
    const ref = useRef<HTMLElement>(null), core = useReaderCore();
    const [api, setApi] = useState<KitApi | null>(null), [narr, setNarr] = useState<NarrationState | null>(null), [list, setList] = useState<Highlight[]>(o.highlights ?? []);
    const [visit, setVisit] = useState<Visit | null>(o.preset ? visitFor(o.preset) : null);
    const [settings, setSettings] = useState<Settings>({ ...SETTINGS, ...o.settings });
    const [progress, setProgress] = useState({ pct: 0, left: 1 });
    useLayoutEffect(() => {
      const a = create({
        root: ref.current!, docId: doc.id, highlights: o.highlights ?? [], settings, onCommand: core.dispatch, onNarration: setNarr, onChange: setList,
        onHighlightsChange: (_l, op) => ops.push(op), onProgress: (pct, left) => setProgress({ pct, left }), onEscape: () => core.setSheet(null),
      });
      setApi(a);
      return () => { a.destroy(); setApi(null); };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const shown = { ...settings, ...visit?.patch } as Settings;
    const r = useReaderValue(core, {
      doc, api, root: ref.current, list, settings: shown, visit, setVisit, start: o.start ?? null, narr, progress, look: o.look ?? "pocket", size: o.size ?? "phone",
      onSettings: (patch) => { saved.push(patch); setSettings((s) => ({ ...s, ...patch })); setVisit((v) => (v ? { ...v, patch: { ...v.patch, ...Object.fromEntries(Object.entries(patch).filter(([k]) => k in v.patch)) } } : v)); },
      panel: { open: false, openPanel: (tab?: string) => { opened.push(tab ?? ""); }, close: vi.fn(), toggle: vi.fn(), ask: (q: string) => { opened.push(`ask: ${q}`); }, clip: async (md: string) => { opened.push(`clip: ${md}`); }, search: () => { opened.push("search"); }, question: () => { opened.push("ask"); } } as unknown as Panel,
      toast: (msg, _warn, action) => { toasts.push({ msg, action }); },
    });
    now = r;
    return <ReaderProvider value={r}><article ref={ref} dangerouslySetInnerHTML={{ __html: o.html ?? ARTICLE }} />{api && <Dock>{part}</Dock>}</ReaderProvider>;
  }

  // The change first, then a moment for what follows from it (focus, promises, a frame).
  const doing = async (fn: () => unknown) => { await act(async () => { await fn(); }); await act(async () => { await settle(40); }); };
  await doing(() => { root = createRoot(page); root.render(<Bench />); });
  const named = (b: HTMLElement) => (b.getAttribute("aria-label") || b.textContent || "").replace(/\s+/g, " ").trim();
  const button = (name: string | RegExp) => [...document.querySelectorAll<HTMLElement>("button, a[href], [role=switch], [role=menuitem]")].find((b) => (typeof name === "string" ? named(b) === name || named(b).startsWith(name) : name.test(named(b)))) ?? null;
  return {
    get r() { return now!; }, get api() { return now!.api!; }, page, saved, toasts, ops, opened,
    run: async (id, arg) => { let done = false; await doing(() => { done = now!.run(id, arg); }); return done; },
    act: doing, button,
    press: async (name) => { const b = button(name); if (!b) throw new Error(`No button “${name}”. There are: ${[...document.querySelectorAll<HTMLElement>("button")].map(named).join(" | ")}`); await doing(() => b.click()); },
    close: async () => { await doing(() => root?.unmount()); page.remove(); window.getSelection()?.removeAllRanges(); },
  };
}

/** Selects words in the article, as someone with a mouse would leave them. */
export function selectWords(page: HTMLElement, text: string): void {
  const walk = document.createTreeWalker(page.querySelector("article")!, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const i = n.data.indexOf(text);
    if (i < 0) continue;
    window.getSelection()!.setBaseAndExtent(n, i, n, i + text.length);
    document.dispatchEvent(new Event("selectionchange"));
    return;
  }
  throw new Error(`Not in the article: ${text}`);
}
/** Types into a field the way React notices. */
export function typeInto(el: Element | null, value: string): void {
  if (!el) throw new Error("Nothing to type into");
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}
