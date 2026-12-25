// Changing the reader's keys, as plain rules: which keys can be used, whose key it is already, swapping and going
// back to the usual ones. `own` is settings.keys: only what differs from the usual keys, "" for no key.
import { clashFor, command, keyFor, keyLabel, type Command, type CommandId } from "../../lib/commands";

export type OwnKeys = Record<string, string>;

/** Moving about, choosing and closing: the browser and screen readers need these. */
const MOVING = ["tab", "enter", "space", "escape", "arrowleft", "arrowright", "arrowup", "arrowdown", "home", "end", "pageup", "pagedown", "insert", "contextmenu"];
/** With Ctrl or ⌘ nearly every key is the browser's: copy, find, reload, a new tab, the address… Many of these never reach a page at all. Undo and redo are everybody's. */
const WITH_CTRL = ["z", "y"];

/** Why a key can't be used, in a sentence, or null when it can. */
export function refusal(press: string): string | null {
  const parts = press.split(/\+(?=.)/), key = parts.pop()!, held = new Set(parts), name = `“${keyLabel(press)}”`;
  if (MOVING.includes(key) && !(held.has("alt") && key.startsWith("arrow"))) return `${name} is needed for moving around the page. Try a letter.`;
  if (/^f\d+$/.test(key) || key.startsWith("audio") || key.startsWith("media") || key.startsWith("browser")) return `${name} belongs to your device or browser. Try a letter.`;
  if (held.has("meta") || (held.has("alt") && (held.has("mod") || held.has("ctrl")))) return `${name} belongs to your device. Try a letter.`;
  if (held.has("mod") && !WITH_CTRL.includes(key)) return `${name} belongs to your browser. Try a letter on its own.`;
  if (/^[1-9]$/.test(key) && !held.size) return "The numbers pick a highlight colour. Try a letter.";
  return null;
}

/** The person's own keys, without the ones that say what is usual anyway. */
const tidy = (own: OwnKeys): OwnKeys => Object.fromEntries(Object.entries(own).filter(([id, press]) => command(id as CommandId)?.key !== press));

/** Gives a command a key ("" takes its key away). */
export const withKey = (own: OwnKeys, id: CommandId, press: string): OwnKeys => tidy({ ...own, [id]: press });

/** Gives a command a key another one has. That one gets the old key of this one, or none when it had none. */
export const swapKeys = (own: OwnKeys, id: CommandId, other: CommandId, press: string): OwnKeys => tidy({ ...own, [id]: press, [other]: keyFor(id, own) });

/** Back to the usual key. A command that was given that key meanwhile goes back to its own usual one, and so on. */
export function usualKey(own: OwnKeys, id: CommandId): OwnKeys {
  const next = { ...own };
  for (let at: Command | undefined = command(id); at && at.id in next; at = clashFor(at.id, keyFor(at.id, next), next)) delete next[at.id];
  return next;
}
