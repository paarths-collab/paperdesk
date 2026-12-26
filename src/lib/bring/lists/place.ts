// Finding where a waiting highlight belongs once the text is there.
import { normalizeHighlight } from "../../repo";
import { quotePlaces } from "../../quotes";
import type { Doc, Highlight } from "../../types";
import type { Mark } from "./types";

export function highlightsFor(doc: Pick<Doc, "id" | "html" | "text">, marks: Mark[]): { found: Highlight[]; left: Mark[] } {
  const text = doc.html ? new DOMParser().parseFromString(doc.html, "text/html").body.textContent ?? "" : doc.text;
  const found: Highlight[] = [], left: Mark[] = [];
  for (const mark of marks) {
    const places = quotePlaces(text, mark.text);
    // Where it is there more than once, the words around it decide.
    const fits = ([from, to]: [number, number]) => (mark.prefix && text.slice(0, from).endsWith(mark.prefix.slice(-12)) ? 1 : 0) + (mark.suffix && text.slice(to).startsWith(mark.suffix.slice(0, 12)) ? 1 : 0);
    const best = places.sort((a, b) => fits(b) - fits(a))[0];
    if (!best) { left.push(mark); continue; }
    const [start, end] = best;
    found.push(normalizeHighlight({ id: crypto.randomUUID(), docId: doc.id, color: "yellow", note: mark.note, start, end, text: text.slice(start, end), prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32), created: mark.created, updatedAt: Date.now() }));
  }
  return { found, left };
}
