// A round of questions: what is asked, how each one went, and what to take back when an answer was a slip. Plain
// functions, so the window (useCheck.ts) only has to show it and save.
import type { Card } from "../../lib/types";
import type { Ask } from "./asks";
import type { Undo } from "./save";

export interface Answer {
  right: boolean;
  /** What was typed or picked, so that it stands there again after an undo. */
  tried: string[];
  /** Takes back what was saved with it. */
  undo: Undo | null;
  /** It was missed and comes back by itself, or it doesn't after all. */
  back?: "tomorrow" | "never";
  /** A flashcard as it is after the answer. */
  card?: Card;
}
export interface Round {
  /** Main points to compare with, questions, or this item's flashcards that are due. */
  kind: "points" | "questions" | "due";
  asks: Ask[];
  answers: Answer[];
  /** The answer to the one that is asked now is showing. */
  shown: boolean;
  tried: string[];
  /** The missed flashcards, asked once more straight away. */
  onceMore?: boolean;
}

export const newRound = (kind: Round["kind"], asks: Ask[]): Round => ({ kind, asks, answers: [], shown: false, tried: [] });
export const askNow = (r: Round): Ask | undefined => r.asks[r.answers.length];
export const isOver = (r: Round) => r.answers.length >= r.asks.length;
export const withAnswer = (r: Round, a: Answer): Round => ({ ...r, answers: [...r.answers, a], shown: false, tried: [] });
/** Back to the one before, with its answer showing. */
export const stepBack = (r: Round): Round => ({ ...r, answers: r.answers.slice(0, -1), shown: r.kind !== "points", tried: r.answers.at(-1)?.tried ?? [] });
/** Without the one that is asked now (its card is gone). */
export const without = (r: Round): Round => ({ ...r, asks: r.asks.filter((_, i) => i !== r.answers.length), shown: false, tried: [] });
export const missedIn = (r: Round): Ask[] => r.asks.filter((_, i) => r.answers[i]?.right === false);

/** How it went, as a fact. Forgetting is what everyone does, so none of it is a mark. */
export function howItWent(r: Round): string {
  const n = r.asks.length, right = r.answers.filter((a) => a.right).length;
  if (!right) return "Not yet, and that’s all right.";
  return right < n ? `You remembered ${right} of ${n}.` : n > 1 ? `You remembered all ${n}.` : "You remembered it.";
}
/** What happens with the missed ones, and the full name of the button that takes that back ("" when there is nothing to take back). */
export function whatComesBack(r: Round): { says: string; undo: string } {
  const coming = r.answers.filter((a) => a.back === "tomorrow"), back = coming.length, never = r.answers.filter((a) => a.back === "never").length, missed = missedIn(r).length;
  // (A flashcard that was missed is asked again after ten minutes: recall.ts.)
  if (r.kind === "due") return { says: missed ? `The missed one${missed > 1 ? "s" : ""} will come back in a few minutes.` : "", undo: "" };
  if (!back) return { says: never ? `All right, ${never > 1 ? "they" : "it"} won’t come back.` : "", undo: "" };
  // (A card that was there already and due by then has nothing to take back.)
  const can = coming.filter((a) => a.undo).length;
  const says = back === 1 ? (missed > 1 ? "One of them will come back tomorrow." : "The missed one will come back tomorrow.")
    : back < missed ? `${back} of them will come back tomorrow.` : `The ${back} missed ones will come back tomorrow.`;
  return { says, undo: can ? `Undo: don’t bring ${can > 1 ? "them" : "it"} back` : "" };
}
