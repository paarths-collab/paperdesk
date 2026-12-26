// The item's text from its pages: pages with letters of their own the way PDFs are read, pictures of pages from what
// was read off them.
import { blocksToHtml, pdfBlocks, toParts } from "../extract/pdf";
import { countWords, esc, textOfHtml } from "../extract/text";
import { sanitizeArticle } from "../extract/sanitize";
import { reflow } from "./reflow";
import type { StoredPage } from "./store";

export function textFrom(pages: StoredPage[], title: string): { html: string; text: string; words: number } {
  const parts: string[] = [];
  for (let i = 0; i < pages.length;) {
    let j = i;
    while (j < pages.length && pages[j].kind === pages[i].kind) j++;
    const run = pages.slice(i, j);
    if (run[0].kind === "ocr") {
      const { paragraphs } = reflow(run.map((p) => (p.kind === "ocr" ? p : { height: 1, blocks: [] })), [title]);
      parts.push(...paragraphs.map((p) => (p.heading ? `<h2>${esc(p.text)}</h2>` : `<p>${esc(p.text)}</p>`)));
    } else {
      const input = run.map((p) => (p.kind === "text" ? { parts: toParts(p.items, p.styles), box: p.box } : {}));
      // A run of pages with next to nothing on them has no text to give.
      try { parts.push(blocksToHtml(pdfBlocks(input), title)); } catch { /* nothing on these pages */ }
    }
    i = j;
  }
  const html = sanitizeArticle(parts.join("\n")), text = textOfHtml(html);
  return { html, text, words: countWords(text) };
}
