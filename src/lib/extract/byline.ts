// "By Ann Writer": the line above a text that says who wrote it. A line leaves the text only when it surely is one, is
// the only one near the top, and every word of its name is shown as the item's author. When unsure, it stays.

/** The small words within a name: "Vincent van Gogh", "Fernando dos Santos", "Ada Brook with Sam Lee". */
const IN_NAMES = /^(and|&|und|et|y|e|og|och|of|with|de|da|do|dos|das|di|du|des|del|della|van|von|der|den|ter|te|['’]t|zu|zur|la|le|el|al|bin|ibn|ben)$/i;
/** Words no name has: "by the river", "BY NOW IT WAS DARK", "By Jove", "By Monday". */
const NOT_IN_NAMES = /^(the|a|an|it|its|we|us|he|she|they|them|you|i|me|my|our|his|her|their|your|this|that|these|those|now|then|there|here|was|were|is|are|had|has|have|not|no|what|when|where|god|jove|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
/** "Von", "Par", "Door" and the rest are ordinary words elsewhere, so they count only in a text of their language. */
const ELSEWHERE: Record<string, string[]> = { von: ["de"], par: ["fr"], por: ["es", "pt"], di: ["it"], door: ["nl"], av: ["sv", "da"], af: ["da"] };

/** Small words that join a verse. Some join two names too; those on the second list ("by train to Rome") never do. */
const JOINS = /^(and|&|und|et|y|e|og|och|of|with|to|from|on|in|at|for|as|or|but|so)$/i, NEVER_JOINS_NAMES = /^(to|from|on|in|at|for)$/;

/** A word no name has. An initial ("A.", "I.") is none of them, nor are "He Jiankui" and "Thi An", each word capital. */
function neverInName(word: string, i: number, words: string[]): boolean {
  if (/^\p{Lu}\.$/u.test(word) || !NOT_IN_NAMES.test(word.replace(/[^\p{L}\p{M}]+$/u, ""))) return false;
  return !((word === "He" || (i > 0 && word === "An")) && words.every((w) => /^\p{Lu}/u.test(w)) && words.some((w) => /\p{Ll}/u.test(w)));
}

/**
 * Small letters begin a verse ("by hill and stream") far more often than a name. Only two or three words with no
 * joining word among them ("bell hooks") can hardly be anything else.
 */
const couldBeVerse = (words: string[]): boolean =>
  words.some((w) => NEVER_JOINS_NAMES.test(w)) ||
  (/^\p{Ll}/u.test(words[0]) && !/^(?:[dl]|al|el)['’-]\p{Lu}/u.test(words[0]) && (words.length < 2 || words.length > 3 || words.some((w) => JOINS.test(w))));

/** What follows "By" or its like, or "" when the line doesn't begin so. */
function afterBy(line: string, lang: string): string {
  const found = /^[^\p{L}\p{N}]*(by|written by|von|par|por|di|door|av|af)\s+(.*)$/iu.exec(line.trim());
  if (!found) return "";
  const only = ELSEWHERE[found[1].toLowerCase()];
  return !only || only.includes(lang) ? found[2] : "";
}

/** The signs after a name go, but not the full stop of an initial or of "Jr.". */
const bare = (s: string): string => {
  const cut = s.replace(/[^\p{L}\p{M}\p{N}.!?…।]+$/u, "");
  return /(^|[\s.])(\p{Lu}|Jr|Sr|Dr|Ph\.?D)\.$/u.test(cut) ? cut : cut.replace(/\.$/, "");
};

/**
 * "By Ann Writer", on a line of its own, says who wrote it. "By now it was dark." doesn't. `lang` is the language
 * of the text, "" when that isn't clear.
 */
export function nameAfterBy(line: string, lang = ""): string {
  const name = /^(\p{L}.{2,69}?)[^\p{L}\p{M}\p{N}.!?…।]*$/u.exec(afterBy(line, lang))?.[1] ?? "";
  if (/[!?…।]/u.test(name) || (name.endsWith(".") && bare(name) !== name)) return "";
  return name && name.split(/\s+/).every((word, i, words) => !neverInName(word, i, words) && (/^[("'“‘]?(?:\p{Lu}|(?:[dl]|al|el)['’-]\p{Lu})/u.test(word) || (i > 0 && IN_NAMES.test(word)))) ? name : "";
}

/**
 * The name alone, also in small letters ("bell hooks") or before a date, a job or a translator. Only for a line
 * that can be nothing else, right under a title. `whole`: the line says nothing but the name.
 */
export function leadingName(line: string, lang = ""): { name: string; whole: boolean } {
  const rest = afterBy(line, lang), name = bare(rest.split(/\s*(?:[,|([–—]|\s-\s|\p{N}|\s(?:on|translated|aged)\s)/u)[0].trim());
  const words = name.split(/\s+/);
  const ok = rest.length <= 80 && /^\p{L}/u.test(name) && !/[!?…।]/u.test(name) && words.length <= 6 && !words.some(neverInName) && !couldBeVerse(words);
  return ok ? { name, whole: bare(rest) === name } : { name: "", whole: false };
}

/**
 * The author's line among the first ten blocks, when there is only one: several say who wrote which piece.
 * `line` gives a block's words, or "" for a block that can't be such a line.
 */
export function soleByline<T>(blocks: T[], line: (block: T) => string, lang: string): T | undefined {
  const found = blocks.slice(0, 10).filter((b) => mayBeByline(line(b), lang));
  return found.length === 1 && nameAfterBy(line(found[0]), lang) ? found[0] : undefined;
}

/** A line that may say who wrote something, sure or not: enough to tell that there are several. */
export const mayBeByline = (line: string, lang = ""): boolean =>
  !!nameAfterBy(line, lang) || (/^\p{Lu}/u.test(afterBy(line, lang)) && !!leadingName(line, lang).name);

/** Whether every word of a name is among the words of the author that is shown. */
export function allShown(name: string, shown: string): boolean {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [], there = new Set(words(shown)), want = words(name);
  return want.length > 0 && want.every((w) => there.has(w));
}

/** A sentence that was taken for a name ("By now it was dark."). */
export const isSentence = (s: string): boolean => /[!?…]$|\p{L}{3}\.$/u.test(s) && s.split(/[^\p{L}]+/u).some((w) => NOT_IN_NAMES.test(w));
