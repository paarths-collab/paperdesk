// "Linked from here": the notes that point to what one is looking at. Closed until asked for, and not there at all
// when nothing points to it.
import { linkedFrom, type Target } from "../../lib/conceptStore";
import { passageWords } from "../../lib/highlightWords";
import { useLive } from "../../lib/useLive";
import { hrefFor } from "../router";
import "./also.css";

export function LinkedHere({ kind, id }: { kind: Target["kind"]; id: string }) {
  const from = useLive(() => linkedFrom(kind, id).catch(() => null), [kind, id], null);
  const n = from ? from.notes.length + from.highlights.length : 0;
  if (!from || !n) return null;
  return (
    <details className="linked-here">
      <summary>Linked from here ({n})</summary>
      <ul>
        {from.notes.map((x) => <li key={x.id}><a href={hrefFor.notes(x.id)} dir="auto">{x.title}</a></li>)}
        {from.highlights.map((h) => <li key={h.id}><a href={hrefFor.highlight(h.docId, h.id)} dir="auto">Note on “{passageWords(h as never).slice(0, 80)}”</a></li>)}
      </ul>
    </details>
  );
}
