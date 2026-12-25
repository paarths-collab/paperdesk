// What the parts of the reader share: the item, the engine, the settings, and one way to do things. The reading
// modes, listening, help button, short sessions… each live in their own folder, sit in <Extras> and talk to each
// other only through commands (src/lib/commands.ts): one part says useCommand("listen", …), and any key, gesture,
// button or other part can reader.run("listen").
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CommandArg, CommandId } from "../lib/commands";
import type { Visit } from "../lib/presets";
import type { Doc, Highlight, ScreenSize, Settings } from "../lib/types";
import type { KitApi, NarrationState } from "./kit";
import type { Panel } from "./panel";

export type { CommandArg };
export type CommandHandler = (arg: CommandArg) => boolean | void;

/** Sheets and full-screen views of the reader. Only one is open at a time; Esc closes it. */
export type SheetId = "ways" | "rescue" | "sentence" | "speed" | "check" | "shortcuts" | "contents" | "session" | "explain" | "voices" | "teach" | "visual" | "define";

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
  look: "pocket" | "studio";
  size: ScreenSize;
  toast(msg: string, warn?: boolean, action?: { label: string; run: () => void }): void;
  /** Does a command. False when nothing in the reader can do it now. */
  run(id: CommandId, arg?: CommandArg): boolean;
  /** Takes a command on until the function it returns is called (use useCommand). */
  handle(id: CommandId, fn: CommandHandler): () => void;
  sheet: SheetId | null;
  setSheet(s: SheetId | null): void;
}

/** `n` changes each time something is asked for. */
export interface Start { n: number; preset?: string; do?: CommandId }

const Context = createContext<Reader | null>(null);
export const ReaderProvider = Context.Provider;
export function useReader(): Reader {
  const r = useContext(Context);
  if (!r) throw new Error("useReader outside the reader");
  return r;
}

/** Takes on a command while this part is on screen. Return false to leave it to another part (the last one mounted is asked first). */
export function useCommand(id: CommandId, fn: CommandHandler): void {
  const { handle } = useReader();
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => handle(id, (arg) => latest.current(arg)), [handle, id]);
}

/** The same for the views themselves, several at once. */
export function useCommands(handle: Reader["handle"], map: Partial<Record<CommandId, CommandHandler>>): void {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    const offs = (Object.keys(latest.current) as CommandId[]).map((id) => handle(id, (arg) => latest.current[id]?.(arg)));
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

/** The commands and the open sheet, made by each view before the engine is there. */
export function useReaderCore() {
  const handlers = useRef(new Map<CommandId, CommandHandler[]>());
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const handle = useCallback((id: CommandId, fn: CommandHandler) => {
    handlers.current.set(id, [...(handlers.current.get(id) ?? []), fn]);
    return () => { handlers.current.set(id, (handlers.current.get(id) ?? []).filter((f) => f !== fn)); };
  }, []);
  /** The parts that took this command on, the latest first. */
  const dispatch = useCallback((id: CommandId, arg: CommandArg = {}) => {
    for (const fn of [...(handlers.current.get(id) ?? [])].reverse()) if (fn(arg) !== false) return true;
    return false;
  }, []);
  return useMemo(() => ({ handle, dispatch, sheet, setSheet }), [handle, dispatch, sheet]);
}
