// What can be chosen: which language (or how much simpler), how it is shown, and what that costs. Without AI it says
// what is needed, and what the browser can do by itself.
import { useEffect, useId, useState } from "react";
import { codeOf, LANGUAGES, loadChoice, saveChoice, targetKey, type Choice, type Show, type Target } from "../../lib/translate";
import { listKept } from "../../lib/study";
import { useAiHelp } from "../aiHelp";
import { useReader } from "../reader";
import { Seg, Sheet } from "../sheet";
import { Icon } from "../shared";
import { canSpeak, hasVoice } from "./aloud";
import type { Beside } from "./useBeside";

const OTHER = "Other…";
const SHOWS: readonly (readonly [Show, string])[] = [["both", "Both"], ["only", "Only new"], ["tap", "On a tap"]];

const SAYS: Record<Show, string> = {
  both: "The new words go under each paragraph.",
  only: "The original is folded away; a press brings any paragraph back.",
  tap: "Tap a paragraph to see its new words. This uses the fewest answers.",
};

/** `done` is false while a name is still being typed: nothing is saved as the usual language yet. */
export function LanguagePick({ value, onChange }: { value: string; onChange(v: string, done: boolean): void }) {
  const id = useId(), listed = LANGUAGES.some((l) => l.name === value), [other, setOther] = useState(!listed && !!value);
  return (
    <div className="lg-pick">
      <label htmlFor={id}>Language</label>
      <select id={id} className="rx-field" value={other ? OTHER : value} onChange={(e) => { const v = e.target.value; setOther(v === OTHER); onChange(v === OTHER ? "" : v, v !== OTHER); }}>
        {[...LANGUAGES.map((l) => l.name), OTHER].map((n) => <option key={n}>{n}</option>)}
      </select>
      {other && <input className="rx-field" aria-label="Which language?" placeholder="Which language?" maxLength={40} value={value} onChange={(e) => onChange(e.target.value, false)} onBlur={(e) => onChange(e.target.value, true)} />}
    </div>
  );
}

export interface Now { target: Target; show: Show }
export function LanguageSheet({ mode, on, beside, reading, onStart, onShow, onStop, onRead }: {
  mode: Target["mode"]; on: Now | null; beside: Beside; reading: boolean; onStart(t: Target, show: Show): void; onShow(show: Show): void; onStop(): void; onRead(): void;
}) {
  const r = useReader(), { doc, settings } = r, help = useAiHelp();
  const active = on?.target.mode === mode ? on : null;
  const [choice, setChoice] = useState<Choice | null>(null), [kept, setKept] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all([loadChoice(doc.id).catch(() => ({} as Choice)), listKept(doc.id, "translate").catch(() => [])]).then(([c, rows]) => {
      if (!live) return;
      // What is on is what the list shows. An empty language is none chosen.
      setChoice({ ...c, lang: on?.target.mode === "translate" ? on.target.lang : c.lang?.trim() ? c.lang : undefined });
      setKept(rows.map((x) => x.key));
    });
    return () => { live = false; };
  }, [doc.id]);
  const title = mode === "translate" ? "Show a translation" : "Simpler words";
  if (!choice) return <Sheet id="translate" title={title} at="side">{null}</Sheet>;

  const lang = choice.lang ?? (settings.translateTo || "Hindi");
  const level = active?.target.mode === "simpler" ? active.target.level : choice.level ?? 1;
  const show = active?.show ?? choice.show ?? "both";
  const target: Target = mode === "translate" ? { mode, lang: lang.trim() } : { mode, level };
  const pick = (patch: Choice) => {
    const next = { ...choice, ...patch };
    setChoice(next);
    void saveChoice(doc.id, next.lang?.trim() ? next : { ...next, lang: undefined }).catch(() => {});
    if (patch.lang?.trim() && patch.lang !== settings.translateTo) r.onSettings({ translateTo: patch.lang });
    // What is on changes at once.
    if (active) {
      if (patch.show) onShow(patch.show);
      else if (mode === "simpler" && patch.level) onStart({ mode, level: patch.level }, show);
      else if (mode === "translate" && codeOf(patch.lang ?? "")) onStart({ mode, lang: patch.lang! }, show);
    }
  };
  const can = help.ready && help.share !== "passage";
  const stored = kept.some((k) => k.startsWith(`${targetKey(target)}:`));
  const code = active?.target.mode === "translate" ? codeOf(active.target.lang) : "";
  const changed = !!active && targetKey(active.target) !== targetKey(target);

  return (
    <Sheet
      id="translate" title={title} at="side"
      lead={mode === "translate" ? "Each paragraph in another language too." : "Each paragraph said more plainly, written by AI."}
      footer={active && !changed
        ? <button type="button" className="rx-btn" onClick={onStop}>Switch it off</button>
        : <button type="button" className="rx-btn is-main" data-first disabled={(!can && !stored) || (mode === "translate" && !lang.trim())} onClick={() => { pick(mode === "translate" ? { lang: target.mode === "translate" ? target.lang : lang } : { level }); onStart(target, show); r.setSheet(null); }}>Show it</button>}
    >
      <div className="lg-seg">
      {mode === "translate"
        ? <LanguagePick value={lang} onChange={(v, done) => (done ? pick({ lang: v }) : setChoice({ ...choice, lang: v }))} />
        : <Seg name="How much simpler" value={level} options={[[1, "Simpler"], [2, "Much simpler"]]} onPick={(v) => pick({ level: v })} />}
      <h3 className="lg-h">Show</h3>
      <Seg name="Show" value={show} options={SHOWS} onPick={(v) => pick({ show: v })} />
      </div>
      <p className="rx-note">{SAYS[show]}</p>
      {can
        ? <p className="rx-note">About 1 AI answer per screen{beside.left === null ? "" : `; ${beside.left} left today`}. What is made once is kept, and free the next time.</p>
        : (
          <>
            <p className="rx-note">{help.ready ? "Your settings send only words you select: select a passage and press “Translate” there." : `${help.why} Showing paragraphs this way needs AI.`}{stored ? " What was made before is still here." : ""}</p>
            {mode === "translate" && <p className="rx-note">Your browser can translate the whole page for free, from its own menu. It changes the page while it is on, so nothing can be highlighted then.</p>}
          </>
        )}
      {beside.by && active && <p className="rx-note">Written by AI ({beside.by}). It can be wrong, so check what matters against the original.</p>}
      {active && code && canSpeak() && (hasVoice(code)
        ? <button type="button" className="rx-btn" onClick={onRead}><Icon name={reading ? "pause" : "volume"} />{reading ? "Stop reading" : `Read it in ${lang}`}</button>
        : <p className="rx-note">This device has no voice for {lang}.</p>)}
    </Sheet>
  );
}
