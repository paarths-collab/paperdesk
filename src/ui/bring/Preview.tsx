// What was found, before anything is saved: each book with its counts, what is new and what is here already.
// A book can be left out, renamed, or joined with another one.
import { useState } from "react";
import { counted } from "../../lib/bring/book";
import { alike } from "../../lib/bring/match";
import { changes, type Plan } from "../../lib/bring/save";
import { SOURCE_NAMES, type Read } from "../../lib/bring/types";
import { ShowMore } from "../common";

export interface Choice { plan: Plan; include: boolean }

const PAGE = 60;
/** The first letters of the title's first two telling words. */
const initials = (title: string) => {
  const words = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const telling = words.filter((w) => !/^(the|a|an|der|die|das|le|la|les|el|los|il)$/i.test(w));
  return (telling.length ? telling : words).slice(0, 2).map((w) => Array.from(w)[0].toUpperCase()).join("");
};
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : more}`;

/** Can saving do anything for this book? */
export const worth = (p: Plan): boolean => !p.known || p.known.removed || changes(p) > 0;

function state(p: Plan): string {
  if (!p.known) return "New";
  if (p.known.removed) return p.known.record.undone ? "New" : "You removed this one";
  const added = p.merged.added.length, changed = new Set([...p.merged.grown, ...p.merged.noted]).size;
  return added ? `${many(added, "new one", "new ones")} since last time` : changed ? `${many(changed, "passage")} changed` : "Already here";
}

/** Another book in the list that may be this one: asked on the one whose title says more. */
function twin(choices: Choice[], at: number): number {
  const { plan } = choices[at];
  if (plan.known) return -1;
  return choices.findIndex((c, i) => i !== at && c.plan.book.source === plan.book.source && c.plan.keys[0].length < plan.keys[0].length && alike(c.plan.keys[0], plan.keys[0]));
}

function Book(props: { at: number; choices: Choice[]; onInclude: (on: boolean) => void; onRename: (title: string) => void; onJoin: (into: number) => void; onSame: () => void }) {
  const { plan, include } = props.choices[props.at];
  const [editing, setEditing] = useState(false);
  const marks = plan.merged.marks;
  const kept = marks.filter((m) => m.cut === "limit").length, short = marks.filter((m) => m.cut === "short").length;
  const can = worth(plan);
  const other = twin(props.choices, props.at);
  const near = other >= 0 ? props.choices[other].plan.title : plan.maybe?.title;
  return (
    <li className="bring-book" data-off={!include || undefined}>
      <label className="bring-tick"><input type="checkbox" checked={include && can} disabled={!can} aria-label={`Bring ${plan.title}`} onChange={(e) => props.onInclude(e.target.checked)} /></label>
      <span className="bring-cover" aria-hidden="true">{initials(plan.title)}</span>
      <div className="bring-about">
        <b dir="auto">{plan.title}</b>
        <span className="muted small">{[plan.book.author, SOURCE_NAMES[plan.book.source]].filter(Boolean).join(" · ")}</span>
        <span className="small">{counted(marks)} · <em>{state(plan)}</em></span>
        {kept > 0 && <span className="muted small">{many(kept, "passage")} kept back by the publisher’s limit: only the place comes over.</span>}
        {short > 0 && <span className="muted small">{many(short, "passage")} cut short by the source.</span>}
        {near !== undefined && (
          <span className="small bring-ask">The same book as “{near}”{other < 0 ? ", which you have already" : ""}? They stay two unless you say so.
            <button type="button" className="btn sm ghost" onClick={() => (other >= 0 ? props.onJoin(other) : props.onSame())}>Yes, the same</button>
          </span>
        )}
        {editing ? (
          <span className="bring-acts" role="group" aria-label={`Change ${plan.title}`}>
            <input className="bring-title" defaultValue={plan.title} aria-label="Title" autoFocus
              onBlur={(e) => { const t = e.target.value.trim(); if (t && t !== plan.title) props.onRename(t); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.currentTarget.blur(); setEditing(false); } }} />
            {props.choices.length > 1 && props.choices.length <= 200 && (
              <select aria-label={`${plan.title} is the same book as`} value="" onChange={(e) => { if (e.target.value) { setEditing(false); props.onJoin(Number(e.target.value)); } }}>
                <option value="">Same book as…</option>
                {props.choices.map((c, i) => (i !== props.at && c.plan.book.source === plan.book.source ? <option key={i} value={i}>{c.plan.title}</option> : null))}
              </select>
            )}
            <button type="button" className="btn sm" onClick={() => setEditing(false)}>Done</button>
          </span>
        ) : (
          <span className="bring-acts"><button type="button" className="btn sm ghost bring-change" onClick={() => setEditing(true)} aria-label={`Change ${plan.title}`}>Change</button></span>
        )}
      </div>
    </li>
  );
}

export function Preview(props: {
  choices: Choice[]; read: Read; words: boolean; files: number; busy: boolean;
  onInclude: (at: number, on: boolean) => void; onRename: (at: number, title: string) => void; onJoin: (at: number, into: number) => void; onSame: (at: number) => void;
  onWords: (on: boolean) => void; onSave: () => void; onCancel: () => void;
}) {
  const { choices, read } = props;
  const [shown, setShown] = useState(PAGE);
  const chosen = choices.filter((c) => c.include && worth(c.plan)).length;
  const words = props.words ? read.words.length : 0;
  const label = [chosen && many(chosen, "book"), words && many(words, "word"), props.files && many(props.files, "file")].filter(Boolean).join(" and ");

  return (
    <>
      {read.notes.map((n, i) => <p key={i} className="bring-note">{n}</p>)}
      <ul className="bring-books">
        {choices.slice(0, shown).map((c, i) => (
          <Book key={`${c.plan.keys[0]}|${c.plan.book.source}`} at={i} choices={choices}
            onInclude={(on) => props.onInclude(i, on)} onRename={(t) => props.onRename(i, t)} onJoin={(into) => props.onJoin(i, into)} onSame={() => props.onSame(i)} />
        ))}
      </ul>
      {choices.length > shown && <ShowMore left={choices.length - shown} onMore={() => setShown(shown + PAGE)} />}
      {read.words.length > 0 && (
        <label className="bring-check">
          <input type="checkbox" checked={props.words} onChange={(e) => props.onWords(e.target.checked)} />
          <span>{many(read.words.length, "saved word")} from “My Words”, as word cards</span>
        </label>
      )}
      {props.files > 0 && <p>{many(props.files, "book file")} too. {props.files === 1 ? "It goes" : "They go"} into your library as usual.</p>}
      {read.skipped.length > 0 && (
        <details className="bring-skipped">
          <summary>{many(read.skipped.length, "entry", "entries")} couldn’t be read</summary>
          <ul>{read.skipped.slice(0, 50).map((s, i) => <li key={i}><span>{s.why}</span><pre>{s.shown}</pre></li>)}</ul>
        </details>
      )}
      <div className="bring-foot">
        <button type="button" className="btn primary" disabled={!label || props.busy} onClick={props.onSave}>{label ? `Save ${label}` : "Nothing new to save"}</button>
        <button type="button" className="btn ghost" disabled={props.busy} onClick={props.onCancel}>Cancel</button>
      </div>
    </>
  );
}
