// Words typed in a sheet of the reader or in the Ask field stay on this device until they are sent, saved or cleared,
// also when a phone ends the app while it is in the background. They are written down as they are typed, because
// by the time the page is told it is going there may be no time left.
import { useCallback, useEffect, useRef, useState } from "react";

const keyOf = (id: string) => `reader:typed:${id}`;

/** What was kept for a field, else what it begins with. */
export function typedFor<T>(id: string, initial: T): T {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(id)) ?? "null") as T | null;
    return kept !== null && typeof kept === typeof initial ? kept : initial;
  } catch { return initial; }
}

/** Writes down what is in a field, or forgets it when it is as the field began. */
export function keepTyped<T>(id: string, value: T, initial: T): void {
  try {
    if (JSON.stringify(value) === JSON.stringify(initial)) localStorage.removeItem(keyOf(id));
    else localStorage.setItem(keyOf(id), JSON.stringify(value));
  } catch { /* private mode or full: the words are still on the screen */ }
}

export const forgetTyped = (id: string) => { try { localStorage.removeItem(keyOf(id)); } catch { /* nothing was kept */ } };

/**
 * State that is kept while it differs from what the field began with. `id` says which field of which thing;
 * `forget` when the words are saved or thrown away on purpose.
 */
export function useTyped<T>(id: string, initial: T): [T, (next: T | ((was: T) => T)) => void, () => void] {
  const [start] = useState(initial);
  const [value, setValue] = useState(() => typedFor(id, start));
  const gone = useRef(false);
  useEffect(() => { if (!gone.current) keepTyped(id, value, start); }, [id, value, start]);
  const set = useCallback((next: T | ((was: T) => T)) => { gone.current = false; setValue(next); }, []);
  const forget = useCallback(() => { gone.current = true; forgetTyped(id); }, [id]);
  return [value, set, forget];
}
