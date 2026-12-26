// What the AI is asked when someone needs help: the words of each request, what goes along with it, and where its
// answer is kept. What goes along is always put together by the reader's own rules (aiHelp.ts: only what the person
// allows in Settings, only what they have read), and here it is cut to what the question needs.
import type { AiContext, AiRequest } from "../../lib/ai";
import { pieceAround, WHOLE_MAX } from "../../lib/aiContext";
import { textKey, type Spot } from "../../lib/once";
import { wordsOf } from "../../lib/words";
import type { AiHelp } from "../aiHelp";
import type { KitApi } from "../kit";
import type { Here } from "../passage";

/** The AI may turn out to be there a moment after a sheet opened. Later than this, nothing starts by itself any more. */
export const SOON = 5000;

type Ask = Omit<AiRequest, "task" | "signal">;
/** Quick answers: someone who is stuck shouldn't have to wait, and there are many of them a day. */
const quick = (prompt: string, context: AiContext[]): Ask => ({ prompt, context, model: "quick" });

// ── A passage in other words ──
export interface Way {
  id: "simple" | "simpler" | "example" | "ten" | "words";
  /** Its button. */
  label: string;
  /** What an answer is called in a note. */
  as: string;
  /** Shown while it is being written. */
  wait: string;
  prompt: string;
}
export const WAYS: readonly Way[] = [
  { id: "simple", label: "Simpler", as: "In simpler words", wait: "Finding simpler words…", prompt: "Say what the selected passage means in simpler words." },
  { id: "simpler", label: "Simpler still", as: "In very simple words", wait: "Making it simpler still…", prompt: "Say what the selected passage means as simply as you can: only everyday words, sentences of at most ten words, one idea in each, and no more than 60 words in all." },
  { id: "example", label: "Give an example", as: "An example", wait: "Thinking of an example…", prompt: "Give one example from everyday life that shows what the selected passage means, then say in one sentence how it fits the passage." },
  { id: "ten", label: "Like I’m 10", as: "As for a ten-year-old", wait: "Finding a way to say it…", prompt: "Explain the selected passage the way you would to a curious ten-year-old." },
  { id: "words", label: "Key words", as: "Key words", wait: "Looking at the hard words…", prompt: "Pick the words in the selected passage that make it hard to follow, at most six, and say in a few plain words what each one means here. Answer only with a Markdown list: “- **word**: meaning”." },
];

/** More than this can't be explained in one go. */
export const PASSAGE_MAX = 12_000;
/** The text around a passage that helps to understand it: about three pages. */
const AROUND = 8_000;
const PASSAGE = "Selected passage";

/** The passage first, so that nothing can push it out, then the text it stands in. */
export function withPassage(ai: Pick<AiHelp, "context">, p: Here, upTo: number): AiContext[] {
  const text = p.text.slice(0, PASSAGE_MAX), all = ai.context({ passage: { ...p, text }, upTo: Math.max(upTo, p.end) });
  const begins = text.split("\n")[0].slice(0, 200);
  const near = all.filter((c) => c.label !== PASSAGE).map((c): AiContext => {
    const at = c.text.lastIndexOf(begins), piece = pieceAround(c.text, at < 0 ? c.text.length : at, AROUND);
    return { ...c, label: piece.text.length < c.text.length ? "Part of the article" : c.label, text: piece.text };
  });
  return [...all.filter((c) => c.label === PASSAGE), ...near];
}
export const explainAsk = (ai: Pick<AiHelp, "context">, p: Here, upTo: number, way: Way): Ask => quick(way.prompt, withPassage(ai, p, upTo));
export const explainSpot = (docId: string, p: Here, way: Way): Spot => ({ docId, kind: "explain", key: `${p.start}:${way.id}:${textKey(p.text)}` });

// ── A drawing ──
/** Of a passage, with the text around it; or of a whole part, which needs nothing else. */
export const visualAsk = (ai: Pick<AiHelp, "context">, p: Here, upTo: number, whole: boolean): Ask =>
  quick(whole ? "Draw what this part of the text says." : "Draw what the selected passage says.", whole ? withPassage(ai, p, upTo).filter((c) => c.label === PASSAGE) : withPassage(ai, p, upTo));
export const visualSpot = (docId: string, p: Here): Omit<Spot, "kind"> => ({ docId, key: `${p.start}:${textKey(p.text)}` });

// ── The story so far ──
/** When all that was read doesn't fit: this many short pieces from before the last pages, and then those. */
const EARLIER = 4, EARLY = 5_000, LATE = 30_000;
type Recapper = Pick<AiHelp, "context"> & { share?: AiHelp["share"] };
/** The beginning, places on the way and the last pages: together always short enough to go along whole. */
function inPiecesOf(text: string): string {
  // Where a paragraph begins, unless that is far back: then between two words.
  const near = (at: number) => {
    const line = text.lastIndexOf("\n", at) + 1;
    return at - line < EARLY / 4 ? line : Math.max(line, text.lastIndexOf(" ", at) + 1);
  };
  const late = near(text.length - LATE), starts = Array.from({ length: EARLIER }, (_, i) => near(Math.round((late * i) / EARLIER)));
  const spans = starts.map((from, i) => text.slice(from, Math.min(from + EARLY, starts[i + 1] ?? late)));
  return [...spans, text.slice(late)].map((t) => t.trim()).filter(Boolean).join("\n[…]\n");
}
function readSoFarAsSent(ai: Recapper, upTo: number, api?: KitApi): AiContext[] {
  const read = api && ai.share === "all" ? wordsOf(api.root, 0, upTo) : "";
  if (read.length <= WHOLE_MAX) return ai.context({ at: upTo, upTo });
  const text = inPiecesOf(read);
  return ai.context({ text, at: text.length }).map((c) => (c.label === "Article" ? { ...c, label: "Pieces of everything read so far, in order" } : c));
}
export const recapAsk = (ai: Recapper, upTo: number, section: string, api?: KitApi): Ask =>
  quick(`Remind me what has happened up to the place where I stopped, which is the end of the material${section ? ` (in the part called “${section}”)` : ""}.`, readSoFarAsSent(ai, upTo, api));

/** An answer as plain text for a note: what it is, that an AI wrote it, and no formatting marks. */
export const asNote = (way: Way, answer: string): string => `${way.as} (written by AI):\n${answer.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/^#{1,4}\s+/gm, "").trim()}`;
