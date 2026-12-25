// Chapter titles. A book names its chapters twice: in its contents, and again at the top of each chapter, often split
// in two ("Chapter 1", "Down the Rabbit-Hole"). Here every chapter gets one heading, and the headings inside it come
// below that one.
import { flat } from "../extract/text";
import { fold } from "../search";
import { escText, type Block } from "./blocks";

const NUMBERS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = " twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
const roman = (s: string) => [...s].reduce((n, c, i) => n + (ROMAN[c] < (ROMAN[s[i + 1]] ?? 0) ? -ROMAN[c] : ROMAN[c]), 0);

/** A title's words for comparing, with numbers as figures: "CHAPTER ONE.", "Chapter 1" and "Chapter I" are the same. */
export function titleWords(s: string): string[] {
  const words = fold(s).replace(/['’]/g, "").split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean), out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i], tens = TENS.indexOf(w), next = NUMBERS.indexOf(words[i + 1]);
    if (tens > 0) { const unit = next > 0 && next < 10; out.push(String((tens + 1) * 10 + (unit ? next : 0))); if (unit) i++; }
    else if (NUMBERS.includes(w)) out.push(String(NUMBERS.indexOf(w)));
    else out.push(/^c{0,3}(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(w) ? String(roman(w)) : w);
  }
  return out;
}
/** Are all the words of `a`, in their order, somewhere in `b`? */
const within = (a: string[], b: string[]) => a.length > 0 && ` ${b.join(" ")} `.includes(` ${a.join(" ")} `);
const shouts = (s: string) => /\p{Lu}{4}/u.test(s) && !/\p{Ll}/u.test(s);
const isPicture = (b: Block) => b.kind === "whole" && b.html.startsWith("<figure");
/** "Chapter 1" and "The Start" → "Chapter 1: The Start". */
export const joinTitle = (a: string, b: string) => `${a}${/[.:!?…–—-]$/.test(a) ? " " : ": "}${b}`;
const joined = (list: Block[], of: (b: Block) => string) => list.map(of).reduce(joinTitle);

/** Heading levels as they are used, without holes: 1, 3 and 5 become `from`, `from` + 1 and `from` + 2. */
export function closeGaps(headings: Block[], from: number): void {
  const levels = [...new Set(headings.map((h) => h.level))].sort((a, b) => a - b);
  for (const h of headings) h.level = Math.min(6, from + levels.indexOf(h.level));
}

/** The heading that belongs to a line of the contents, and which of the first blocks say the same and go. */
function headingFor(title: string, blocks: Block[]): { html: string; text: string; used: Block[] } {
  const want = titleWords(title), run: { b: Block; words: string[] }[] = [];
  for (const b of blocks) {
    if (b.kind === "gap" || isPicture(b)) continue;
    const words = titleWords(b.text);
    if (run.length === 4 || (b.kind !== "h" && !(b.kind === "p" && b.text.length < 100 && within(words, want)))) break;
    if (words.length) run.push({ b, words });
  }
  const last = run.findLastIndex((x) => within(x.words, want) || within(want, x.words)), found = run.slice(0, last + 1), used = found.map((x) => x.b);
  if (!found.length) {
    // The contents only have a number, and the chapter has its name: "4" and "The Rabbit Sends in a Little Bill".
    const name = /^\W*(\d+|[ivxlc]+)\W*$/i.test(title) && run[0]?.b;
    if (name) return { html: joined([{ ...name, html: escText(title) }, name], (b) => b.html), text: joined([{ ...name, text: title }, name], (b) => b.text), used: [name] };
    return { html: escText(title), text: title, used: [] };
  }
  // Everything is in the contents' title already. The chapter's own words are used when they say it all, unless in capitals.
  if (found.every((x) => within(x.words, want))) {
    const own = found.length === 1 && found[0].words.length === want.length && !(shouts(found[0].b.text) && !shouts(title) && !/<a /.test(found[0].b.html)) ? found[0].b : null;
    return own ? { html: own.html, text: own.text, used } : { html: escText(title), text: title, used };
  }
  const parts = found.filter((x) => !found.some((y) => y !== x && y.words.length > x.words.length && within(x.words, y.words))).map((x) => x.b);
  return { html: joined(parts, (b) => b.html), text: joined(parts, (b) => b.text), used };
}

/** How many of the first blocks belong to a title: when two lines of the contents lead to one place, the next starts after them. */
export function takenBy(title: string, blocks: Block[]): number {
  return blocks.indexOf(headingFor(title, blocks).used.at(-1) as Block) + 1;
}

/** Puts the headings inside a chapter below its own. One of the same rank further on starts a chapter of its own. */
function settle(rest: Block[], own: number, level: number): void {
  let begun = false;
  const inner: Block[] = [];
  for (const b of rest) {
    if (b.kind !== "h") begun ||= !!b.text;
    else if (begun && own && b.level <= own) b.level = level;
    else inner.push(b);
  }
  closeGaps(inner, level + 1);
}

export const lettersIn = (blocks: Block[]): number => blocks.reduce((n, b) => n + b.text.length, 0);

/**
 * Is this heading only the name of a part of the book ("Part One"), with a few lines at most before the chapters in it?
 * Then those stay chapters, so that no chapter becomes hours long. `under` is what follows, in `nested` pieces.
 */
const onlyHolds = (own: number, under: number, nested: number): boolean => own < 900 && under > 45_000 && under / nested > 5_500;
/** What each heading of one rank holds. One story of many with parts of its own doesn't make a book in parts: most of the text has to be in them. */
export interface Held { own: number; under: number; nested: number }
export const holders = <T extends Held>(tops: T[], all: number): T[] => {
  const holding = tops.filter((t) => onlyHolds(t.own, t.under, t.nested));
  return holding.reduce((n, t) => n + t.under, 0) > all / 2 ? holding : [];
};

/** Brings chapters up to the rank of the parts that hold them, in a file whose heading levels are already set. */
function liftChapters(blocks: Block[]): void {
  const heads = blocks.flatMap((b, i) => (b.kind === "h" ? [{ b, i }] : [])), tops = heads.filter((h) => h.b.level === 2);
  const held = tops.map((t, k) => {
    const next = heads.find((h) => h.i > t.i)?.i ?? blocks.length, end = tops[k + 1]?.i ?? blocks.length;
    return { own: lettersIn(blocks.slice(t.i + 1, next)), under: lettersIn(blocks.slice(next, end)), nested: heads.filter((h) => h.i > t.i && h.i < end && h.b.level === 3).length };
  });
  if (holders(held, lettersIn(blocks)).length) for (const h of heads) if (h.b.level > 2) h.b.level--;
}

/** A part of a file that has a line in the contents: one heading, then what follows. */
export function chapter(title: string, depth: number, blocks: Block[]): { blocks: Block[]; own: number } {
  const { html, text, used } = headingFor(title, blocks), rest = blocks.filter((b) => !used.includes(b)), level = Math.min(5, 2 + depth);
  const own = Math.min(...used.filter((b) => b.kind === "h").map((b) => b.level), 9) % 9, first = used.length ? null : rest.find((b) => b.kind !== "gap");
  const ids = [...used.flatMap((b) => b.ids), ...(first?.ids.splice(0) ?? [])];
  settle(rest, own, level);
  return { blocks: [{ kind: "h", level, html, text: flat(text), ids }, ...rest], own };
}

/**
 * A part with no line in the contents. When it starts with a heading as high as those of chapters, it is a chapter;
 * else it carries on the one before. `rank` is the level chapters have in these files (0 when that isn't known).
 */
export function loose(blocks: Block[], rank: number, whole = false): { blocks: Block[]; own: number } {
  const heads = blocks.filter((b) => b.kind === "h"), first = blocks.find((b) => b.kind !== "gap" && !isPicture(b));
  if (whole) {
    // One long file: chapters are the highest headings of which there are several.
    const levels = heads.map((h) => h.level).sort((a, b) => a - b), top = levels.find((l, i) => levels[i + 1] === l) ?? levels[0] ?? 0, inner = heads.filter((h) => h.level > top);
    for (const h of heads) if (!inner.includes(h)) h.level = 2;
    closeGaps(inner, 3);
    liftChapters(blocks);
    return { blocks, own: top };
  }
  if (first?.kind !== "h" || (rank && first.level > rank)) { closeGaps(heads, 3); return { blocks, own: 0 }; }
  const own = first.level;
  first.level = 2;
  settle(blocks.filter((b) => b !== first), own, 2);
  return { blocks, own };
}

/** Files without a single heading often have their titles as short lines in bold. Those are headings, if there are several. */
export function boldHeadings(blocks: Block[]): void {
  if (blocks.some((b) => b.kind === "h")) return;
  const bold = blocks.filter((b, i) => b.kind === "p" && b.text.length < 90 && /[\p{L}\p{N}]$/u.test(b.text) && /^<(b|strong)>(?:(?!<\/\1>)[\s\S])*<\/\1>$/.test(b.html) && blocks.slice(i + 1).some((x) => x.kind !== "gap"));
  if (bold.length < 2 || bold.length > blocks.filter((b) => b.kind !== "gap").length / 3) return;
  for (const b of bold) Object.assign(b, { kind: "h", level: 6, html: b.html.replace(/^<\w+>|<\/\w+>$/g, ""), text: flat(b.text) });
}

const ORNAMENT = /^[\s*•·~⁂◆◇❦☙❧✦✽_#=–—-]{1,24}$/;
/** An empty line or a row of stars between paragraphs is a change of scene: a quiet line, not read aloud as "asterisk". */
export function scenes(blocks: Block[]): Block[] {
  const line = (b: Block): Block => ({ ...b, kind: "whole", html: "<hr>", text: "" }), isStars = (b?: Block) => b?.kind === "p" && ORNAMENT.test(b.text);
  const few = blocks.filter((b) => b.kind === "gap").length <= blocks.filter((b) => b.kind === "p").length / 5;
  const out: Block[] = [];
  blocks.forEach((b, i) => {
    const before = blocks[i - 1], after = blocks[i + 1], pause = isStars(b) ? i > 0 : b.kind === "gap" && few && before?.kind === "p" && after?.kind === "p" && !isStars(before) && !isStars(after);
    if (pause) { if (out.at(-1)?.html !== "<hr>") out.push(line(b)); } else if (b.kind !== "gap") out.push(b);
  });
  return out;
}
