// Settings → Highlight colours: which colours are in the menu, what each one is called, and what happens to a passage
// that is marked with it.
import { useEffect, useState, type CSSProperties } from "react";
import { changeMeaning, colorName, isUsual, LABEL_MAX, labelOf, MEANINGS, meaningOf, type Meanings } from "../../lib/meanings";
import { validColors } from "../../lib/palette";
import type { HighlightMeaning, Settings } from "../../lib/types";
import { HighlightPicker } from "../ColourChoices";
import { saveSettings } from "../common";
import { toast } from "../toast";
import { Section } from "./parts";
import "./colours.css";

/** `active`: its tab is open. */
export function ColoursSection({ settings, active }: { settings: Settings; active: boolean }) {
  // Shown at once, and the next change builds on it even while this one is still being saved.
  const [meanings, setMeanings] = useState(settings.meanings);
  useEffect(() => setMeanings(settings.meanings), [settings.meanings]);
  const change = (color: string, to?: Partial<HighlightMeaning>) => {
    const next = changeMeaning(meanings, color, to);
    setMeanings(next);
    void saveSettings({ meanings: next });
  };
  return (
    <Section id="colours" title="Highlight colours" lead="Pick up to 6 of the 10 for your highlight menu. Each one is mixed for the page colour you read on, so the words stay easy to read.">
      <HighlightPicker colors={settings.colors} onColors={(colors) => saveSettings({ colors })} toast={toast} />
      <h3>What they mean</h3>
      <p className="muted">Give a colour a name of your own, or choose what happens to a passage when you mark it. That starts with the next one you highlight; nothing you marked before is changed.</p>
      {active && <ul className="colour-rows">{validColors(settings.colors).map((c) => <Colour key={c} color={c} meanings={meanings} onChange={(to) => change(c, to)} />)}</ul>}
    </Section>
  );
}

/** One colour of the menu. `onChange` without anything brings the usual name and effect back. */
function Colour({ color, meanings, onChange }: { color: string; meanings: Meanings; onChange(to?: Partial<HighlightMeaning>): void }) {
  const name = colorName(color), label = labelOf(color, meanings), [text, setText] = useState(label);
  useEffect(() => setText(label), [label]);
  const keep = () => { if (text.trim() !== label) onChange({ label: text }); setText(text.trim() || labelOf(color, changeMeaning(meanings, color, { label: "" }))); };
  return (
    <li>
      <b className="colour-word" style={{ "--hl": `var(--hl-${color})` } as CSSProperties}><span>{name}</span></b>
      <input value={text} maxLength={LABEL_MAX} aria-label={`What ${name.toLowerCase()} is called`} onChange={(e) => setText(e.target.value)} onBlur={keep}
        onKeyDown={(e) => { if (e.key === "Enter") keep(); if (e.key === "Escape") { e.stopPropagation(); setText(label); } }} />
      <select value={meaningOf(color, meanings) ?? "none"} aria-label={`What happens to a ${name.toLowerCase()} highlight`} onChange={(e) => onChange({ does: e.target.value as HighlightMeaning["does"] })}>
        {MEANINGS.map((m) => <option key={m.id} value={m.id}>{m.next}</option>)}
        <option value="none">Only a colour</option>
      </select>
      {!isUsual(color, meanings) && <button type="button" onClick={() => onChange()} aria-label={`Back to the usual for ${name.toLowerCase()}`}>Back to the usual</button>}
    </li>
  );
}
