// Who the AI's requests go to, for the lines that say so before anything is sent. The server says when it is set up
// for another service than OpenAI, and whether it has the paid voice; what it last said is remembered on this device,
// so that those lines are right before it is asked again and without a connection.
import { useSyncExternalStore } from "react";

export interface Service {
  name: string;
  openAi: boolean;
  webSearch: boolean;
  priced: boolean;
  /** Who turns speech into text, when that isn't OpenAI ("" when nobody on the server does). */
  voice?: string;
  /** How much quoted text it keeps of a request. Unset: as much as each task takes. */
  contextChars?: number;
}
interface Told { service: Service; speech: boolean }

const OPENAI: Service = { name: "OpenAI", openAi: true, webSearch: true, priced: true };
const KEY = "paperdesk.service";

function read(value: { service?: unknown; speech?: unknown } | null): Told {
  const s = value?.service as Partial<Service> | undefined;
  const service = s && typeof s.name === "string" && s.name
    ? { name: s.name, openAi: s.openAi !== false, webSearch: s.webSearch !== false, priced: s.priced !== false, ...(typeof s.voice === "string" ? { voice: s.voice } : {}), ...(typeof s.contextChars === "number" && s.contextChars > 0 ? { contextChars: s.contextChars } : {}) }
    : OPENAI;
  return { service, speech: value?.speech === true };
}

function remembered(): Told {
  try { return read(JSON.parse(localStorage.getItem(KEY) ?? "null")); } catch { return read(null); }
}

let told: Told | null = null;
const now = () => (told ??= remembered());
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** What the server's answer about AI (usage or settings) says about who answers. */
export function noteService(answer: { service?: unknown; speech?: unknown }): void {
  const next = read(answer);
  if (JSON.stringify(next) === JSON.stringify(now())) return;
  told = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* no room: it is asked again next time */ }
  listeners.forEach((fn) => fn());
}

export const serviceName = (): string => now().service.name;
export const useService = (): Service => useSyncExternalStore(subscribe, () => now().service);
export const useServiceName = (): string => useService().name;
export const useSpeech = (): boolean => useSyncExternalStore(subscribe, () => now().speech);

/** Who turns a recording into text, or "" when this server has nobody to. */
export const voiceName = (s: Service): string => s.voice ?? (s.openAi ? "OpenAI" : "");

/** For tests. */
export function forgetService(): void {
  told = null;
  try { localStorage.removeItem(KEY); } catch { /* nothing to remove */ }
}
