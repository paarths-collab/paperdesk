// "Open beside…": what to put next to the text. This item's note, another place in it, a related or recent item, a
// note; on a narrow window the same choices open the other thing.
import { useMemo, useState } from "react";
import { listDocs, listNotes } from "../../lib/repo";
import { fold } from "../../lib/search";
import { useLive } from "../../lib/useLive";
import type { Doc, Note } from "../../lib/types";
import { trapTab } from "../../ui/focusTrap";
import { relatedDocs } from "../../ui/library-logic";
import type { KitApi } from "../kit";
import { Icon, kindLabel } from "../shared";
import { useFocusInside } from "../sheet";
import { openBeside, setChoosing, useWide, type Target } from "./open";
import "./beside.css";

const SOME = 8, MORE = 60;

export function Chooser({ doc, engine }: { doc: Doc; engine: KitApi | null }) {
  const [query, setQuery] = useState(""), [room, setRoom] = useState(SOME);
  const box = useFocusInside(true), wide = useWide();
  const docs = useLive<Doc[]>(() => listDocs(), [], []), notes = useLive<Note[]>(() => listNotes(), [], []);
  const sections = useMemo(() => (engine && !engine.isDestroyed() ? engine.sections() : []), [engine]);
  const [places, setPlaces] = useState(false);

  const close = () => setChoosing(false);
  const pick = (t: Target) => { close(); openBeside(t); };
  const q = fold(query.trim());
  const found = useMemo(() => {
    const rest = docs.filter((d) => d.id !== doc.id);
    if (q) return { related: [], items: rest.filter((d) => fold(d.title).includes(q)), notes: notes.filter((n) => fold(n.title).includes(q)) };
    const related = relatedDocs(doc, rest);
    return { related, items: rest.filter((d) => !related.includes(d)).sort((a, b) => b.openedAt - a.openedAt || b.addedAt - a.addedAt), notes: notes.filter((n) => n.docId !== doc.id) };
  }, [docs, notes, doc, q]);

  const item = (d: Doc) => <li key={d.id}><button type="button" onClick={() => pick({ kind: "item", id: d.id })}><b dir="auto">{d.title || "Untitled"}</b><small>{kindLabel(d)}</small></button></li>;
  const list = (title: string, rows: React.ReactNode[]) => rows.length > 0 && <section><h3>{title}</h3><ul>{rows}</ul></section>;
  const left = Math.max(0, found.items.length - room);

  return (
    <div className="bs-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={box} className="bs-dialog" role="dialog" aria-modal="true" aria-label="Open beside" tabIndex={-1}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); close(); } trapTab(box.current, e); }}
      >
        <div className="bs-top">
          <h2>{wide ? "Open beside" : "Open, with a way back"}</h2>
          <button type="button" className="bs-icon" aria-label="Close" onClick={close}><Icon name="x" /></button>
        </div>
        <input type="search" data-first aria-label="Find by title" placeholder="Find by title" value={query} onChange={(e) => { setQuery(e.target.value); setRoom(SOME); }} />
        <div className="bs-list">
          {!q && (
            <section>
              <h3>This text</h3>
              <ul>
                <li><button type="button" onClick={() => pick({ kind: "note", id: "" })}><b>My note on this</b></button></li>
                <li><button type="button" aria-expanded={places} onClick={() => setPlaces(!places)}><b>Another place in this text</b></button></li>
                {places && (
                  <li>
                    <ul className="bs-places">
                      {wide && <li><button type="button" onClick={() => pick({ kind: "item", id: doc.id, at: engine?.position().offset ?? 0 })}>Where I am now</button></li>}
                      {(sections.length > 1 ? sections : [{ title: "The beginning", start: 0 }]).slice(0, MORE).map((s) => (
                        <li key={s.start}><button type="button" onClick={() => pick({ kind: "item", id: doc.id, at: s.start })}>{s.title}</button></li>
                      ))}
                    </ul>
                  </li>
                )}
              </ul>
            </section>
          )}
          {list("Related", found.related.map(item))}
          {list(q ? "Items" : "Recent", found.items.slice(0, room).map(item))}
          {left > 0 && <button type="button" className="bs-btn" onClick={() => setRoom(room + MORE)}>Show more ({left})</button>}
          {list("Notes", found.notes.slice(0, q ? MORE : SOME).map((n) => <li key={n.id}><button type="button" onClick={() => pick({ kind: "note", id: n.id })}><b dir="auto">{n.title || "Untitled note"}</b></button></li>))}
          {q && !found.items.length && !found.notes.length && <p className="bs-empty">Nothing has that in its title.</p>}
        </div>
      </div>
    </div>
  );
}
