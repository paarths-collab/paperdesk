// The last few searches, on this device only.
import { fold } from "../../lib/search";
import { prefs } from "../prefs";

const KEY = "reader:explore-recent", MOST = 8;

export function recentSearches(): string[] {
  try {
    const list: unknown = JSON.parse(prefs.get(KEY) || "[]");
    return Array.isArray(list) ? list.filter((q): q is string => typeof q === "string" && !!q).slice(0, MOST) : [];
  } catch { return []; }
}
const save = (list: string[]) => { if (list.length) prefs.set(KEY, JSON.stringify(list.slice(0, MOST))); else prefs.remove(KEY); };

/** Remembers a search. One that only went on from the last ("atten", "attention") takes its place. */
export function addRecent(q: string): void {
  const words = q.replace(/\s+/g, " ").trim(), key = fold(words);
  if (words.length < 2) return;
  save([words, ...recentSearches().filter((r, i) => fold(r) !== key && !(i === 0 && key.startsWith(fold(r))))]);
}
export function removeRecent(q: string): string[] {
  save(recentSearches().filter((r) => r !== q));
  return recentSearches();
}
export const clearRecent = () => prefs.remove(KEY);
