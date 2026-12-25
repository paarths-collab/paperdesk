// What a page of HTML looks like, as far as that means something for its words. Books and saved pages say much of it in
// style sheets, which the app doesn't keep.
import { flat } from "../extract/text";
import { roleOf, type How } from "./blocks";

/** What classes in a style sheet stand for: many pages have <span class="i"> where others have <em>. */
export function classStyles(css: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [, names, rules] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const tags = [
      /font-style\s*:\s*(italic|oblique)/i.test(rules) && "em", /font-weight\s*:\s*(bold|[6-9]00)/i.test(rules) && "strong",
      /vertical-align\s*:\s*super/i.test(rules) && "sup", /vertical-align\s*:\s*sub\b/i.test(rules) && "sub",
    ].filter((t) => t !== false);
    if (tags.length) for (const n of names.split(",")) { const name = /^\s*(?:span|p|div)?\.([\w-]+)\s*$/.exec(n)?.[1]; if (name) out.set(name, [...new Set([...(out.get(name) ?? []), ...tags])]); }
  }
  return out;
}

/** How walk() finds emphasis and headings on pages with these styles. */
export function looksOf(css: string): Pick<How, "styled" | "heading"> {
  const styles = classStyles(css), classes = (el: Element) => (el.getAttribute("class") ?? "").split(/\s+/).flatMap((c) => styles.get(c) ?? []);
  return {
    styled: (el) => [...new Set([...classes(el), ...(/font-style\s*:\s*italic/i.test(el.getAttribute("style") ?? "") ? ["em"] : [])])],
    // Paragraphs in bold with a few words and no full stop are headings in all but name. Word calls its titles so.
    heading: (el) => { const t = flat(el.textContent); return /\bMsoTitle\b/.test(el.className) ? 1 : classes(el).includes("strong") && t.length < 90 && /[\p{L}\p{N}]$/u.test(t) ? 6 : 0; },
  };
}

/** Takes away what isn't part of the text: the notice of Project Gutenberg and the page numbers of the printed book. */
export function preparePage(page: Document): void {
  page.querySelectorAll("#pg-header, #pg-footer, .pg-boilerplate").forEach((e) => e.remove());
  // Links in an index lead to those numbers, so their places stay.
  page.querySelectorAll(".pagenum, .pageno, .page-number").forEach((e) => { if (/^\W*(p(age|g)?\.?\s*)?[\divxlc]+\W*$/i.test(flat(e.textContent))) for (const n of [...e.childNodes]) if (!(n as Element).id) n.remove(); else n.textContent = ""; });
  // Notes that sit between two paragraphs (for apps that show them in a bubble) go to the end of the chapter.
  page.querySelectorAll("aside").forEach((a) => { if (/\b(foot|end|rear)?notes?\b/.test(roleOf(a))) page.body.append(a); });
}
