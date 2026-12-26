// How reading time is put into words: few of them, and round numbers. Nobody needs to know that it was 1,873 words.
import { dayStart } from "../../lib/recall";

const SMALL = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "five", but "25". */
export const inWords = (n: number): string => SMALL[n] ?? String(n);
/** "1 minute", "3 highlights". */
export const many = (n: number, thing: string): string => `${n.toLocaleString("en-GB")} ${thing}${n === 1 ? "" : "s"}`;
/** "Five minutes", at the start of a sentence. */
export function minutesSaid(n: number): string {
  const s = inWords(n);
  return `${s[0].toUpperCase()}${s.slice(1)} minute${n === 1 ? "" : "s"}`;
}

/** 1,873 becomes 1,900: about as exact as anyone would say it. */
export function roundWords(n: number): number {
  const step = n < 100 ? 10 : n < 1000 ? 50 : 100;
  return Math.round(n / step) * step;
}
/** "8 minutes, about 1,900 words, 3 highlights." What there was none of is left out. */
export function sumUp({ ms, words, marks }: { ms: number; words: number; marks: number }): string {
  const minutes = Math.round(ms / 60_000), about = roundWords(words);
  return [minutes ? many(minutes, "minute") : "Less than a minute", about ? `about ${many(about, "word")}` : "", marks ? many(marks, "highlight") : ""].filter(Boolean).join(", ") + ".";
}

/** Words from the item in quotation marks, unless they begin with their own. */
export const quoted = (s: string): string => (/^["“„«'‘]/.test(s) ? s : `“${s}”`);

/** The answers to "How much of it did you follow?", from 1 to 5. */
export const LEVELS = ["Hardly any", "A little", "About half", "Most of it", "All of it"] as const;
/** One line that goes with the answer (1 to 5). It only speaks of help that is there. */
export function replyTo(level: number, simpler: boolean, questions: boolean): string {
  if (level <= 2) return simpler ? "That’s fine. Shall we go through it again, more simply?" : "That’s fine. You can always read it again.";
  return level === 3 ? `That’s a good part of it.${questions ? " A few questions help the rest stay." : ""}` : "Well read.";
}

/** A day the way someone would say it: "tomorrow", "around Thursday", "around 3 January". */
export function dayNamed(d: Date, now: number): string {
  const days = Math.round((dayStart(d.getTime()) - dayStart(now)) / 86_400_000), year = d.getFullYear() !== new Date(now).getFullYear() && days > 180;
  if (days <= 1) return "tomorrow";
  if (days < 7) return `around ${d.toLocaleDateString("en-GB", { weekday: "long" })}`;
  return `around ${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}) })}`;
}
