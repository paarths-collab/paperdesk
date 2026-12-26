// What a file is called: what it says about itself, else its first heading, else its name.
import { allShown, nameAfterBy, soleByline } from "../extract/byline";
import type { Block } from "./blocks";
import { titleWords } from "./chapters";
import { guessLanguage } from "./language";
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
/** The author's line near the top, when there is only one, with the name in it. */
function bylineOf(real: Block[]): { at: Block; name: string } | null {
  const lang = guessLanguage(real.slice(0, 200).map((b) => b.text).join(" ")), line = (b: Block) => (b.kind === "p" ? b.text : "");
  const at = soleByline(real, line, lang);
  return at ? { at, name: nameAfterBy(at.text, lang) } : null;
}

/** Who wrote it, when that stands right under the title. */
export function authorUnder(blocks: Block[], title?: Block): string {
  const real = blocks.filter((b) => b.kind !== "gap"), next = real[title ? real.indexOf(title) + 1 : 0], by = bylineOf(real);
  return by && by.at === next ? by.name : "";
}

/**
 * What stands above the text while reading isn't repeated in it: the title, and who it is by. The first block that
 * says the title goes; later ones only when they are headings, for a poem may begin with its title.
 */
export function dropRepeats(blocks: Block[], title: string, author: string): Block[] {
  const real = blocks.filter((b) => b.kind !== "gap"), top = real.slice(0, 5).filter((b) => b.text.length < 200), by = author ? bylineOf(real) : null;
  const titles = top.filter((b) => sameWords(b.text, title)).filter((b, i) => i === 0 || b.kind === "h");
  const authors = author ? top.filter((b) => b.kind === "p" && (sameWords(b.text, author) || (b === by?.at && allShown(by.name, author)))) : [];
  return blocks.filter((b) => !titles.includes(b) && !authors.includes(b));
}
