// "Send to note…": pick a standalone note (or start a new one) for a highlight. The quote goes in at
// the end of that note with a link back to the passage (#/read/<id>?h=<highlight>), and the highlight
// id is added to the note's quotes (for the "In notes" marker).
import { useEffect, useRef, useState } from "react";
import type { Doc, Highlight, Note } from "../lib/types";
import { getNote, listNotes, newNote, saveNote } from "../lib/repo";
import { addBlocks, docToText, quotesInDoc, titleFromText } from "../lib/notesMarkdown";
import { quoteCards } from "../ui/quoteCard";
import { trapTab } from "../ui/focusTrap";
import { short } from "./kit";
import { Icon } from "./shared";

export async function sendToNote(noteId: string | null, h: Highlight, doc: { id: string; title: string }): Promise<Note | undefined> {
  const base = noteId ? await getNote(noteId) : newNote();
  if (!base) return undefined;
  const next = addBlocks(base.doc, quoteCards([h], { title: doc.title || "Untitled", docId: doc.id }));
  const text = docToText(next);
  return saveNote({ id: base.id, title: base.title || titleFromText(text), doc: next, text, docId: base.docId, quotes: [...new Set([...base.quotes, ...quotesInDoc(next)])] });
}

export function NotePicker({ highlight, doc, onClose, toast }: { highlight: Highlight | null; doc: Doc; onClose(): void; toast(m: string): void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(null);

  useEffect(() => {
    if (!highlight) return;
    back.current = document.activeElement;
    let live = true;
    setNotes(null); setQ("");
    listNotes().then((all) => { if (live) setNotes(all.filter((n) => !n.docId)); }, () => { if (live) setNotes([]); });
    const t = setTimeout(() => box.current?.querySelector<HTMLElement>("input")?.focus(), 30);
    return () => { live = false; clearTimeout(t); (back.current as HTMLElement | null)?.focus?.(); };
  }, [highlight]);

  if (!highlight) return null;
  const shown = (notes ?? []).filter((n) => !q.trim() || `${n.title}\n${n.text}`.toLowerCase().includes(q.trim().toLowerCase()));
  const send = async (id: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const n = await sendToNote(id, highlight, { id: doc.id, title: doc.title });
      if (n) toast(`Sent to “${short(n.title || "Untitled note", 40)}”`);
      else toast("That note was removed meanwhile");
      onClose();
    } catch (e) {
      console.error("Paperdesk: send to note failed", e);
      toast("Couldn’t save the note on this device");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rp-modal" role="presentation" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={box}
        className="rp-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Send to note"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } else trapTab(box.current, e); }}
      >
        <div className="rp-row">
          <h2 className="rp-dlg-title">Send to note…</h2>
          <span className="kit-spacer" />
          <button className="kit-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </div>
        <p className="rp-quote" style={{ "--accent": `var(--sw-${highlight.color})` } as React.CSSProperties}>“{short(highlight.text, 200)}”</p>
        <input className="rp-input" type="search" placeholder="Find a note" aria-label="Find a note" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="rp-results rp-pick">
          <li><button className="rp-hit" disabled={busy} onClick={() => void send(null)}><b><Icon name="plus" />New note</b><span className="rp-meta">Starts a note with this quote</span></button></li>
          {notes === null && <li className="rp-meta">Loading your notes…</li>}
          {shown.map((n) => (
            <li key={n.id}>
              <button className="rp-hit" disabled={busy} onClick={() => void send(n.id)}>
                <b>{n.title || "Untitled note"}</b>
                <span className="rp-meta">{short(n.text.replace(/^.*\n?/, ""), 90) || "Empty"}</span>
              </button>
            </li>
          ))}
          {notes !== null && !shown.length && <li className="rp-meta">{q ? "No note matches." : "No notes yet."}</li>}
        </ul>
      </div>
    </div>
  );
}
