// The person's own questions (settings.questions): added from the Ask tab, ordered and removed in Settings.
import type { SavedQuestion } from "../../lib/types";

export const MAX_QUESTIONS = 12;

/** What the button says when they give it no name. */
export const nameFor = (ask: string): string => {
  const line = ask.replace(/\s+/g, " ").trim();
  return line.length <= 40 ? line : `${line.slice(0, 39).replace(/\s+\S*$/, "")}…`;
};
export const isSaved = (list: SavedQuestion[], ask: string): boolean => list.some((q) => q.ask === ask.trim().slice(0, 500));
export function added(list: SavedQuestion[], ask: string, name: string, inToolbar: boolean): SavedQuestion[] {
  if (list.length >= MAX_QUESTIONS || !ask.trim() || isSaved(list, ask)) return list;
  return [...list, { id: crypto.randomUUID(), name: name.trim().slice(0, 60) || nameFor(ask), ask: ask.trim().slice(0, 500), ...(inToolbar && { inToolbar: true }) }];
}
export function moved(list: SavedQuestion[], id: string, by: -1 | 1): SavedQuestion[] {
  const out = [...list], i = out.findIndex((q) => q.id === id), j = i + by;
  if (i < 0 || j < 0 || j >= out.length) return list;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
