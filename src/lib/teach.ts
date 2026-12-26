// Explaining a part back in one's own words: the thinking that needs no screen. What helps someone begin, whether a
// main point turns up in what they wrote (without AI), how much of it they had, and how their words are sent.
import { keyTerms } from "./gist";
import { fold } from "./search";
import { sentences, words } from "./sentences";

const STARTS = ["This part is about", "The main point is", "It matters because"];
const STARTS_HI = ["यह हिस्सा इस बारे में है कि", "मुख्य बात यह है कि", "यह इसलिए ज़रूरी है क्योंकि"];
/** Ways to begin, for when nothing comes. Those that are in the words already are not offered again. */
export const starters = (said: string, lang: string): string[] => (/^hi\b/i.test(lang) ? STARTS_HI : STARTS).filter((s) => !said.includes(s));
/** The language to speak and to begin in. Many saved pages don't say that they are in Hindi, their letters do. */
export const tongueOf = (lang: string, about: string): string => (/\p{Script=Devanagari}/u.test(about.slice(0, 200)) ? "hi" : lang);
/** The words with a beginning put after them, ready to go on from. */
export const begin = (said: string, start: string): string => `${said.trimEnd()}${said.trim() ? "\n" : ""}${start} `;
/** More words after the ones there are (spoken ones after typed ones). */
export const join = (said: string, more: string): string => (said.trim() ? `${said.trimEnd()} ${more.trim()}` : more.trim());

const plain = (w: string) => fold(w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "").replace(/'s$/, "");
/** The same word, or one with another ending: "test" and "testing", "याद" and "यादें". */
function same(a: string, b: string): boolean {
  if (a === b) return true;
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  const short = Math.min(a.length, b.length), least = /\p{Script=Latin}/u.test(a) ? 4 : 3;
  return n >= least && n >= short * 0.7;
}
/** Do words that carry this point turn up together, in one sentence of what was said? A guess: the person judges, not the app. */
export function mentions(point: string, said: string, lang?: string): boolean {
  const want = [...new Set(keyTerms(point, 12, lang).flatMap((t) => t.split(/\s+/)).map(plain).filter(Boolean))];
  if (!want.length) return false;
  const enough = Math.min(want.length, Math.max(2, Math.ceil(want.length * 0.35)));
  // (A line of its own is a sentence too: dictated and typed words often have no full stops.)
  return said.split("\n").some((line) => sentences(line, lang).some(([from, to]) => {
    const one = line.slice(from, to), have = words(one, lang).map(([a, b]) => plain(one.slice(a, b))).filter(Boolean);
    return want.filter((w) => have.some((h) => same(w, h))).length >= enough;
  }));
}

/** How well someone followed, 1 to 5, from how many of the points they had. Undefined when there were none. */
export const levelOf = (had: number, of: number): number | undefined => (of > 0 ? Math.max(1, Math.round((had / of) * 5)) : undefined);

/** As much as fits in the message of a request to the AI. */
export const PROMPT_MAX = 3900;
/** The explanation as it is sent: the message, and what didn't fit in it. Cut between words. */
export function forSending(said: string): { prompt: string; rest: string } {
  const head = "My explanation:\n\n", room = PROMPT_MAX - head.length;
  if (said.length <= room) return { prompt: head + said, rest: "" };
  const space = said.lastIndexOf(" ", room), at = space > room * 0.8 ? space : room;
  return { prompt: head + said.slice(0, at), rest: said.slice(at).trim() };
}

/** Someone's words as Markdown that says exactly what they said: nothing dictated or typed turns into formatting. */
export const asWritten = (said: string): string =>
  said.trim().split(/\n+/).map((line) => line.replace(/[\\`*_[\]<~]/g, "\\$&").replace(/^(\s*)(#{1,6}\s|>|[-+]\s)/, "$1\\$2").replace(/^(\s*\d+)([.)]\s)/, "$1\\$2")).join("\n\n");
