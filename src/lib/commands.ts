// Everything the reader can be told to do, in one list. The same commands are behind keyboard shortcuts, touch
// gestures, the rescue button, moods and links that open an item in a certain way (#/read/<id>?do=listen).
// A part of the reader takes a command on with useCommand (src/reader/reader.tsx).

export type CommandId =
  // With words selected
  | "highlight" | "note" | "ask" | "explain" | "card" | "task" | "define" | "voice-note"
  // Marking without selecting, and going back on it
  | "mark" | "undo" | "redo"
  // Moving
  | "next" | "previous" | "next-section" | "previous-section" | "back" | "forward" | "contents" | "search" | "bookmark"
  // Ways to read
  | "ways" | "guide" | "spotlight" | "bionic" | "ruler" | "finger" | "sentence" | "speed" | "translate" | "simpler"
  // Listening
  | "listen" | "faster" | "slower" | "podcast"
  // Help and memory
  | "rescue" | "check" | "teach" | "session" | "recap" | "digest" | "overview" | "hermes" | "actions" | "visual" | "who" | "learning" | "report"
  // The page
  | "pages" | "scan" | "focus" | "text" | "panel" | "shortcuts" | "done" | "talk";

/** What can come with a command: a colour for `mark` and `highlight`, a place, words, or a number of minutes. */
export interface CommandArg {
  color?: string;
  /** A place in the text (else the line being read). */
  offset?: number;
  end?: number;
  text?: string;
  minutes?: number;
  /** With `session`: a mood asks for it. */
  mood?: boolean;
}

export type CommandGroup = "Moving" | "Marking" | "Ways to read" | "Listening" | "Help and memory" | "Page";
export interface Command {
  id: CommandId;
  label: string;
  group: CommandGroup;
  /** The usual key: "j", "?", "alt+arrowleft", "mod+z" (mod is ⌘ on a Mac, Ctrl elsewhere). "" = no key. */
  key: string;
  /** Works on selected words. The same key can do something else when nothing is selected. */
  selection?: true;
  /** Can be put on a touch gesture. */
  touch?: true;
}

export const COMMANDS: readonly Command[] = [
  { id: "next", label: "Next sentence or phrase", group: "Moving", key: "j", touch: true },
  { id: "previous", label: "Previous sentence or phrase", group: "Moving", key: "k", touch: true },
  { id: "next-section", label: "Next section", group: "Moving", key: "shift+j", touch: true },
  { id: "previous-section", label: "Previous section", group: "Moving", key: "shift+k", touch: true },
  { id: "back", label: "Back to where you were", group: "Moving", key: "alt+arrowleft", touch: true },
  { id: "forward", label: "Forward again", group: "Moving", key: "alt+arrowright" },
  { id: "contents", label: "Contents", group: "Moving", key: "c", touch: true },
  { id: "search", label: "Search", group: "Moving", key: "/", touch: true },
  { id: "bookmark", label: "Bookmark this place", group: "Moving", key: "b", touch: true },

  { id: "highlight", label: "Highlight the selected words", group: "Marking", key: "h", selection: true },
  { id: "note", label: "Add a note to the selected words", group: "Marking", key: "n", selection: true },
  { id: "ask", label: "Ask AI about the selected words", group: "Marking", key: "a", selection: true },
  { id: "explain", label: "Explain the selected words", group: "Marking", key: "e", selection: true },
  { id: "card", label: "Make a flashcard of the selected words", group: "Marking", key: "", selection: true },
  { id: "task", label: "Make an action of the selected words", group: "Marking", key: "", selection: true },
  { id: "define", label: "Look up the selected word", group: "Marking", key: "d", selection: true },
  { id: "voice-note", label: "Say a note", group: "Marking", key: "" },
  { id: "mark", label: "Highlight the sentence you’re on", group: "Marking", key: "m", touch: true },
  { id: "undo", label: "Undo the last highlight or note", group: "Marking", key: "mod+z", touch: true },
  { id: "redo", label: "Redo it", group: "Marking", key: "mod+shift+z" },

  { id: "ways", label: "Ways to read", group: "Ways to read", key: "w", touch: true },
  { id: "guide", label: "Dynamic highlighting on or off", group: "Ways to read", key: "g", touch: true },
  { id: "spotlight", label: "Spotlight on or off", group: "Ways to read", key: "s", touch: true },
  { id: "bionic", label: "Bold beginnings on or off", group: "Ways to read", key: "" },
  { id: "ruler", label: "Reading ruler on or off", group: "Ways to read", key: "u", touch: true },
  { id: "finger", label: "Finger tracking on or off", group: "Ways to read", key: "" },
  { id: "sentence", label: "One sentence at a time", group: "Ways to read", key: "o", touch: true },
  { id: "speed", label: "Speed reading", group: "Ways to read", key: "", touch: true },

  { id: "translate", label: "Show a translation", group: "Ways to read", key: "" },
  { id: "simpler", label: "Show it in simpler words", group: "Ways to read", key: "" },

  { id: "listen", label: "Listen or pause", group: "Listening", key: "l", touch: true },
  { id: "faster", label: "Faster", group: "Listening", key: "]" },
  { id: "slower", label: "Slower", group: "Listening", key: "[" },
  { id: "podcast", label: "Two people talk about it", group: "Listening", key: "" },

  { id: "rescue", label: "Reading help", group: "Help and memory", key: "r", touch: true },
  { id: "recap", label: "The story so far", group: "Help and memory", key: "", touch: true },
  { id: "check", label: "Quick check", group: "Help and memory", key: "q", touch: true },
  { id: "teach", label: "Explain it back", group: "Help and memory", key: "" },
  { id: "digest", label: "Main points of this part", group: "Help and memory", key: "p", touch: true },
  { id: "actions", label: "What can I do with this?", group: "Help and memory", key: "" },
  { id: "overview", label: "What is this about?", group: "Help and memory", key: "" },
  { id: "learning", label: "Reading guide", group: "Help and memory", key: "" },
  { id: "report", label: "Learning report", group: "Help and memory", key: "" },
  { id: "visual", label: "Show this part as a picture", group: "Help and memory", key: "" },
  { id: "session", label: "Start a short session", group: "Help and memory", key: "" },

  { id: "who", label: "Who is who", group: "Help and memory", key: "" },

  { id: "talk", label: "Tell it what to do", group: "Page", key: ".", touch: true },
  { id: "focus", label: "Focus mode", group: "Page", key: "f", touch: true },
  { id: "text", label: "Text size and colours", group: "Page", key: "t", touch: true },
  { id: "panel", label: "Side panel", group: "Page", key: "\\" },
  { id: "pages", label: "Original pages", group: "Page", key: "" },
  { id: "scan", label: "Read pages that are pictures", group: "Page", key: "" },
  { id: "done", label: "Mark as finished", group: "Page", key: "" },
  { id: "shortcuts", label: "Keyboard shortcuts", group: "Page", key: "?" },
];
export const command = (id: CommandId): Command => COMMANDS.find((c) => c.id === id)!;
export const isCommand = (id: unknown): id is CommandId => COMMANDS.some((c) => c.id === id);

/** The key for a command: the person's own ("" = none), else the usual one. */
export const keyFor = (id: CommandId, own: Record<string, string> = {}): string => own[id] ?? command(id).key;

const isMac = () => { try { return /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent); } catch { return false; } };

/** A key press as it is written in the list: "shift+j", "mod+z", "?". Null for a press of only Shift, Ctrl… */
export function pressed(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">, mac = isMac()): string | null {
  let key = e.key.toLowerCase();
  if (!key || ["shift", "control", "alt", "meta", "dead", "altgraph", "unidentified", "process", "capslock"].includes(key)) return null;
  if (key === " ") key = "space";
  const mod = mac ? e.metaKey : e.ctrlKey, other = mac ? e.ctrlKey : e.metaKey;
  // "?" is already typed with Shift: only letters and named keys (arrows, Enter) mention it.
  const shift = e.shiftKey && (key.length > 1 || key.toUpperCase() !== key);
  return [mod && "mod", other && (mac ? "ctrl" : "meta"), e.altKey && "alt", shift && "shift", key].filter(Boolean).join("+");
}

/** Which command a key press stands for. With words selected, the commands for a selection come first. */
export function commandFor(press: string | null, own: Record<string, string> = {}, selection = false): CommandId | undefined {
  if (!press) return undefined;
  const hits = COMMANDS.filter((c) => keyFor(c.id, own) === press);
  return (selection ? hits.find((c) => c.selection) ?? hits.find((c) => !c.selection) : hits.find((c) => !c.selection))?.id;
}

/** Another command that already has this key (a command for selected words can share one with a command that isn't). */
export const clashFor = (id: CommandId, press: string, own: Record<string, string> = {}): Command | undefined =>
  press ? COMMANDS.find((c) => c.id !== id && !!c.selection === !!command(id).selection && keyFor(c.id, own) === press) : undefined;

const NAMES: Record<string, string> = { arrowleft: "←", arrowright: "→", arrowup: "↑", arrowdown: "↓", space: "Space", enter: "Enter", escape: "Esc", backspace: "⌫", tab: "Tab" };
/** A key as people read it: "⌘Z", "Alt + ←", "Shift + J". */
export function keyLabel(press: string, mac = isMac()): string {
  if (!press) return "";
  // The last "+" may be the key itself ("mod++").
  const parts = press.split(/\+(?=.)/), key = parts.pop()!;
  const name = NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1));
  if (mac) return parts.map((p) => ({ mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" })[p] ?? "").join("") + name;
  return [...parts.map((p) => ({ mod: "Ctrl", meta: "Win", alt: "Alt", shift: "Shift" })[p] ?? p), name].join(" + ");
}

/** Touch gestures in the reader and what they do until the person changes them ("" = nothing). */
export const GESTURES = [
  { id: "double-tap", label: "Double tap", does: "mark" },
  { id: "two-finger-tap", label: "Tap with two fingers", does: "rescue" },
  { id: "swipe-left", label: "Swipe left", does: "next" },
  { id: "swipe-right", label: "Swipe right", does: "previous" },
] as const satisfies readonly { id: string; label: string; does: CommandId | "" }[];
export type GestureId = (typeof GESTURES)[number]["id"];
export function gestureDoes(id: GestureId, own: Record<string, string> = {}): CommandId | "" {
  const mine = own[id];
  return mine === "" ? "" : isCommand(mine) ? mine : GESTURES.find((g) => g.id === id)!.does;
}
