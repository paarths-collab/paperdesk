// What is a footnote's mark, and what it says. EPUB, Word, Markdown and web pages all end up the same way: a small link
// ("3", "*", "[2]", often raised) that leads further down to a paragraph or point of a list.
import { BRACKETED, SIGN } from "../listen/spoken";

export interface Note { mark: string; note: Element }

const targetOf = (a: Element, root: Element): Element | null => {
  let id = a.getAttribute("href")?.slice(1) ?? "";
  try { id = decodeURIComponent(id); } catch { /* A stray "%": taken as it is. */ }
  const found = id ? a.ownerDocument.getElementById(id) : null;
  return found && root.contains(found) ? found : null;
};
const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

/** The note a link leads to, or null when it is an ordinary link (or the way back from a note). */
export function noteFor(a: Element, root: Element): Note | null {
  if (!a.matches('a[href^="#"]')) return null;
  const mark = (a.textContent ?? "").trim(), raised = !!a.closest("sup") || !!a.querySelector("sup");
  if (!mark || !(SIGN.test(mark) || BRACKETED.test(mark) || (raised && mark.length <= 4))) return null;
  const target = targetOf(a, root);
  // Notes stand after their marks. A sign that leads up is the way back.
  if (!target || !follows(a, target)) return null;
  const note = target.closest("li,dd,p,aside") ?? (target.matches("div,section") ? target : null) ?? target.nextElementSibling ?? target.parentElement;
  if (!note || note === root || note.contains(a)) return null;
  const words = (note.textContent ?? "").trim();
  return /\p{L}{2}/u.test(words) && words.length < 4000 ? { mark, note } : null;
}

/** The note's own words, without its number and its way back. */
export function noteHtml({ note }: Note): string {
  const copy = note.cloneNode(true) as Element;
  for (const a of copy.querySelectorAll('a[href^="#"]')) {
    const t = (a.textContent ?? "").trim();
    if (SIGN.test(t) || BRACKETED.test(t) || /^(↩|⤴|\^|back)/i.test(t)) a.remove();
  }
  copy.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
  copy.querySelectorAll("sup:empty").forEach((e) => e.remove());
  // The number in front goes, however it is wrapped ("<a>2.</a> The note").
  let lead = /^\s*[[(]?\d{1,3}[\])]?[.:]?\s+/.exec(copy.textContent ?? "")?.[0].length ?? 0;
  const walk = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  for (let n; lead > 0 && (n = walk.nextNode() as Text | null); ) { const cut = Math.min(lead, n.length); n.deleteData(0, cut); lead -= cut; }
  return copy.innerHTML;
}
