// Keys in the two windows. The page behind them doesn't hear any (sheet.tsx), so the commands that make sense here
// are passed on: with the person's own keys, to this window first (it has taken them on) or else to other parts.
import { commandFor, pressed, type CommandArg, type CommandId } from "../../lib/commands";
import type { Reader } from "../reader";

/** Not the ones about the page itself, which can't be seen now. */
const HERE = new Set<CommandId>(["next", "previous", "next-section", "previous-section", "mark", "highlight", "explain", "listen", "faster", "slower", "undo", "redo",
  "rescue", "recap", "check", "bookmark", "shortcuts", "sentence", "speed"]);

/** Runs the command of a key press, if there is one. `about` is what Explain is asked about. */
export function runKey(r: Reader, e: React.KeyboardEvent, about?: CommandArg): boolean {
  const press = pressed(e), color = press && /^[1-9]$/.test(press) ? r.settings.colors[+press - 1] : undefined;
  if (color) return r.run("mark", { color });
  const id = commandFor(press, r.settings.keys, true);
  if (!id || !HERE.has(id)) return false;
  // Nothing has to be selected first: the sentence in view is the one.
  r.run(id === "highlight" ? "mark" : id, id === "explain" ? about : undefined);
  return true;
}

/** Whatever else they do in the window, Space and Enter press the button they are on, and the arrows move a wide table that has the keyboard. */
export const isForElement = (e: React.KeyboardEvent): boolean => !!(e.target as Element).closest(e.key === " " || e.key === "Enter" ? "button" : /^Arrow(Left|Right)$/.test(e.key) ? ".fw-wide" : "nothing");
