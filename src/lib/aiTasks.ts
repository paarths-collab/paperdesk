// What the AI can be asked to do. The app and the server share this list; the instructions for each task are only
// on the server (worker/tasks.ts), so a page can't change them. Tasks that return data have a shape (shape.ts).
//
// `quote` is always the exact words of the text an answer rests on: the app looks them up on the page
// (quotes.ts) to link the answer to its place, and leaves out what it can't find.
import { list, one, text, thing, whole, type Infer } from "./shape";

const quote = text(400);

export const DATA_TASKS = {
  /** Questions about a part of the text. `options` is empty for a question answered in one's own words. */
  quiz: thing({ questions: list(thing({ question: text(400), options: list(text(200), 5), right: whole(0, 4), answer: text(600), quote }), 10) }),
  /** Flashcards from a part of the text or from highlights. */
  cards: thing({ cards: list(thing({ front: text(400), back: text(800), quote }), 20) }),
  /** What a chapter or section said. */
  digest: thing({ summary: text(900), points: list(thing({ text: text(400), quote }), 7), terms: list(thing({ term: text(80), meaning: text(300) }), 8) }),
  /** A drawing of an explanation: boxes and arrows, drawn by the app itself. */
  visual: thing({
    kind: one("steps", "cycle", "map", "compare", "timeline"), title: text(120),
    nodes: list(thing({ id: text(24), label: text(70), note: text(160) }), 12),
    links: list(thing({ from: text(24), to: text(24), label: text(50) }), 20),
    says: text(400),
  }),
  /** What someone's own explanation of a text got right, left out and misunderstood. */
  teachback: thing({
    got: list(text(300), 6),
    missing: list(thing({ idea: text(300), quote }), 6),
    mistaken: list(thing({ said: text(300), instead: text(400), quote }), 5),
    ask: text(300),
  }),
  /** Things to do, taken from advice in the text. */
  actions: thing({ actions: list(thing({ text: text(200), repeat: one("once", "daily", "weekdays", "weekly"), why: text(240), quote }), 10) }),
  /** A word as it is used in a sentence. */
  define: thing({ word: text(80), kind: text(40), meaning: text(300), here: text(300), example: text(240), translation: text(120) }),
  /** The people in what has been read so far. */
  characters: thing({ people: list(thing({ name: text(80), also: list(text(60), 5), who: text(300), links: list(thing({ name: text(80), how: text(100) }), 8), quote }), 40) }),
  /** Paragraphs in another language, one for one. */
  translate: thing({ parts: list(text(6000), 60) }),
  /** The ideas in a text and how they hang together, for the knowledge map. */
  concepts: thing({ concepts: list(thing({ name: text(60), what: text(240), quote }), 14), links: list(thing({ from: text(60), to: text(60), how: text(80) }), 24) }),
  /** Two people talking about the text, to listen to. */
  podcast: thing({ title: text(120), lines: list(thing({ who: one("A", "B"), text: text(700), quote }), 60) }),
  /** Is this worth reading, and for whom? */
  overview: thing({ about: text(500), points: list(text(240), 6), good: text(240), minutes: whole(0, 6000) }),
} as const;
export type DataTask = keyof typeof DATA_TASKS;
export type DataOf<K extends DataTask> = Infer<(typeof DATA_TASKS)[K]>;

/** Tasks answered with text. */
export const TEXT_TASKS = ["ask", "goal", "note-action", "ask-note", "web", "free-copy", "explain", "recap", "library"] as const;
export type AiTask = (typeof TEXT_TASKS)[number] | "classify" | DataTask;
export const AI_TASKS: readonly AiTask[] = [...TEXT_TASKS, "classify", ...(Object.keys(DATA_TASKS) as DataTask[])];
