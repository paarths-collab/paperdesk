// Runs the search that is in the address. What is on the screen stays where it is while more is found, and is there
// again at once when you come back to it.
import { useCallback, useEffect, useState } from "react";
import { KINDS, find, type Found, type Kind, type Question } from "../../lib/find";
import { asks, type View } from "./address";

/** How many of each kind are shown together, and how many of one kind on its own. */
const FEW: Question["limits"] = { items: 4, inside: 4, highlights: 3, notes: 3, cards: 3 };
export const PAGE = 20;
export function questionOf({ q, kind, scope }: View, pages: number): Question {
  const limits = kind === "all" ? { ...FEW, inside: scope.item ? 6 : FEW.inside }
    : Object.fromEntries(KINDS.map((k) => [k, k === kind ? PAGE * pages : 0])) as Question["limits"];
  return { q, scope, limits };
}

const idsOf = (found: Found) => Object.fromEntries(KINDS.map((k) => [k, found[k].hits.map((h) => h.id)])) as Question["keep"];

/** How many there are of a kind. Inside one item it is the passages that count. */
export const countOf = (found: Found, kind: Kind, { scope }: View): number =>
  kind === "inside" && scope.item ? found.inside.hits[0]?.total ?? 0 : found[kind].total + (kind === "items" ? found.folders.length : 0);
export const totalOf = (found: Found, view: View) => KINDS.reduce((n, kind) => n + countOf(found, kind, view), 0);

/** The last searches as they were shown, so that Back finds the same page at once. */
interface Memory { found: Found; pages: number }
const memory = new Map<string, Memory>(), MOST = 20;
function remember(address: string, what: Memory): void {
  memory.delete(address);
  memory.set(address, what);
  if (memory.size > MOST) memory.delete(memory.keys().next().value!);
}
/** Lets go of them (for tests). */
export const forgetResults = () => memory.clear();

interface State { address: string; found: Found | null; pages: number; looking: boolean; failed: boolean }
export interface Results extends State { more: () => void; again: () => void }

export function useResults(view: View, address: string): Results {
  const begin = (): State => ({ address, found: memory.get(address)?.found ?? null, pages: memory.get(address)?.pages ?? 1, looking: asks(view), failed: false });
  const [state, setState] = useState(begin), [run, setRun] = useState(0);
  // Another search: what was found for the one before stays until there is something to put in its place.
  let now = state;
  if (state.address !== address) {
    now = begin();
    if (!now.found && asks(view)) now.found = state.found;
    setState(now);
  }
  const { pages } = now;

  useEffect(() => {
    if (!asks(view)) return;
    const stop = new AbortController(), shown = memory.get(address)?.found;
    setState((s) => ({ ...s, looking: true, failed: false }));
    find({ ...questionOf(view, pages), keep: shown && idsOf(shown) }, (told) => {
      if (shown && !told.done) { // what is on the screen stays as it is until everything has been looked through
        setState((s) => (s.found ? { ...s, found: { ...s.found, looked: told.looked, of: told.of, done: false } } : s));
        return;
      }
      remember(address, { found: told, pages });
      setState((s) => (s.address === address ? { ...s, found: told, looking: !told.done } : s));
    }, stop.signal).catch(() => { if (!stop.signal.aborted) setState((s) => ({ ...s, looking: false, failed: true })); });
    return () => stop.abort();
  }, [address, pages, run]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    ...now,
    more: useCallback(() => setState((s) => ({ ...s, pages: s.pages + 1 })), []),
    again: useCallback(() => setRun((n) => n + 1), []),
  };
}
