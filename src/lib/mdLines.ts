// A passage and a remark as Markdown that keeps their lines. In Markdown a single line end is only a space, so
// every line that goes on to another one ends with a backslash.

/** What would begin a heading, a list, a quote, a rule or a table, and so must not be joined to. */
const BLOCK = /^ {0,3}(#{1,6}(\s|$)|>|[-*+](\s|$)|\d{1,9}[.)](\s|$)|```|~~~|\||=+\s*$|-+\s*$|([*_] *){3,}$)/;
/** A block of one line: nothing after it can belong to it. */
const ENDS = /^ {0,3}(#{1,6}(\s|$)|\||=+\s*$|-+\s*$|([*_-] *){3,}$)/;

/** A line that ends in a backslash of its own keeps it, and still gets the break. */
const broken = (line: string) => `${/(^|[^\\])(\\\\)*\\$/.test(line) ? `${line}\\` : line}\\`;
/** The words of a text are only words: none of them begins a heading or a list. */
const words = (line: string) => line.trim().replace(/^[#\-+*_>=~`|<]/, "\\$&").replace(/^(\d{1,9})([.)])(\s|$)/, "$1\\$2$3");

/** A marked passage as a quote, line for line. */
export const mdQuote = (text: string): string =>
  text.trim().split(/(?:\r?\n\s*){2,}/).map((p) => p.split(/\r?\n/).map(words).map((l, i, all) => `> ${i < all.length - 1 ? broken(l) : l}`).join("\n")).join("\n>\n");

/** A remark, in which the person may have written Markdown on purpose: only its own line ends are kept. */
export function mdRemark(text: string): string {
  let code = false;
  return text.trim().split(/\r?\n/).map((line, i, all) => {
    const fence = /^ {0,3}(```|~~~)/.test(line), next = all[i + 1];
    if (fence) code = !code;
    return code || fence || !line.trim() || !next?.trim() || ENDS.test(line) || BLOCK.test(next) ? line : broken(line.trimEnd());
  }).join("\n");
}
