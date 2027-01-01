// Saving how the page is set now under a name of your own, and changing that later.
import { useId, useState } from "react";
import type { Comfort, Preset, Settings } from "../../lib/types";
import { Seg, Toggle } from "../sheet";
import { LENGTHS, STARTS, freeName, sameName, usualComfort } from "./aids";

export type Draft = Pick<Preset, "name" | "start" | "minutes" | "questions" | "modes" | "comfort">;
/** The form's first answers: the preset as it is, or a new one from how the page is set now. */
export const draftOf = (p: Preset | null, now: Pick<Settings, "modes" | "comfort">, own: readonly Preset[]): Draft =>
  p ? { name: p.name, start: p.start, minutes: p.minutes, questions: p.questions, modes: p.modes, comfort: p.comfort }
    : { name: freeName(own), start: "page", minutes: 0, questions: false, modes: now.modes, comfort: usualComfort(now.comfort) ? null : now.comfort };

/** The fields. The buttons are in the sheet's footer and belong to the form by its id.
 *  `spacing`: the spacing and contrast it gets when they are to come along. */
export function PresetForm({ id, title, draft: d, spacing, own, editing, onChange, onSave }: {
  id: string; title: string; draft: Draft; spacing: Comfort; own: readonly Preset[]; editing?: string; onChange(patch: Partial<Draft>): void; onSave(): void;
}) {
  const [problem, setProblem] = useState(""), name = `${id}-name`, start = useId(), said = useId();
  const lengths = LENGTHS.some(([n]) => n === d.minutes) ? LENGTHS : [...LENGTHS, [d.minutes, String(d.minutes)] as const];
  const submit = () => {
    const other = sameName(own, d.name, editing);
    if (d.name.trim() && !other) return onSave();
    setProblem(other ? `You already have “${other.name}”. Please choose another name.` : "Give it a name, so you can find it again.");
    document.getElementById(name)?.focus();
  };
  return (
    <form id={id} className="wy-form" aria-label={title} tabIndex={-1} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label htmlFor={name}>Name</label>
      <input
        id={name} className="rx-field" value={d.name} maxLength={40} autoComplete="off" enterKeyHint="done"
        aria-invalid={!!problem || undefined} aria-describedby={problem ? said : undefined} onChange={(e) => { setProblem(""); onChange({ name: e.target.value }); }}
      />
      {problem && <p className="rx-error" id={said} role="alert">{problem}</p>}
      <label htmlFor={start}>Start with</label>
      <select id={start} className="rx-field" value={d.start} onChange={(e) => onChange({ start: e.target.value as Draft["start"] })}>
        {STARTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      <p className="wy-label" aria-hidden="true">Stop after (minutes)</p>
      <Seg name="Stop after (minutes)" value={d.minutes} options={lengths} onPick={(minutes) => onChange({ minutes })} />
      <Toggle name="Questions after each section" about="A quick one about what you’ve just read." on={d.questions} onChange={(questions) => onChange({ questions })} />
      <Toggle name="With this spacing and contrast" about="The room between letters, words and paragraphs comes along." on={d.comfort !== null} onChange={(on) => onChange({ comfort: on ? spacing : null })} />
    </form>
  );
}
