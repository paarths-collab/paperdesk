// "Anything to remember about today?": one free note for a day. It is an ordinary note, titled with the date, with
// the same id on every device, so it is found and searched with the rest. Saved as it is typed.
import { useEffect, useRef, useState } from "react";
import type { Note } from "../../lib/types";
import { getNote, newNote, removeNote, restoreNote, saveNote } from "../deps";
import { messageFor } from "../errors";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { bodyOf, noteDoc } from "./noteText";
import { dayNoteId } from "./logic";
import { longDay } from "./words";

const PAUSE_MS = 600;

export function DayNote({ day, today }: { day: string; today: boolean }) {
  const id = dayNoteId(day), title = longDay(day, true);
  /** Null while looking. */
  const [text, setText] = useState<string | null>(null), [rich, setRich] = useState(false), [saved, setSaved] = useState(false);
  const note = useRef<Note | null>(null), typed = useRef<string | null>(null), busy = useRef(Promise.resolve()), timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let live = true;
    void getNote(id).then((n) => {
      if (!live) return;
      note.current = n ?? null;
      const body = n ? bodyOf(n) : "";
      setRich(body === null);
      setText(body ?? n!.text);
    }, () => { if (live) setText(""); });
    return () => { live = false; };
  }, [id]);

  const save = () => {
    clearTimeout(timer.current);
    const body = typed.current;
    if (body === null) return;
    typed.current = null;
    busy.current = busy.current.then(async () => {
      if (!body.trim()) {
        if (note.current) { await removeNote(id); note.current = null; }
        return;
      }
      // A note for this day that was put in Trash is taken up again, not copied.
      if (!note.current) await restoreNote(id);
      const old = note.current ?? (await getNote(id));
      const doc = noteDoc(title, body);
      const next = await saveNote({ ...newNote(), ...old, id, title, doc, text: `${title}\n${body}` }, old ? { expectedDoc: old.doc } : {});
      if (next?.id === id) note.current = next;
      setSaved(true);
    }).catch((e) => { typed.current ??= body; toast(`Couldn’t save your note. ${messageFor(e)}`, true); });
  };
  const latest = useRef(save);
  latest.current = save;
  // Leaving the page, the screen or the app saves what was typed.
  useEffect(() => {
    const flush = () => latest.current();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => { window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", flush); flush(); };
  }, []);

  if (text === null) return null;
  const change = (v: string) => { setText(v); setSaved(false); typed.current = v; clearTimeout(timer.current); timer.current = setTimeout(() => latest.current(), PAUSE_MS); };
  const ask = `Anything to remember about ${today ? "today" : "this day"}?`;
  return (
    <section className="in-part in-note">
      <h2><label htmlFor="in-note">{ask}</label></h2>
      {rich ? <p className="in-said" id="in-note">{text}</p> : <textarea id="in-note" dir="auto" rows={3} value={text} onChange={(e) => change(e.target.value)} onBlur={save} />}
      <p className="muted small">
        <span role="status">{saved ? "Saved to your notes. " : ""}</span>
        {(rich || saved) && <a href={hrefFor.notes(id)}>{rich ? "Edit in Notes" : "Open in Notes"}</a>}
      </p>
    </section>
  );
}
