// The words of a page as they are sent to the AI and shown back as a passage. The page's own text (what highlights
// count in) runs on from one paragraph, cell and line to the next: "Day 12590%". Here each block, row and line break
// begins a line, cells are parted, a power is written "^2", a formula as a line ("1/2") and the little signs of
// footnotes are left out.
import { flatFormula } from "./extract/formula";
import { BRACKETED, isEnding, isPower, SIGN } from "../reader/listen/spoken";

const BLOCK = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "CAPTION", "DD", "DETAILS", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "FOOTER",
  "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE", "TR", "UL"]);
/** What may stand between two words: the strongest of those met since the last one is written. */
const RANK = { "": 0, " ": 1, " | ": 2, "\n": 3 } as const;
/** A note's sign as a link in the line, without the raising: [3], *, †. */
const LINKED_SIGN = /^\s*(?:\[[^\]]{1,6}\]|[*†‡§¶↩⤴]+[\ufe0e\ufe0f]?)\s*$/;

/** The words from `from` to `to`, both places in the page's own text (every letter of every text node counts). */
export function wordsOf(root: Node, from = 0, to = Infinity): string {
  let out = "", gap: keyof typeof RANK = "", at = 0;
  const lang = (root as Partial<Element>).closest?.("[lang]")?.getAttribute("lang") || "en", english = lang.startsWith("en");
  const part = (g: keyof typeof RANK) => { if (RANK[g] > RANK[gap]) gap = g; };
  const put = (s: string) => { if (!s) return; if (out) out += gap; gap = ""; out += s; };
  const inRange = () => at >= from && at < to;
  function text(data: string, typed: boolean) {
    const cut = data.slice(Math.max(0, from - at), Math.max(0, to - at));
    at += data.length;
    // Code keeps its own lines and indents.
    if (typed) return put(cut);
    if (/^\s/.test(cut)) part(" ");
    put(cut.replace(/\s+/g, " ").trim());
    if (/\s$/.test(cut)) part(" ");
  }
  function walk(node: Node, typed: boolean, inCell: boolean) {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (at >= to) return;
      if (n.nodeType === 3) { text((n as Text).data, typed); continue; }
      if (n.nodeType !== 1) continue;
      const el = n as Element, tag = el.tagName.toUpperCase(), length = () => (el.textContent || "").length;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "RT" || tag === "RP" || el.hasAttribute("hidden")) { at += length(); continue; }
      if (tag === "BR") { part(inCell ? " " : "\n"); continue; }
      // A formula's letters alone would be nonsense, and it goes whole when any of it is asked for.
      if (tag === "MATH") { const end = at + length(); if (end > from && at < to) put(flatFormula(el)); at = end; continue; }
      const short = tag === "SUP" || tag === "A" ? (el.textContent || "").trim() : "";
      if (tag === "SUP" && short) {
        const before = out.slice(-40), link = el.querySelector("a") || el.closest("a"), figure = /^[-−]?\d{1,3}$/.test(short);
        if (!link && !gap && (isPower(short, before) || (figure && /(?:^|\D)\d{1,3}\)?$/.test(before)))) { if (inRange()) put(`^${short}`); at += length(); continue; }
        if ((SIGN.test(short) || BRACKETED.test(short)) && (link || !isEnding(short, before, english))) { at += length(); continue; }
      }
      if (tag === "A" && LINKED_SIGN.test(short) && el.getAttribute("href")?.startsWith("#")) { at += length(); continue; }
      if (tag === "TD" || tag === "TH") {
        if (el.previousElementSibling) part(" | ");
        // An empty cell still has its place, or the figures after it move under the wrong heading.
        if (!el.textContent?.trim() && inRange()) put("–");
        walk(el, typed, true);
        continue;
      }
      const block = BLOCK.has(tag), edge = inCell && tag !== "TR" ? " " : "\n";
      if (block) part(edge);
      walk(el, typed || tag === "PRE", inCell);
      if (block) part(edge);
    }
  }
  walk(root, false, false);
  return out;
}

/** The same of a saved item, from its HTML. */
export const wordsOfHtml = (html: string): string => wordsOf(new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html").body);
