// Writing a note and tags on a highlight, adding one tag to several, and choosing what highlights are.
import { passageWords } from "../../lib/highlightWords";
import { useId, useState } from "react";
import { canonColor } from "../../lib/palette";
import { colorName, meaningInfo, meaningOf, type Meanings } from "../../lib/meanings";
import { fold } from "../../lib/search";
import type { Highlight } from "../../lib/types";
import { Dialog } from "../Folders";
import { Icon } from "../icons";
import { cardColor } from "../quoteCard";
import { kindOf } from "./model";
import { TAG_MAX, renamed, withTags } from "./tags";

/** A field for a new tag, with the tags in use that fit what is typed, a tap away. */
export function TagField({ value, onChange, have, all, onPick }: { value: string; onChange(v: string): void; have: readonly string[]; all: readonly string[]; onPick(tag: string): void }) {
  const typed = fold(value.split(",").pop()!.trim().replace(/^#+/, ""));
  const fits = all.filter((t) => !have.some((x) => fold(x) === fold(t)) && fold(t).includes(typed)).slice(0, 8);
  const id = useId();
  return (
    <div className="hl-tagfield">
      <label className="field" htmlFor={id}>Add a tag<input id={id} type="text" value={value} maxLength={TAG_MAX * 2} autoComplete="off" autoCapitalize="none" onChange={(e) => onChange(e.target.value)} /></label>
      {fits.length > 0 && <div role="group" aria-label="Tags you have used">{fits.map((t) => <button key={t} type="button" className="chip" onClick={() => onPick(t)}>{t}</button>)}</div>}
    </div>
  );
}

export function EditDialog({ h, all, onSave, onClose }: { h: Highlight; all: readonly string[]; onSave(patch: Pick<Highlight, "note" | "tags">): void; onClose(): void }) {
  const [note, setNote] = useState(h.note), [tags, setTags] = useState<string[]>(h.tags ?? []), [typed, setTyped] = useState("");
  const add = (t: string) => { setTags(withTags(tags, t)); setTyped(""); };
  return (
    <Dialog title="Note and tags" onClose={onClose} onSubmit={() => { onSave({ note: note.trim(), tags: withTags(tags, typed) }); onClose(); }} foot={<>
      <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
      <button className="btn primary" type="submit">Save</button>
    </>}>
      <blockquote className="hl-said" dir="auto">{passageWords(h).length > 200 ? `${passageWords(h).slice(0, 200)}…` : passageWords(h)}</blockquote>
      <label className="field">Note<textarea data-wiki={h.id} rows={3} value={note} dir="auto" onChange={(e) => setNote(e.target.value)} /></label>
      {tags.length > 0 && (
        <p className="hl-mytags">
          {tags.map((t) => <button key={t} type="button" className="chip" aria-label={`Remove the tag ${t}`} onClick={() => setTags(renamed(tags, t, ""))}>{t}<Icon name="x" /></button>)}
        </p>
      )}
      <TagField value={typed} onChange={setTyped} have={tags} all={all} onPick={add} />
    </Dialog>
  );
}

export function TagDialog({ n, all, onSave, onClose }: { n: number; all: readonly string[]; onSave(typed: string): void; onClose(): void }) {
  const [typed, setTyped] = useState("");
  const save = (t: string) => { if (withTags([], t).length) { onSave(t); onClose(); } };
  return (
    <Dialog title={n === 1 ? "Tag 1 highlight" : `Tag ${n} highlights`} onClose={onClose} onSubmit={() => save(typed)} foot={<>
      <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
      <button className="btn primary" type="submit" disabled={!withTags([], typed).length}>Add tag</button>
    </>}>
      <TagField value={typed} onChange={setTyped} have={[]} all={all} onPick={save} />
    </Dialog>
  );
}

/** The colours of the highlight menu (and any already on these), each with its name and what follows. */
export function KindDialog({ colors, meanings, now, onPick, onClose }: { colors: readonly string[]; meanings: Meanings; now?: string; onPick(color: string): void; onClose(): void }) {
  const list = [...new Set(colors.map(canonColor))];
  return (
    <Dialog title="What is it?" onClose={onClose} foot={<button className="btn ghost" type="button" onClick={onClose}>Cancel</button>}>
      <div className="hl-kinds">
        {list.map((c) => {
          const does = meaningOf(c, meanings), k = kindOf(c, meanings);
          return (
            <button key={c} type="button" aria-pressed={now !== undefined && canonColor(now) === c} onClick={() => { onPick(c); onClose(); }}>
              <i style={{ background: cardColor(c) }} aria-hidden="true" />
              <span><b>{k.label}</b><small>{does ? meaningInfo(does).next : `Just ${colorName(c).toLowerCase()}, nothing else`}</small></span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
