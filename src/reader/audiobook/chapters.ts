// The chapters of a text as the reader's contents list has them: what a recording's files are matched to. Places are
// offsets into the element's text, as everywhere in the reader.

export interface Chapter { title: string; start: number; end: number; chars: number }

export function chaptersOf(root: Element): Chapter[] {
  const headings = ["h2", "h3", "h4"].map((tag) => [...root.querySelectorAll(tag)]).find((list) => list.length) ?? [];
  const text = root.textContent ?? "", walk = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: { title: string; start: number }[] = [];
  let at = 0, next = 0;
  for (let n = walk.nextNode() as Text | null; n && next < headings.length; n = walk.nextNode() as Text | null) {
    while (next < headings.length && headings[next].contains(n)) found.push({ title: (headings[next++].textContent ?? "").replace(/\s+/g, " ").trim(), start: at });
    at += n.data.length;
  }
  if (!found.length || text.slice(0, found[0].start).trim()) found.unshift({ title: "Introduction", start: 0 });
  return found.map((c, i) => { const end = found[i + 1]?.start ?? text.length; return { ...c, end, chars: end - c.start }; });
}

/** The item's text on a page where it isn't open. Its HTML is read as the reader reads it (to the same offsets), in a
 *  document that loads and runs nothing. */
export function rootOf(html: string): Element {
  const el = document.implementation.createHTMLDocument("").createElement("div");
  el.innerHTML = html;
  return el;
}
