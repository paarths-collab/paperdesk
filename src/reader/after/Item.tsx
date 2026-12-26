// One highlight in the list: what it is, its words, the note and tags on it, and what came of it. Writing a note is in
// sight, the rest is behind ⋯.
import { NoteText } from "../../ui/map/NoteText";
import { passageWords } from "../../lib/highlightWords";
import { forgetTyped, keepTyped, typedFor } from "../typed";
import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { canonColor } from "../../lib/palette";
import type { Highlight } from "../../lib/types";
import { short } from "../kit";
import { Icon } from "../shared";
import type { Doings } from "./doings";
import { addTags, hasTag, type Came } from "./list";
import { besideName, openBeside } from "../beside/open";

export const swatch = (color: string) => ({ "--hl": `var(--sw-${canonColor(color)})` }) as CSSProperties;

/** A long list is drawn a piece at a time. */
const PIECE = 100;
export function Items({ list, draw }: { list: Highlight[]; draw(h: Highlight): ReactNode }) {
  const [room, setRoom] = useState(PIECE), rest = list.length - room;
  return <>{list.slice(0, room).map(draw)}{rest > 0 && <button type="button" className="kit-btn hl-wide" onClick={() => setRoom(room + PIECE)}>Show more ({rest})</button>}</>;
}

interface Props {
  h: Highlight;
  /** What its colour stands for. */
  label: string;
  /** Only the words: what it is and its section stand above the list. */
  bare?: boolean;
  /** The heading it is under, when that says something. */
  section?: string;
  /** Its words can't be found on the page. */
  lost?: boolean;
  inNotes: boolean;
  came: Came;
  /** The tags in use, to pick one instead of typing it. */
  tags: string[];
  on: Doings;
}

/** Not drawn again with every word that is read aloud: only when something about it, or the list, changes. */
export const Item = memo(function Item({ h, label, bare, section, lost, inNotes, came, tags, on }: Props) {
  const [editing, setEditing] = useState<"" | "note" | "tag">(""), [more, setMore] = useState(false);
  const [draft, setDraft] = useState("");
  // A remark being written stays until it is saved or cancelled, also when a phone ends the app meanwhile.
  const field = `${h.docId}:remark:${h.id}`;
  const edit = (what: "note" | "tag") => { setEditing(what); setDraft(what === "note" ? typedFor(field, h.note) : ""); };
  const write = (words: string) => { setDraft(words); if (editing === "note") keepTyped(field, words, h.note); };
  const cancel = () => { if (editing === "note") forgetTyped(field); setEditing(""); };
  const note = draft.trim(), saveNote = () => on.change(h, { note }, note ? "Note saved" : "Note removed");
  const saveTags = (typed: string) => { const all = addTags(h.tags, typed); return all.length === (h.tags?.length ?? 0) || on.change(h, { tags: all }, "Tag added"); };
  const save = () => { if (editing === "note" ? saveNote() : saveTags(draft)) { if (editing === "note") forgetTyped(field); setEditing(""); } };
  // Another filter was picked, or the item closed: a note that was being written is kept.
  const unsaved = useRef<(() => void) | null>(null);
  unsaved.current = editing === "note" ? () => { if (note !== h.note) saveNote(); forgetTyped(field); } : null;
  useEffect(() => () => unsaved.current?.(), []);
  // When the field closes, the button that opened it has the focus again.
  const box = useRef<HTMLDivElement>(null), was = useRef(editing);
  useEffect(() => {
    if (was.current && !editing && document.activeElement === document.body) box.current?.querySelector<HTMLElement>(`[data-edit="${was.current}"]`)?.focus({ preventScroll: true });
    was.current = editing;
  }, [editing]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && e.target instanceof HTMLElement && (editing === "tag" ? e.target.tagName === "INPUT" : e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
    if (e.key === "Escape") { e.stopPropagation(); cancel(); }
  };
  const words = (
    <>
      {!bare && <span className="hl-kind"><i aria-hidden="true" /><b>{label}</b>{section && <span>{section}</span>}{inNotes && <span className="rp-innotes"><Icon name="notepad" />In notes</span>}</span>}
      <span className="q">“{lost ? passageWords(h) : short(passageWords(h), 220)}”</span>
    </>
  );
  // Among a section's passages, ⋯ stands beside the words while it is all there is.
  const line = bare && !more && !editing && !came.cards.length && !came.tasks.length;
  return (
    <div className={`rp-note hl-item${line ? " is-line" : ""}`} style={swatch(h.color)} ref={box}>
      {lost ? <div className="jump">{words}</div> : <button type="button" className="jump" title="Go to it in the text" onClick={() => on.go(h)}>{words}</button>}
      {editing !== "note" && h.note && <span className="n"><NoteText text={h.note} id={h.id} /></span>}
      {!!h.tags?.length && (
        <ul className="hl-tags" aria-label="Tags">
          {h.tags.map((t) => <li key={t}>#{t}{editing === "tag" && <button type="button" aria-label={`Remove the tag ${t}`} onClick={() => on.change(h, { tags: h.tags!.filter((x) => x !== t) }, "Tag removed")}><Icon name="x" /></button>}</li>)}
        </ul>
      )}
      {editing ? (
        <div className="hl-edit" onKeyDown={keys}>
          {editing === "note" ? <textarea data-wiki={h.id} aria-label="Note" value={draft} autoFocus placeholder="Add a note…" onChange={(e) => write(e.target.value)} /> : (
            <>
              <input aria-label="New tag" value={draft} autoFocus autoCapitalize="none" placeholder="A word to find it by" maxLength={80} onChange={(e) => setDraft(e.target.value)} />
              <div className="hl-chips">{tags.filter((t) => !hasTag(h, t)).slice(0, 8).map((t) => <button key={t} type="button" onClick={() => { if (saveTags(t)) setEditing(""); }}>#{t}</button>)}</div>
            </>
          )}
          <div className="rp-actions">
            <button type="button" className="kit-btn primary" onClick={save}>{editing === "note" ? "Save note" : draft.trim() ? "Add tag" : "Done"}</button>
            {(editing === "note" || draft.trim()) && <button type="button" className="kit-btn" onClick={cancel}>Cancel</button>}
          </div>
        </div>
      ) : (
        <div className="rp-actions">
          {came.cards.map((c) => <button key={c.id} type="button" className="kit-btn hl-came" onClick={() => on.open({ card: c.id })}><Icon name="cards" />{c.kind === "word" ? "Word card" : "Flashcard"}</button>)}
          {came.tasks.map((t) => <button key={t.id} type="button" className="kit-btn hl-came" onClick={() => on.open({ task: t.id })}><Icon name={t.done ? "check" : "task"} />{t.done ? "Action, done" : "Action"}</button>)}
          {lost && <button type="button" className="kit-btn" onClick={() => on.searchFor(h)}><Icon name="search" />Search for it</button>}
          {(!bare || more) && <button type="button" className="kit-btn" data-edit="note" onClick={() => edit("note")}><Icon name="note" />{h.note ? "Edit note" : "Add note"}</button>}
          {more && (
            <>
              <button type="button" className="kit-btn" onClick={() => on.notepad(h)}><Icon name="notepad" />To notepad</button>
              {!lost && <button type="button" className="kit-btn" onClick={() => openBeside({ kind: "item", id: h.docId, h: h.id })}><Icon name="panel" />{besideName()}</button>}
              <button type="button" className="kit-btn" data-edit="tag" onClick={() => edit("tag")}><Icon name="tag" />{h.tags?.length ? "Edit tags" : "Add a tag"}</button>
              <button type="button" className="kit-btn" onClick={() => on.remove(h)}><Icon name="trash" />Remove</button>
            </>
          )}
          <button type="button" className="kit-btn hl-dots" aria-label={more ? "Fewer actions" : "More actions"} aria-expanded={more} onClick={() => setMore(!more)}><Icon name={more ? "x" : "more"} /></button>
        </div>
      )}
    </div>
  );
});
