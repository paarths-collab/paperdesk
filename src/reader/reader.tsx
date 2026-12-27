// What the parts of the reader share: the item, the engine, the settings, and one way to do things. The reading
// modes, listening, help button, short sessions… each live in their own folder, sit in <Extras> and talk to each
// other only through commands (src/lib/commands.ts): one part says useCommand("listen", …), and any key, gesture,
// button or other part can reader.run("listen").
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CommandArg, CommandId } from "../lib/commands";
import type { Visit } from "../lib/presets";
import type { Doc, Highlight, ScreenSize, Settings } from "../lib/types";
import type { KitApi, NarrationState, PassageAction } from "./kit";
import type { Panel } from "./panel";
import type { Offer } from "./dock";
import { makeAttention, type Attention } from "./attention";

export type { CommandArg };
export type CommandHandler = (arg: CommandArg) => boolean | void;

/** Views over the whole window. */
export type WindowId = "sentence" | "speed" | "check" | "pages" | "picture";
/** Everything that opens over the page. One sheet at a time, which can lie over a window; Esc closes the top one. */
export type SheetId = WindowId | "ways" | "rescue" | "shortcuts" | "contents" | "session" | "explain" | "recap" | "visual" | "voices" | "define" | "card" | "task" | "digest" | "overview" | "learning" | "hermes" | "act" | "saynote" | "who" | "people" | "translate" | "podcast" | "footnote" | "scan";
const WINDOWS: readonly SheetId[] = ["sentence", "speed", "check", "pages", "picture"] satisfies WindowId[];

export interface Reader {
  doc: Doc;
  /** The engine; null until the text is on the page. */
  api: KitApi | null;
  /** The article's element. */
  root: HTMLElement | null;
  /** The highlights on screen, in reading order. */
  list: Highlight[];
  settings: Settings;
  /** Saves settings (or changes them for this visit only, for those a preset set for now). */
  onSettings(patch: Partial<Settings>): void;
  /** A preset used for this visit only, or null. */
  visit: Visit | null;
  setVisit(v: Visit | null): void;
  /** What the link that opened the item asked for (#/read/<id>?preset=tired or ?do=listen), or null. */
  start: Start | null;
  narr: NarrationState | null;
  progress: { pct: number; left: number };
  panel: Panel;
  /** When Studio has room for the guide alongside the article, it can stay open while reading. */
  guide?: { open: boolean; setOpen(open: boolean): void };
  look: "pocket" | "studio";
  size: ScreenSize;
  toast(msg: string, warn?: boolean, action?: { label: string; run: () => void; stays?: boolean }): void;
  /** Does a command. False when nothing in the reader can do it now. */
  run(id: CommandId, arg?: CommandArg): boolean;
  /** Is there something that does this command? (For a list of what there is; `run` says whether it could be done.) */
  can(id: CommandId): boolean;
  /** Takes a command on until the function it returns is called (use useCommand). With `last`, it is asked after everyone else. */
  handle(id: CommandId, fn: CommandHandler, last?: boolean): () => void;
  /** What is on top now: a sheet, else the window under it, else null. */
  sheet: SheetId | null;
  /** The window that is open (perhaps under a sheet). */
  window: WindowId | null;
  /** Opens a sheet or a window. Null closes the top one, so a sheet opened from a window leads back to it. */
  setSheet(s: SheetId | null): void;
  /** Time, words, pace and the last place read steadily (attention.ts). Null until the text is on the page. */
  attention: Attention | null;
  /** Offers something at the bottom of the page (dock.tsx). One is shown at a time. */
  offer(o: Offer): void;
  withdraw(id: string): void;
  offers: Offer[];
  /** Tells the other parts that something happened (useReaderEvent). */
  emit<K extends keyof ReaderEvents>(name: K, data: ReaderEvents[K]): void;
  follow<K extends keyof ReaderEvents>(name: K, fn: (data: ReaderEvents[K]) => void): () => void;
  /** Adds a button for selected words and open highlights (use usePassageAction). */
  addAction(a: PassageAction, order: number): () => void;
}

/** What parts tell each other about, besides commands. */
export interface ReaderEvents {
  /** A page was turned: the text offset its words begin at. */
  turned: number;
  /** A question about the text was answered. */
  answered: { right: boolean; section?: string };
  /** How well someone says they followed (0 not at all – 5 completely). */
  understood: { level: number; own?: boolean };
  /** The mood on this visit is over, or another takes its place: what it began ends. */
  moodOver: Record<string, never>;
  /** The mood was kept as the usual way of reading: what it began is the person's own now. */
  moodKept: Record<string, never>;
  /** A short session's time is up: what moves by itself waits ("wait") until that is answered, and then goes on ("go"), or
   *  stays as it is because they have gone on or stopped by themselves ("forget"). */
  rest: "wait" | "go" | "forget";
  /** The voice is about to go on by itself where it stopped: the page stays where they are looking. */
  carryOn: Record<string, never>;
  /** Help was asked for: which kind ("focus", "confused"…). */
  helped: { kind: string };
  /** Open what a highlight was made into (after/). */
  made: { card?: string; task?: string };
  /** Go through these highlights one by one, from the one at `at` (after/Walk.tsx). `clear`: to clear up what was confusing. */
  walk: { ids: string[]; at: number; clear?: boolean };
}

/** `n` changes each time something is asked for. `h`: the highlight the link is about, when it is about one. */
export interface Start { n: number; preset?: string; do?: CommandId; h?: string; done?: boolean }

const Context = createContext<Reader | null>(null);
export const ReaderProvider = Context.Provider;
export function useReader(): Reader {
  const r = useContext(Context);
  if (!r) throw new Error("useReader outside the reader");
  return r;
}

/** The same where there may be no reader around (the notepad on its own). */
export const useReaderIfAny = (): Reader | null => useContext(Context);

/** Takes on a command while this part is on screen. Return false to leave it to another part (the last one mounted is asked first). */
export function useCommand(id: CommandId, fn: CommandHandler): void {
  const { handle } = useReader();
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => handle(id, (arg) => latest.current(arg)), [handle, id]);
}

/** The same for the views themselves, several at once: what happens when no part takes a command on. */
export function useCommands(handle: Reader["handle"], map: Partial<Record<CommandId, CommandHandler>>): void {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    const offs = (Object.keys(latest.current) as CommandId[]).map((id) => handle(id, (arg) => latest.current[id]?.(arg), true));
    return () => offs.forEach((off) => off());
  }, [handle]);
}

/** Runs when something happens in the engine (api.on), with the latest version of `fn`. */
export function useKitEvent<K extends keyof import("./kit").KitEvents>(name: K, fn: (data: import("./kit").KitEvents[K]) => void): void {
  const { api } = useReader();
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => api?.on(name, (data) => latest.current(data)), [api, name]);
}

/** Runs when another part says something happened. */
export function useReaderEvent<K extends keyof ReaderEvents>(name: K, fn: (data: ReaderEvents[K]) => void): void {
  const { follow } = useReader();
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => follow(name, (data) => latest.current(data)), [follow, name]);
}

/** A button for selected words and for an open highlight; its id is also a command (`e` for "explain"). Lower orders come first. */
export function usePassageAction(a: PassageAction | null, order = 5): void {
  const { addAction } = useReader();
  const latest = useRef(a);
  latest.current = a;
  const key = a && [a.id, a.label, a.icon, a.title, a.more].join("\n");
  useEffect(() => (latest.current ? addAction({ ...latest.current, run: (anchor, h) => latest.current?.run(anchor, h) }, order) : undefined), [addAction, key, order]);
}

/** The attention tracker, for as long as the engine lives. */
function useAttention(api: KitApi | null): Attention | null {
  const [attention, set] = useState<Attention | null>(null);
  useEffect(() => {
    if (!api) return;
    const a = makeAttention(api);
    set(a);
    return () => { a.stop(); set(null); };
  }, [api]);
  return attention;
}

/** What the engine does by itself (api.run in kit.js). */
const ENGINE: readonly CommandId[] = ["highlight", "note", "ask", "listen", "undo", "redo", "back", "forward", "focus"];

type Core = ReturnType<typeof useReaderCore>;
/** What a view hands to its parts: its own state, plus what all parts share. */
export function useReaderValue(core: Core, view: Pick<Reader, "doc" | "api" | "root" | "list" | "settings" | "onSettings" | "visit" | "setVisit" | "start" | "narr" | "progress" | "panel" | "guide" | "look" | "size" | "toast">): Reader {
  const { api } = view, attention = useAttention(api), { actions, dispatch } = core;
  // What a guide or a window marks is what gets saved as the place (kit.js).
  useEffect(() => { if (api) api.markedPlace = () => attention?.chosen() ?? null; }, [api, attention]);
  useEffect(() => { api?.setActions([...actions].sort((a, b) => a.order - b.order).map((a) => a.action)); }, [api, actions]);
  return {
    ...view, attention, run: (id, arg) => (api ? api.run(id, arg) : dispatch(id, arg)),
    can: (id) => ENGINE.includes(id) || core.taken(id) || actions.some((a) => a.action.id === id),
    handle: core.handle, sheet: core.sheet, window: core.window, setSheet: core.setSheet, offers: core.offers, offer: core.offer, withdraw: core.withdraw,
    emit: core.emit, follow: core.follow, addAction: core.addAction,
  };
}

/** The commands, offers, events and the open sheet, made by each view before the engine is there. */
export function useReaderCore() {
  const handlers = useRef(new Map<CommandId, CommandHandler[]>());
  const listeners = useRef(new Map<keyof ReaderEvents, Set<(data: never) => void>>());
  const [open, setOpen] = useState<{ window: WindowId | null; sheet: SheetId | null }>({ window: null, sheet: null });
  const setSheet = useCallback((id: SheetId | null) => setOpen((o) =>
    id === null ? (o.sheet ? { ...o, sheet: null } : { window: null, sheet: null }) : WINDOWS.includes(id) ? { window: id as WindowId, sheet: null } : { ...o, sheet: id }), []);
  const sheet = open.sheet ?? open.window;
  const [offers, setOffers] = useState<Offer[]>([]);
  const [actions, setActions] = useState<{ action: PassageAction; order: number }[]>([]);
  const offer = useCallback((o: Offer) => setOffers((list) => [...list.filter((x) => x.id !== o.id), o]), []);
  const withdraw = useCallback((id: string) => setOffers((list) => (list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : list)), []);
  const addAction = useCallback((action: PassageAction, order: number) => {
    const mine = { action, order };
    setActions((list) => [...list, mine]);
    return () => setActions((list) => list.filter((x) => x !== mine));
  }, []);
  const follow: Reader["follow"] = useCallback((name, fn) => {
    const set = listeners.current.get(name) ?? new Set();
    listeners.current.set(name, set.add(fn as (data: never) => void));
    return () => { set.delete(fn as (data: never) => void); };
  }, []);
  const emit: Reader["emit"] = useCallback((name, data) => { listeners.current.get(name)?.forEach((fn) => fn(data as never)); }, []);
  const handle = useCallback((id: CommandId, fn: CommandHandler, last = false) => {
    const others = handlers.current.get(id) ?? [];
    handlers.current.set(id, last ? [fn, ...others] : [...others, fn]);
    return () => { handlers.current.set(id, (handlers.current.get(id) ?? []).filter((f) => f !== fn)); };
  }, []);
  /** The parts that took this command on, the latest first. */
  const dispatch = useCallback((id: CommandId, arg: CommandArg = {}) => {
    for (const fn of [...(handlers.current.get(id) ?? [])].reverse()) if (fn(arg) !== false) return true;
    return false;
  }, []);
  const taken = useCallback((id: CommandId) => !!handlers.current.get(id)?.length, []);
  return useMemo(() => ({ handle, dispatch, taken, sheet, window: open.window, setSheet, offers, offer, withdraw, actions, addAction, emit, follow }),
    [handle, dispatch, taken, sheet, open.window, setSheet, offers, offer, withdraw, actions, addAction, emit, follow]);
}
