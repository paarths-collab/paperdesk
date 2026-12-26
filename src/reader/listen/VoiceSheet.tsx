// Which voice, how fast, when to stop and what is marked. All of it is remembered but the stop, which is for now.
import { lazy, Suspense, useId } from "react";
import { RATES } from "../../lib/reading";
import type { VoiceSettings } from "../../lib/types";
import { SlowHard } from "../language/SlowHard";
import { sectionHere } from "../passage";
import { useReader } from "../reader";
import { Row, Seg, Sheet, Slide, Toggle } from "../sheet";
import { Icon } from "../shared";
import { PaidToggle } from "../podcast/PaidToggle";
import { canStayOn, onApplePhone } from "./device";
import { langName } from "./language";
import { rateSaid, whySilent } from "./say";
import { nameOf } from "./voices";

const VoiceRows = lazy(() => import("../audiobook/VoiceRows").then((m) => ({ default: m.VoiceRows })));

/** When it stops by itself: after so many minutes, after this section, or not (""). */
export type StopAfter = "" | "5" | "15" | "30" | "section";
type Mark = NonNullable<VoiceSettings["mark"]>;
const MARKS: readonly (readonly [Mark, string])[] = [["word", "The word"], ["sentence", "The sentence"], ["none", "Nothing"]];
/** Without a voice the marking is all there is, so something is always marked then. */
export const markFor = (mark: Mark = "word", silent: boolean): Mark => (silent && mark === "none" ? "word" : mark);
/** The step on the slider that is nearest to a speed. */
const stepOf = (rate: number) => RATES.reduce((best, r, i) => (Math.abs(r - rate) < Math.abs(RATES[best] - rate) ? i : best), 0);

export function VoiceSheet({ stopAfter, onStopAfter }: { stopAfter: StopAfter; onStopAfter(v: StopAfter): void }) {
  return <Sheet id="voices" title="Voice and speed" at="side" className="ln-sheet"><Choices stopAfter={stopAfter} onStopAfter={onStopAfter} /></Sheet>;
}

type Voices = { name: string; lang: string; local: boolean }[];
/** A voice can be there twice, small and large. The first is the one that is used. */
const once = (list: Voices) => list.filter((v, i) => list.findIndex((x) => x.name === v.name) === i);

function Choices({ stopAfter, onStopAfter }: { stopAfter: StopAfter; onStopAfter(v: StopAfter): void }) {
  const r = useReader(), { api, narr, settings } = r, voice = settings.voice, id = useId();
  if (!api) return null;
  const n = api.narrator, state = narr ?? n.state(), lang = n.lang(), why = whySilent(state, lang);
  const own = once(n.voices()), here = own.filter((v) => v.local), online = own.filter((v) => !v.local), others = once(n.voices(true));
  const picked = [...own, ...others].find((v) => v.name === voice.name);
  const save = (patch: Partial<VoiceSettings>) => r.onSettings({ voice: { ...voice, ...patch } });
  const pick = (name: string) => { n.setVoice(name, true); save({ name }); };
  const section = api.sections().length > 1 ? sectionHere(r)?.title : "";
  const option = (v: Voices[number]) => <option key={v.name} value={v.name}>{nameOf(v)}</option>;
  return (
    <>
      {why && <p className="ln-why"><Icon name="volume" /><span><b>{why.text}</b> {why.detail}</span></p>}
      <Slide name="Speed" value={stepOf(voice.rate)} min={0} max={RATES.length - 1} show={() => rateSaid(voice.rate)} onChange={(i) => { n.setRate(RATES[i]); save({ rate: RATES[i] }); }} />
      <SlowHard />
      <Suspense fallback={null}><VoiceRows doc={r.doc} /></Suspense>
      {own.length + others.length > 0 && (
        <div className="ln-voice">
          <label htmlFor={id}>Voice</label>
          <div>
            <select id={id} className="rx-field" value={picked ? voice.name : ""} onChange={(e) => pick(e.target.value)}>
              <option value="">{state.silent ? "None" : "Best for this text"}</option>
              {here.length > 0 && <optgroup label={langName(lang)}>{here.map(option)}</optgroup>}
              {online.length > 0 && <optgroup label="Over the internet">{online.map(option)}</optgroup>}
              {others.length > 0 && <optgroup label="Other languages">{others.map(option)}</optgroup>}
            </select>
            {!state.playing && !state.silent && <button type="button" className="rx-btn" onClick={() => n.sample()}><Icon name="play" />Try</button>}
          </div>
          {picked && !picked.local && <p className="rx-note">This voice sends the text to the company that makes it.</p>}
        </div>
      )}
      {!!document.querySelector(".article-body a[data-note]") && <Toggle name="Read notes aloud" on={!!voice.notes} onChange={(notes) => save({ notes })} />}
      <PaidToggle />
      <Row name="Stop after">
        <select className="rx-field ln-short" aria-label="Stop after" value={stopAfter} onChange={(e) => onStopAfter(e.target.value as StopAfter)}>
          <option value="">Off</option>
          {["5", "15", "30"].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          {(section || stopAfter === "section") && <option value="section">This section</option>}
        </select>
      </Row>
      <div className="ln-marks">
        <span id={`${id}m`}>Mark while it reads</span>
        <Seg name="Mark while it reads" value={markFor(voice.mark, !!state.silent)} options={MARKS.filter(([m]) => m !== "none" || !state.silent)} onPick={(mark) => save({ mark })} />
      </div>
      {r.can("podcast") && <button type="button" className="rx-btn" onClick={() => { r.setSheet(null); r.run("podcast"); }}><Icon name="podcast" />Two people talk about it</button>}
      {canStayOn() && <p className="rx-note">{onApplePhone() && !state.silent ? "The voice stops when the screen locks, so the screen stays on while it reads." : "The screen stays on while it reads."}</p>}
    </>
  );
}
