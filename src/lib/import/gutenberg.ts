// Books from Project Gutenberg carry a notice in front and a long licence behind. For reading, one line that says
// where the book is from is enough.
const START = /\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK[\s\S]{0,300}?\*{3}/i;
const END = /\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK|^\s*End of (?:the |this )?Project Gutenberg(?:['’]s| E-?book)/im;

export const isStart = (s: string) => START.test(s);
export const isEnd = (s: string) => END.test(s);
export const sourceLine = (number: string) => `This text comes from Project Gutenberg (www.gutenberg.org)${number ? `, ebook ${number}` : ""}.`;

export interface Notice { title: string; author: string; number: string }

/** What the notice in front of a book says about it. */
export function readNotice(notice: string): Notice {
  // "Title: The Adventures of\n       Sherlock Holmes": a long one goes on, indented, on the next line.
  const said = (name: string) => (new RegExp(`^${name}:[ \\t]*(.+(?:\\r?\\n[ \\t]+\\S.*)*)`, "im").exec(notice)?.[1] ?? "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim());
  return { title: said("Title").join(" "), author: said("Author").join(", "), number: /\[E-?book #(\d+)\]/i.exec(notice)?.[1] ?? "" };
}

/** Cuts a plain-text ebook down to the book, or returns null when the text isn't from there. */
export function cutGutenberg(text: string): (Notice & { text: string }) | null {
  const start = START.exec(text.slice(0, 40_000));
  if (!start) return null;
  const rest = text.slice(start.index + start[0].length), end = END.exec(rest);
  return { ...readNotice(text.slice(0, start.index)), text: end ? rest.slice(0, end.index) : rest };
}
