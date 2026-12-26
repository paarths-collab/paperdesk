// "Anything to remember about today?": one free note for a day. It is an ordinary note, titled with the date, with
// the same id on every device, so it is found and searched with the rest. Saved as it is typed, and never over words
// written elsewhere that this box hasn't shown: the stored note is read before every save.
import { useEffect, useRef, useState } from "react";
import { createAutosave } from "../../lib/notesAutosave";
import type { Note } from "../../lib/types";
import { forgetUnsaved, keepUnsaved, unsavedFor } from "../../lib/unsavedNotes";
import { getNote, newNote, removeNote, restoreNote, saveNote, useLive } from "../deps";
import { messageFor } from "../errors";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { addedTo, bodyOf, joinBodies, noteDoc } from "./noteText";
import { dayNoteId } from "./logic";
import { longDay } from "./words";

const PAUSE_MS = 600;

/** Beside an unsaved copy: the texts it was typed over, so that a correction isn't taken for something new. */
const overKey = (id: string) => `reader:unsaved-day:${id}`;
const keepOver = (id: string, body: string, over: string[]) => {
  try { localStorage.setItem(overKey(id), JSON.stringify({ body, over })); } catch { /* blocked or full: both texts are kept then */ }
};
/** The stored text this unsaved one takes the place of: `stored` itself when nothing was written since. */
function typedOver(id: string, body: string, stored: string): string {
  try {
    const kept = JSON.parse(localStorage.getItem(overKey(id)) ?? "null") as { body?: unknown; over?: unknown } | null;
    if (kept?.body !== body || !Array.isArray(kept.over)) return "";
    const over = kept.over.filter((x): x is string => typeof x === "string");
    return over.includes(stored) ? stored : over[0] ?? "";
  } catch {
    return "";
  }
}
const forget = (id: string) => {
  forgetUnsaved(id);
  try { localStorage.removeItem(overKey(id)); } catch { /* nothing to do */ }
};

export function DayNote({ day, today }: { day: string; today: boolean }) {
  const title = longDay(day, true);
  /** The note written into: the day's own, or the copy made if a save ever clashed. */
  const [id, setId] = useState(() => dayNoteId(day)), target = useRef(id);
  /** Null while looking. */
  const [text, setText] = useState<string | null>(null), [rich, setRich] = useState(false), [saved, setSaved] = useState(false);
  /** The note as last seen or saved here, and what the box holds. */
  const note = useRef<Note | null>(null), box = useRef<string | null>(null), told = useRef(false);
  /** The text on its way to the database, which may or may not have arrived when the page goes. */
  const sending = useRef<string | null>(null);

  const show = (n: Note | null) => {
    note.current = n;
    const body = n ? bodyOf(n) : "";
    box.current = body ?? n!.text;
    setRich(body === null);
    setText(box.current);
  };
  const put = (body: string) => { box.current = body; setText(body); };
  const draft = (body: string) => ({ doc: noteDoc(title, body), text: `${title}\n${body}`, quotes: [] });

  const save = async () => {
    const at = target.current, old = note.current;
    // A note that only the notes editor can change is never written over from here.
    if (old && bodyOf(old) === null) return;
    let stored = await getNote(at), takenUp = false;
    // A note for this day that was put in Trash is taken up again, not copied.
    if (!stored && box.current?.trim()) { stored = await restoreNote(at); takenUp = !!stored; }
    const base = old ? bodyOf(old)! : "", theirs = stored ? bodyOf(stored) : "";
    let body = box.current ?? "", doc: unknown = noteDoc(title, body), said = `${title}\n${body}`;
    if (stored && !takenUp && theirs !== base) {
      if (theirs === null) {
        if (body.trim() && body !== base) { doc = addedTo(stored, body); said = `${stored.text}\n${body}`; }
        else { show(stored); return; }
      } else {
        body = joinBodies(base, theirs, body);
        put(body);
        doc = noteDoc(title, body); said = `${title}\n${body}`;
      }
    } else if (!body.trim()) {
      if (stored) await removeNote(at);
      note.current = null;
      forget(at);
      return;
    }
    sending.current = bodyOf({ doc });
    const next = await saveNote({ ...newNote(), ...stored, id: at, title, doc, text: said }, stored ? { expectedDoc: stored.doc } : {});
    forget(at);
    if (next) {
      note.current = next;
      if (next.id !== at) { target.current = next.id; setId(next.id); }
      if (bodyOf(next) === null) show(next);
    }
    told.current = false;
    setSaved(true);
  };
  const latest = useRef(save);
  latest.current = save;
  /** Kept in this browser too, for when the database can't be written. */
  const aside = () => {
    const body = box.current, was = note.current ? bodyOf(note.current) : "";
    if (!body?.trim()) return;
    keepUnsaved(target.current, draft(body));
    // A note only the notes editor can change is added to, never replaced.
    if (was !== null) keepOver(target.current, body, sending.current === null ? [was] : [was, sending.current]);
  };
  const [saver] = useState(() => createAutosave<string>({
    delay: PAUSE_MS,
    save: () => latest.current().catch((e) => {
      aside();
      if (!told.current) toast(`Couldn’t save your note. ${messageFor(e)}`, true);
      told.current = true;
      throw e;
    }),
  }));

  // The box follows what is written elsewhere while nothing typed here is waiting.
  const stored = useLive<Note | null | undefined>(() => getNote(id).then((n) => n ?? null, () => null), [id], undefined);
  useEffect(() => {
    if (stored === undefined || saver.busy()) return;
    if (box.current === null) {
      show(stored);
      // Words that couldn't be saved the last time come back.
      const kept = unsavedFor(id, stored?.updatedAt ?? 0, stored?.text ?? ""), body = kept && bodyOf(kept);
      // (With the note as not yet seen, so that they are added under what only the notes editor can change.)
      if (body && stored && bodyOf(stored) === null) { note.current = null; box.current = body; saver.change(body); setText(stored.text); }
      else if (body) {
        const now = stored ? bodyOf(stored)! : "";
        const over = typedOver(id, body, now);
        // Nothing written since: what was kept is simply the newer text, corrections and deletions too.
        put(over === now ? body : joinBodies(over, now, body));
        saver.change(box.current!);
      }
      return;
    }
    const was = note.current;
    if (stored && was && stored.updatedAt < was.updatedAt) return;
    if ((stored ? bodyOf(stored) : "") === (was ? bodyOf(was) : "") && stored?.text === was?.text) note.current = stored;
    else show(stored);
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the page, the screen or the app saves what was typed.
  useEffect(() => {
    const flush = () => { if (saver.busy()) aside(); void saver.flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => { window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", flush); void saver.flush(); };
  }, [saver]); // eslint-disable-line react-hooks/exhaustive-deps

  if (text === null) return null;
  const change = (v: string) => { put(v); setSaved(false); saver.change(v); };
  const ask = `Anything to remember about ${today ? "today" : "this day"}?`;
  return (
    <section className="in-part in-note">
      <h2><label htmlFor="in-note">{ask}</label></h2>
      {rich ? <p className="in-said" id="in-note">{text}</p> : <textarea id="in-note" dir="auto" rows={3} value={text} onChange={(e) => change(e.target.value)} onBlur={() => void saver.flush()} />}
      <p className="muted small">
        <span role="status">{saved ? (id === dayNoteId(day) ? "Saved to your notes. " : "Saved to a copy in your notes. ") : ""}</span>
        {(rich || saved) && <a href={hrefFor.notes(id)}>{rich ? "Edit in Notes" : "Open in Notes"}</a>}
      </p>
    </section>
  );
}
