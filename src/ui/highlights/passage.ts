// A highlight as a passage with what stands around it, from the item's plain text. The same shape the reader works
// with (reader/after/make.ts), so a card made here is the card that would have been made there.
import { passageWords } from "../../lib/highlightWords";
import { findQuote } from "../../lib/quotes";
import { sentences } from "../../lib/sentences";
import type { Doc, Highlight } from "../../lib/types";
import { plainPassage, type Passage } from "../../reader/after/make";

/** How much of the paragraphs around a passage shows what matters there. */
const AROUND = 3000;
const squash = (s: string) => s.replace(/\s+/g, " ");

export function passageFrom(doc: Pick<Doc, "text" | "lang"> | undefined, h: Highlight): Passage {
  const plain = plainPassage(passageWords(h), h.section === "Introduction" ? "" : h.section, doc?.lang || "en");
  const all = doc?.text ?? "", at = all ? findQuote(all, h.text, h.start) : null;
  if (!at) return plain;
  const [start, end] = at, lineStart = all.lastIndexOf("\n", start) + 1, next = all.indexOf("\n", end), lineEnd = next < 0 ? all.length : next;
  const para = all.slice(lineStart, lineEnd), mine = sentences(para, plain.lang);
  const a = start - lineStart, z = end - lineStart;
  const i = mine.findIndex((s) => s[1] > a), j = mine.findIndex((s) => s[1] >= z);
  const s0 = Math.min(a, mine[i]?.[0] ?? a), s1 = Math.max(z, mine[j]?.[1] ?? z);
  const say = (s?: [number, number]) => (s ? squash(para.slice(...s)) : "");
  return {
    ...plain, start, end,
    head: squash(para.slice(s0, a)).trimStart(), tail: squash(para.slice(z, s1)).trimEnd(),
    before: i > 0 ? say(mine[i - 1]) : "", after: j >= 0 ? say(mine[j + 1]) : "",
    about: `${all.slice(Math.max(0, start - AROUND), lineStart + s0)} ${all.slice(lineStart + s1, end + AROUND)}`,
  };
}
