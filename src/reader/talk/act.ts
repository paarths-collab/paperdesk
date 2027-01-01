// Doing what was asked (lib/orders.ts), and how to take it back.
import { COMMANDS, type CommandId } from "../../lib/commands";
import { meaningOf, DEFAULT_MEANINGS } from "../../lib/meanings";
import type { Order } from "../../lib/orders";
import { lookingAt } from "../passage";
import type { Reader } from "../reader";
import { soundingOf } from "../sounding";
import { unitsOf } from "../units";

/** The reader's largest and smallest text (appearance.ts). */
import { SIZE_MAX, SIZE_MIN } from "../appearance";

export interface Done {
  /** One short line for what was done. */
  said: string;
  undo?(): void;
  /** Said aloud, when listening was on. */
  aloud?: string;
  /** Read the answer aloud once it is there ("" until then). */
  answer?(): string;
  /** The voice stays paused afterwards. */
  hold?: true;
}

const labelOf = (id: CommandId) => COMMANDS.find((c) => c.id === id)?.label ?? id;
/** Run again, these go back. */
const TOGGLES: readonly CommandId[] = ["guide", "spotlight", "bionic", "ruler", "finger", "focus", "bookmark", "done", "panel"];
const OPPOSITE: Partial<Record<CommandId, CommandId>> = { next: "previous", previous: "next", "next-section": "previous-section", "previous-section": "next-section", faster: "slower", slower: "faster", back: "forward", forward: "back", undo: "redo", redo: "undo" };
const MARKED: readonly CommandId[] = ["highlight", "mark"];

const wordsIn = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].map((e) => e.textContent?.trim()).join(" ").trim();

/** What Look up has to say: what it means here or on their card, else the dictionary's first meaning, else the first
 *  sentence about the name, else that there is no entry. */
function meaning(): string {
  const own = wordsIn(".rx-sheet .af-meaning .is-main");
  if (own) return own;
  const first = document.querySelector(".rx-sheet .af-dict li")?.cloneNode(true) as HTMLElement | undefined;
  first?.querySelectorAll("small").forEach((e) => e.remove());
  return first?.textContent?.trim() || wordsIn(".rx-sheet .af-topic").split(/(?<=[.!?।])\s/)[0] || wordsIn(".rx-sheet .af-why");
}

/** `playing`: something was being heard when they started to speak. */
export function act(r: Reader, order: Exclude<Order, { kind: "ask" | "yes" | "no" }>, playing: boolean): Done {
  const api = r.api!, narrator = api.narrator, cannot = { said: "That can’t be done here" };
  const sound = soundingOf(r), goOn = () => { if (!sound.playing()) sound.resume(); };
  switch (order.kind) {
    case "play": goOn(); return { said: sound.skip ? "Playing" : "Reading", undo: () => sound.pause(), hold: true };
    case "pause": sound.pause(); return { said: "Paused", undo: playing ? goOn : undefined, hold: true };
    case "bigger": case "smaller": {
      const was = r.settings.size, size = Math.max(SIZE_MIN, Math.min(SIZE_MAX, was + (order.kind === "bigger" ? 2 : -2)));
      if (size === was) return { said: `The text is already at its ${order.kind === "bigger" ? "largest" : "smallest"}` };
      r.onSettings({ size });
      return { said: order.kind === "bigger" ? "Bigger text" : "Smaller text", undo: () => r.onSettings({ size: was }) };
    }
    case "darker": case "lighter": {
      const was = r.settings.mode;
      r.onSettings({ mode: order.kind === "darker" ? "dark" : "light" });
      return { said: order.kind === "darker" ? "Dark" : "Light", undo: () => r.onSettings({ mode: was }) };
    }
    case "stop-in":
      sound.stopAfter(order.minutes);
      if (!playing) goOn();
      return { said: `Stops in ${order.minutes} ${order.minutes === 1 ? "minute" : "minutes"}`, undo: () => { sound.stopAfter(null); if (!playing) sound.pause(); } };
    case "time-left": {
      const state = narrator.state(), minutes = Math.max(1, Math.round(state.active ? state.minutesLeft : api.totalMinutes * (1 - (api.progress || 0))));
      const said = `About ${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
      return { said, aloud: said };
    }
    case "important": {
      const color = r.settings.colors.find((c) => meaningOf(c, r.settings.meanings ?? DEFAULT_MEANINGS) === "important") ?? "yellow";
      return r.run("mark", { color }) ? { said: "Marked as important", undo: () => void api.undo() } : cannot;
    }
    case "note": {
      const place = unitsOf(api).at(lookingAt(r), "sentence"), range = place && api.rangeAt(...place), anchor = range && api.anchorFrom(range);
      if (!anchor) return cannot;
      const there = api.highlights.find((h) => h.start === anchor.start && h.end === anchor.end);
      if (there) api.update(there.id, { note: there.note ? `${there.note}\n${order.text}` : order.text });
      else api.add(anchor, { note: order.text });
      return { said: `Note saved: ${order.text}`, undo: () => void api.undo() };
    }
    case "define":
      return r.run("define", { text: order.word }) ? { said: `Looking up “${order.word}”`, undo: () => r.setSheet(null), answer: meaning, hold: true } : cannot;
    case "command": {
      const id = order.id;
      if (id === "faster" || id === "slower") {
        // Said while the voice waits for the order, so it isn't "playing" for the usual way of doing this.
        if (playing) goOn();
        return r.run(id) ? { said: labelOf(id), undo: () => void r.run(OPPOSITE[id]!) } : cannot;
      }
      if ((id === "next" || id === "previous") && sound.skip) {
        sound.skip(id === "next" ? 1 : -1);
        return { said: id === "next" ? "Next line" : "Line before", undo: () => sound.skip!(id === "next" ? -1 : 1) };
      }
      if ((id === "next" || id === "previous") && narrator.state().active) {
        narrator.skip(id === "next" ? 1 : -1);
        return { said: labelOf(id), undo: () => narrator.skip(id === "next" ? -1 : 1) };
      }
      const before = r.sheet;
      if (!r.run(id)) return cannot;
      // Their own note field, or the notepad: the voice waits while they write.
      if (id === "note") return { said: "Open a note", hold: true };
      const undo = TOGGLES.includes(id) ? () => void r.run(id) : MARKED.includes(id) ? () => void api.undo()
        : OPPOSITE[id] ? () => void r.run(OPPOSITE[id]!) : () => { if (!before) r.setSheet(null); };
      return { said: labelOf(id), undo, ...(id === "recap" ? { answer: () => wordsIn(".rx-sheet .rescue-answer:not([aria-busy='true'])"), hold: true as const } : {}) };
    }
  }
}
