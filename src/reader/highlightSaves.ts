// Saving highlights when the storage is full. The page has already painted the words, so a highlight that couldn't
// be stored waits here and is tried again for as long as Paperdesk is open; what hangs on it (its card or action)
// waits too.
import { onLocalWrite } from "../lib/db";
import { putHighlight, removeHighlight } from "../lib/repo";
import type { Highlight } from "../lib/types";
import { errorCode } from "../ui/errors";

const EVERY_MS = 5000;
interface Save { row: Highlight; first: Promise<boolean>; waiting: boolean; then: (() => void)[] }
const saves = new Map<string, Save>();
let timer: ReturnType<typeof setTimeout> | undefined, listening = false;

function stored(save: Save) {
  if (saves.get(save.row.id) !== save) return;
  saves.delete(save.row.id);
  save.then.forEach((f) => f());
}

function later(ms = EVERY_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const waiting = [...saves.values()].filter((s) => s.waiting);
    // Trying again in the background gives nothing up: only what the person just did may take the spare room.
    for (const s of waiting) void putHighlight(s.row, { spare: true }).then(() => stored(s), () => {});
    if (waiting.length) later();
  }, ms);
}

/** Stores a new or changed highlight. Rejects when it can't be stored now; for lack of room it stays in line. */
export function saveHighlight(row: Highlight): Promise<void> {
  if (!listening) {
    listening = true;
    // Something else got through: there may be room for these too.
    onLocalWrite(() => { if ([...saves.values()].some((s) => s.waiting)) later(0); });
  }
  const before = saves.get(row.id);
  const save: Save = { row, first: Promise.resolve(true), waiting: before?.waiting ?? false, then: before?.then ?? [] };
  saves.set(row.id, save);
  const write = putHighlight(row);
  save.first = write.then(() => true, () => false);
  return write.then(() => stored(save), (e) => {
    if (errorCode(e) === "quota") { save.waiting = true; later(); }
    else if (saves.get(row.id) === save) saves.delete(row.id);
    throw e;
  });
}

/** Removes a highlight; one that was still waiting just leaves the line. */
export function dropHighlight(id: string): Promise<void> {
  saves.delete(id);
  return removeHighlight(id);
}

/** Whether the first try stored it (also true for one that was never saved from here). */
export const highlightStored = (id: string): Promise<boolean> => saves.get(id)?.first ?? Promise.resolve(true);

/** Runs `f` once a waiting highlight has been stored; never when it is removed first. */
export function whenStored(id: string, f: () => void): void {
  const save = saves.get(id);
  if (save) save.then.push(f);
}
