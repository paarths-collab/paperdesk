// A card while someone writes or changes it: what stands in the fields, and the card that comes out. Plain functions.
import { hasGap } from "../../lib/recall";
import type { Card } from "../../lib/types";
import { gapsOf, quizOf, quizSides, same } from "./grade";
import { frontOf, gapAnswer, hidingFrom, type Hiding } from "./hiding";

export type Form = Card["kind"];
export interface Draft {
  /** Which fields are shown. */
  form: Form;
  /** The question, the word, or a quiz question without its options. */
  front: string;
  back: string;
  /** The sentence around a word. */
  context: string;
  /** A gap card's sentence with the words to hide. */
  hiding: Hiding;
  /** What a gap card says on its answer side besides the words. */
  more: string;
  /** The other options of a quiz question, one on each line, and why the right one is right. */
  others: string;
  why: string;
  docId: string;
  /** Kept, but not asked. */
  paused: boolean;
}

/** The fields for a card. One that lost its gap or its options is changed like a plain question. */
export function draftOf(c?: Card, docId = ""): Draft {
  const quiz = c?.kind === "quiz" ? quizOf(c) : null, gap = c?.kind === "cloze" && hasGap(c.front);
  const d: Draft = {
    form: quiz ? "quiz" : gap ? "cloze" : c?.kind === "word" ? "word" : "basic", front: c?.front ?? "", back: c?.back ?? "", context: c?.context ?? "",
    hiding: hidingFrom(gap ? c.front : ""), more: "", others: "", why: "", docId: c?.docId ?? docId, paused: c?.suspended ?? false,
  };
  if (gap) return { ...d, more: same(c.back, gapsOf(c.front).join(" ")) ? "" : c.back };
  return quiz ? { ...d, front: quiz.question, back: quiz.right, others: quiz.options.filter((o) => o !== quiz.right).join("\n"), why: quiz.why } : d;
}

/** Has anything been written or changed? */
export const differs = (a: Draft, b: Draft) => frontOf(a.hiding) !== frontOf(b.hiding) || (["front", "back", "context", "more", "others", "why", "docId", "paused"] as const).some((k) => a[k] !== b[k]);

export type Field = "front" | "back" | "hiding" | "others";
const lines = (s: string) => s.split("\n").map((l) => l.replace(/^\s*[-•]\s+/, "").trim()).filter(Boolean);
/** The two sides (and the sentence) to save, or what is still missing and where. */
function sides(d: Draft, was?: Card): Pick<Card, "front" | "back" | "context"> | { missing: string; at: Field } {
  const front = d.front.trim(), back = d.back.trim(), context = d.context.trim();
  if (d.form === "cloze") {
    if (!d.hiding.text.trim()) return { missing: "Write a sentence first.", at: "hiding" };
    if (!d.hiding.hidden.size) return { missing: "Tap at least one word to hide.", at: "hiding" };
    return { front: frontOf(d.hiding).trim(), back: d.more.trim() || gapAnswer(d.hiding), context };
  }
  if (!front) return { missing: d.form === "word" ? "Write the word first." : "Write the question first.", at: "front" };
  // A word can wait for its meaning: the card asks for it.
  if (d.form === "word") return { front, back, context };
  if (!back) return { missing: "Write the answer as well.", at: "back" };
  if (d.form === "basic") return { front, back, context };
  const others = lines(d.others).filter((o) => o !== back);
  if (!others.length) return { missing: "Write at least one other answer.", at: "others" };
  // The right one keeps its place among the others ("All of these" belongs at the end).
  const old = was ? quizOf(was) : null, place = old ? Math.min(others.length, old.options.indexOf(old.right)) : 0;
  return { ...quizSides({ question: front, options: [...others.slice(0, place), back, ...others.slice(place)], right: back, why: d.why }), context };
}
/** What to save: a whole new card, or the changes to one. */
export function cardOf(d: Draft, was?: Card): { card: Pick<Card, "front" | "back"> & Partial<Card> } | { missing: string; at: Field } {
  const s = sides(d, was);
  if ("missing" in s) return s;
  const { front, back, context } = s;
  if (!was) return { card: { kind: d.form, front, back, context, docId: d.docId, source: "me" } };
  // Words that a rule of ours put together are the person's own once they have been changed. What an AI wrote keeps its label.
  const own = was.source === "auto" && (front !== was.front || back !== was.back || context !== was.context);
  return { card: { front, back, context, suspended: d.paused, ...(own ? { source: "me" as const } : {}) } };
}
