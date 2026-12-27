// Writing a card by hand, or changing one: a question, a sentence with words to hide by tapping them, or a word.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { words } from "../../lib/sentences";
import type { Card } from "../../lib/types";
import { addCard, updateCard } from "../deps";
import { messageFor } from "../errors";
import { trapTab } from "../focusTrap";
import { cardOf, differs, draftOf, type Draft, type Field, type Form } from "./draft";
import { retyped, toggled, type Hiding } from "./hiding";

/** The kinds someone can write by hand. Questions with options come from the reader. */
const FORMS: [Form, string][] = [["basic", "Question"], ["cloze", "Missing word"], ["word", "Word"]];

/** `card`: the one to change; none for a new one. `form` and `docId`: what a new one starts with. */
export function EditCard({ card, form: kind = "basic", docId, items = [], onSaved, onClose }: {
  card?: Card; form?: Form; docId?: string; items?: readonly { id: string; title: string }[]; onSaved(c: Card): void; onClose(): void;
}) {
  const [first] = useState((): Draft => ({ ...draftOf(card, docId), ...(card ? {} : { form: kind }) })), [d, setD] = useState(first);
  const [wrong, setWrong] = useState<{ missing: string; at?: Field } | null>(null), [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Draft>) => { setD((x) => ({ ...x, ...patch })); setWrong(null); };
  const close = () => { if (!differs(d, first) || confirm("Leave without saving what you wrote?")) onClose(); };
  const at = (name: Field) => ({ name, "aria-invalid": wrong?.at === name || undefined, "aria-describedby": wrong?.at === name ? "pr-missing" : undefined });

  async function save() {
    const r = cardOf(d, card);
    if ("missing" in r) { setWrong(r); box.current?.querySelector<HTMLElement>(`[name="${r.at}"]`)?.focus(); return; }
    setBusy(true);
    try { onSaved(card ? await updateCard(card.id, r.card) : await addCard(r.card)); } catch (e) { setWrong({ missing: `Couldn’t save it. ${messageFor(e)}` }); setBusy(false); }
  }

  return (
    <Dialog title={card ? "Change this flashcard" : "New flashcard"} box={box} onClose={close} onSubmit={() => { if (!busy) void save(); }} foot={<>
      <button className="btn ghost" type="button" onClick={close}>Cancel</button>
      <button className="btn primary" type="submit" disabled={busy}>Save</button>
    </>}>
      {!card && (
        <div className="seg pr-forms" role="group" aria-label="What kind of flashcard">
          {FORMS.map(([f, name]) => <button key={f} type="button" aria-pressed={d.form === f} onClick={() => set({ form: f })}>{name}</button>)}
        </div>
      )}
      {d.form === "cloze" ? <Sentence hiding={d.hiding} more={d.more} field={at("hiding")} onChange={set} />
        : d.form === "word" ? <>
          <label className="field">Word<input {...at("front")} value={d.front} autoComplete="off" onChange={(e) => set({ front: e.target.value })} data-first /></label>
          <Area label="What it means" value={d.back} onChange={(back) => set({ back })} hint={card ? undefined : "You can leave this empty. The flashcard asks you then."} />
          <Area label="A sentence with it, if you like" value={d.context} onChange={(context) => set({ context })} />
        </> : <>
          <Area label="Question" field={at("front")} value={d.front} onChange={(front) => set({ front })} first />
          <Area label={d.form === "quiz" ? "The right answer" : "Answer"} field={at("back")} value={d.back} onChange={(back) => set({ back })} />
          {d.form === "quiz" && <>
            <Area label="Other answers, one on each line" field={at("others")} value={d.others} onChange={(others) => set({ others })} />
            <Area label="Why, if you like" value={d.why} onChange={(why) => set({ why })} />
          </>}
        </>}
      {!card && items.length > 0 && (
        <label className="field">Goes with
          <select value={d.docId} onChange={(e) => set({ docId: e.target.value })}>
            <option value="">No item</option>
            {items.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </label>
      )}
      {card && <label className="pr-tick"><input type="checkbox" checked={d.paused} onChange={(e) => set({ paused: e.target.checked })} /><span>Don’t ask this one for now</span></label>}
      {wrong && <p className="dlg-err" role="alert" id="pr-missing">{wrong.missing}</p>}
    </Dialog>
  );
}

function Area({ label, value, onChange, hint, first, field }: { label: string; value: string; onChange(v: string): void; hint?: string; first?: boolean; field?: object }) {
  return <label className="field">{label}<textarea {...field} rows={2} value={value} onChange={(e) => onChange(e.target.value)} data-first={first || undefined} />{hint && <small>{hint}</small>}</label>;
}

/** The sentence, and under it the same sentence to tap in. */
function Sentence({ hiding, more, field, onChange }: { hiding: Hiding; more: string; field: object; onChange(p: Partial<Draft>): void }) {
  const [hadMore] = useState(!!more), { text, hidden } = hiding, ws = words(text);
  return (
    <>
      <Area label="Sentence" field={field} value={text} onChange={(v) => onChange({ hiding: retyped(hiding, v) })} first />
      {ws.length > 0 && (
        <div className="field" role="group" aria-label="Tap the words to hide">
          <span aria-hidden="true">Tap the words to hide</span>
          <p className="pr-words" dir="auto">
            {ws.map(([a, b], i) => <button key={i} type="button" aria-pressed={hidden.has(i)} onClick={() => onChange({ hiding: toggled(hiding, i) })}>{text.slice(a, b)}</button>)}
          </p>
        </div>
      )}
      {hadMore && <Area label="Shown with the answer" value={more} onChange={(v) => onChange({ more: v })} />}
    </>
  );
}

/** Over the page, at the bottom on phones. The focus stays in it and goes back where it was. A press beside it does nothing: words are easily lost that way. */
function Dialog({ title, box, onClose, onSubmit, foot, children }: { title: string; box: React.RefObject<HTMLDivElement | null>; onClose(): void; onSubmit(): void; foot: ReactNode; children: ReactNode }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[data-first]")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close.current(); } else trapTab(box.current, e); };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); before?.focus?.(); };
  }, [box]);
  return (
    <div className="dlg-back">
      <div ref={box} className="dlg pr-dlg" role="dialog" aria-modal="true" aria-label={title}>
        <form noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
          <h2>{title}</h2>
          <div className="dlg-body">{children}</div>
          <div className="dlg-foot">{foot}</div>
        </form>
      </div>
    </div>
  );
}
