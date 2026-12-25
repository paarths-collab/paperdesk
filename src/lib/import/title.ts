// What a file is called: what it says about itself, else its first heading, else its name.
import type { Block } from "./blocks";
import { titleWords } from "./chapters";
import { headingIn } from "./text-headings";

/** Titles and names that programs fill in by themselves say nothing. */
const EMPTY_TITLE = /^(untitled.*|document\s?\d*|microsoft word.*|word document|title|doc\d*|normal|template|powerpoint presentation|slide 1|.*\.(docx?|dotx?|html?))$/i;
const EMPTY_NAME = /^(user|admin|administrator|owner|author|microsoft|microsoft office user|windows user|python-docx|office|pc|hp|dell|lenovo|acer|asus|unknown|un-named|apache poi|libreoffice)$/i;
export const saidTitle = (s: string): string => (EMPTY_TITLE.test(s) ? "" : s);
export const saidName = (s: string): string => (EMPTY_NAME.test(s) ? "" : s);

/** "Chapter 1", "Preface" or "2. The Storm" is the title of a chapter, not of a file. */
const namesChapter = (s: string): boolean => { const h = headingIn(s); return !!h && (h.sure || h.n > 0); };

/** The heading that names a whole file: near the top, and the only one of its rank. */
export function firstTitle(blocks: Block[]): Block | undefined {
  const heads = blocks.filter((b) => b.kind === "h"), first = heads[0];
  return first && !namesChapter(first.text) && blocks.filter((b) => b.kind !== "gap").indexOf(first) < 3 && heads.every((h) => h === first || h.level > first.level) ? first : undefined;
}
/** The first heading that could be a title, wherever it is. */
export const firstHeading = (blocks: Block[]): string => blocks.find((b) => b.kind === "h" && !namesChapter(b.text))?.text ?? "";

export const sameWords = (a: string, b: string): boolean => titleWords(a).join(" ") === titleWords(b).join(" ");
/** What stands above the text while reading isn't repeated in it: the title, and who it is by. */
export function dropRepeats(blocks: Block[], title: string, author: string): Block[] {
  const isRepeat = (b: Block) => b.text.length < 200 && (sameWords(b.text, title) || (!!author && (/^by\s/i.test(b.text) ? b.text.length < 80 : b.kind === "p" && sameWords(b.text, author))));
  const repeats = blocks.filter((b) => b.kind !== "gap").slice(0, 5).filter(isRepeat);
  return blocks.filter((b) => !repeats.includes(b));
}
