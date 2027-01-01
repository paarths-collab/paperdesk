// Test helper (not part of the app): the browser as extension/*.js knows it. Storage in memory, tabs in a list, and
// messages that travel between the background, the popup and Paperdesk's page, each with the sender the browser names.
import { vi } from "vitest";

type Listener = (...args: any[]) => unknown;
export type Sender = { id: string; url: string; frameId?: number; tab?: { id: number } };
export type Tab = { id: number; url: string; active: boolean; index: number; windowId: number };

function event() {
  const all: Listener[] = [];
  return { all, addListener: (f: Listener) => void all.push(f), call: (...args: unknown[]) => Promise.all(all.map((f) => f(...args))) };
}

function store(values: Record<string, unknown>, changed?: ReturnType<typeof event>) {
  return {
    values,
    get: async (want: null | string | string[]) => structuredClone(Object.fromEntries(Object.entries(values).filter(([name]) => want === null || [want].flat().includes(name)))),
    set: vi.fn(async (more: Record<string, unknown>) => {
      Object.assign(values, structuredClone(more));
      void changed?.call(Object.fromEntries(Object.keys(more).map((name) => [name, { newValue: more[name] }])));
    }),
    remove: async (names: string | string[]) => { for (const name of [names].flat()) delete values[name]; },
  };
}

export const ID = "abcdefghijklmnopabcdefghijklmnop";

/** `origin`: the Paperdesk that is connected already. `page`: what the page in front answers when it is read. */
export function fakeBrowser({ origin = "", page = {} as object | null } = {}) {
  const changed = event(), messages = new Map<string, Listener[]>();
  const allowed = new Set<string>(origin ? [`${origin.replace(/:\d+$/, "")}/*`] : []);
  const list: Tab[] = [{ id: 1, url: "https://news.example/story", active: true, index: 0, windowId: 7 }];
  const badge = { text: "" };
  let scripts: { id: string; matches: string[] }[] = [];

  const world = {
    page,
    storage: { local: store(origin ? { origin } : {}, changed), session: store({}), onChanged: changed },
    list, badge, allowed,
    scripts: () => scripts,
    onAdded: event(), onInstalled: event(), onClicked: event(),
    tabs: {
      get: async (id: number) => { const tab = list.find((t) => t.id === id); if (!tab) throw new Error("No tab"); return { ...tab }; },
      query: async ({ url }: { url?: string[]; active?: boolean }) => list.filter((t) => (url ? url.some((u) => t.url.startsWith(u.replace("*", ""))) : t.active)),
      create: vi.fn(async (o: Partial<Tab>) => { const tab = { id: list.length + 10, index: list.length, windowId: 7, active: true, url: "", ...o }; if (tab.active) list.forEach((t) => { t.active = false; }); list.push(tab); return { ...tab }; }),
      update: vi.fn(async (id: number, o: Partial<Tab>) => { const tab = list.find((t) => t.id === id); if (!tab) throw new Error("No tab"); return { ...Object.assign(tab, o) }; }),
      remove: vi.fn(async (id: number) => { list.splice(list.findIndex((t) => t.id === id), 1); }),
    },
    permissions: {
      contains: async ({ origins }: { origins: string[] }) => origins.every((o) => allowed.has(o)),
      getAll: async () => ({ origins: [...allowed] }),
      request: vi.fn(async ({ origins }: { origins: string[] }) => { origins.forEach((o) => allowed.add(o)); return true; }),
      remove: vi.fn(async ({ origins }: { origins: string[] }) => origins.map((o) => allowed.delete(o)).every(Boolean)),
    },
    openPopup: vi.fn(async () => {}),
    menu: vi.fn(),
    /** The browser API as one part of the extension sees it: "background", "popup" or "bridge". */
    api(part: string, sender: () => Sender = () => ({ id: ID, url: `chrome-extension://${ID}/${part}.html` })) {
      const mine: Listener[] = [];
      messages.set(part, mine);
      return {
        storage: world.storage,
        tabs: world.tabs,
        windows: { update: vi.fn(async () => ({})) },
        permissions: { ...world.permissions, onAdded: world.onAdded },
        scripting: {
          executeScript: async ({ func, args = [] }: { func?: Listener; args?: unknown[] }) => { if (!world.page) throw new Error("Cannot access this page"); return [{ result: func && (typeof world.page === "function" ? world.page(func, args) : structuredClone(world.page)) }]; },
          getRegisteredContentScripts: async () => scripts,
          registerContentScripts: async (more: typeof scripts) => { scripts = more; },
          updateContentScripts: async (more: typeof scripts) => { scripts = more; },
        },
        action: { openPopup: world.openPopup, setBadgeText: async ({ text }: { text: string }) => { badge.text = text; }, setBadgeBackgroundColor: async () => {} },
        contextMenus: { create: world.menu, removeAll: async () => {}, onClicked: world.onClicked },
        runtime: {
          id: ID,
          getURL: (path: string) => `chrome-extension://${ID}/${path}`,
          getManifest: () => ({ version: "1.0.0" }),
          onInstalled: world.onInstalled,
          onMessage: { addListener: (f: Listener) => void mine.push(f) },
          sendMessage: (message: unknown) => world.send(part, message, sender()),
        },
      };
    },
    /** A message reaches every other part; the first answer goes back. */
    send: (from: string, message: unknown, sender: Sender) => new Promise<any>((ok, no) => {
      const others = [...messages].filter(([part]) => part !== from).flatMap(([, all]) => all);
      const later = others.map((hear) => hear(structuredClone(message), sender, ok)).includes(true);
      if (!later) setTimeout(() => no(new Error("Nobody is there")));
    }),
    /** Ends a part, as closing the popup does. */
    leave: (part: string) => void messages.delete(part),
  };
  return world;
}
export type World = ReturnType<typeof fakeBrowser>;

/** Starts one of the extension's scripts afresh, with this browser around it. */
export async function start(part: "background" | "popup", world: World) {
  vi.resetModules();
  vi.stubGlobal("chrome", world.api(part));
  await (part === "popup" ? import("../../extension/popup.js" as string) : import("../../extension/background.js" as string));
}
