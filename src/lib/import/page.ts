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

/** The two rules of a style that change where words stand or whether they are seen. */
const placing = (body: string) => ({ display: /(?:^|;)\s*display\s*:\s*([\w-]+)/i.exec(body)?.[1].toLowerCase(), position: /(?:^|;)\s*position\s*:\s*([\w-]+)/i.exec(body)?.[1].toLowerCase() });

/** What a book's styles hide, put on a line of its own or place by itself on the page. From style sheets only simple
 *  class rules, and none that hold for some screens only: words mustn't be hidden on a guess. */
export function layoutOf(css: string): NonNullable<How["layout"]> {
  const rules = new Map<string, ReturnType<typeof placing>>();
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@[\w-]+[^{};]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}|@[^{};]*;/g, "");
  for (const [, names, body] of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const { display, position } = placing(body);
    if (!display && !position) continue;
    for (const n of names.split(",")) {
      const [, tag, name] = /^\s*([a-z][a-z0-9]*)?\.([\w-]+)\s*$/i.exec(n) ?? [];
      if (!name) continue;
      const key = `${(tag ?? "").toLowerCase()}.${name}`, now = rules.get(key);
      rules.set(key, { display: display ?? now?.display, position: position ?? now?.position });
    }
  }
  return (el) => {
    const classes = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
    const own = [...classes.flatMap((c) => [rules.get(`.${c}`), rules.get(`${el.localName}.${c}`)]), placing(el.getAttribute("style") ?? "")].filter((r) => r !== undefined);
    if (own.some((r) => r.display === "none")) return "hidden";
    if (own.some((r) => r.display === "block")) return "block";
    // A drawn first letter is placed by itself too, and belongs to its word.
    return own.some((r) => r.position === "absolute") && !classes.some((c) => /drop|initial|^cap/i.test(c)) ? "apart" : "";
  };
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
