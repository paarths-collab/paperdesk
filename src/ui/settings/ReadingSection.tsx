// Settings → Reading: how every item opens. The same choices as in the reader's "Ways to read" and text settings
// (the words and controls come from src/reader/ways), with a small example that shows comfort at once.
import { useRef, useState, type CSSProperties } from "react";
import { deviceWidth } from "../../reader/layouts";
import { EASY_FONTS, SIZE_MAX, SIZE_MIN, VIEW_FONTS, VIEW_TONES, clampSize, fontFor, pickLook, resolveMode, themeFor } from "../../reader/appearance";
import { FONT_STACKS } from "../../reader/typefaces";
import { AIDS, GUIDE, GUIDES, PHRASE, SPEED, aMinute, holds, sameName, usualComfort } from "../../reader/ways/aids";
import { FontChoice, Spacing, type Draw } from "../../reader/ways/Comfort";
import { rowOf, useGoTo } from "../../reader/ways/goTo";
import { useUnhurried } from "../../reader/ways/unhurried";
import { WPM_MAX, WPM_MIN } from "../../lib/reading";
import type { Preset, ReadingModes, Settings } from "../../lib/types";
import { saveSettings } from "../common";
import { listPresets, removePreset, savePreset, useLive } from "../deps";
import { messageFor } from "../errors";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { Choice, Row, Section, Switch } from "./parts";
import "./reading.css";

export function ReadingSection({ settings }: { settings: Settings }) {
  return (
    <Section id="reading" title="Reading" lead="How every item opens. While you read, “Ways to read” changes it with one tap.">
      <Row name="Reading setup" about="A few questions about what makes reading hard, and the ways to read that help with it.">
        <a className="btn" href={hrefFor.setup()}>Set up again</a>
      </Row>
      <Aids modes={settings.modes} />
      <ComfortSettings settings={settings} />
      <h3>Highlighting</h3>
      <Row name="Highlight as soon as you select" about="Let go after selecting a few words and they are highlighted, in the colour you used last. You can change or undo it at once.">
        <Switch name="Highlight as soon as you select" on={!!settings.atOnce} onChange={(atOnce) => void saveSettings({ atOnce })} />
      </Row>
      <Own />
    </Section>
  );
}

function Range({ name, value, show, min, max, step, onChange }: { name: string; value: number; show(v: number): string; min: number; max: number; step: number; onChange(v: number): void }) {
  const [now, move] = useUnhurried(value, onChange);
  return <Row name={name} about={show(now)}><input className="wy-range" type="range" min={min} max={max} step={step} value={now} aria-label={name} aria-valuetext={show(now)} onChange={(e) => move(+e.target.value)} /></Row>;
}

function Aids({ modes }: { modes: ReadingModes }) {
  const set = (patch: Partial<ReadingModes>) => void saveSettings({ modes: { ...modes, ...patch } });
  return (
    <>
      <h3>On the page</h3>
      <Row name={GUIDE.name} about={GUIDE.about}><Choice name={GUIDE.name} value={modes.guide} options={GUIDES} onPick={(guide) => set({ guide })} /></Row>
      {modes.guide === "phrase" && <Range name={PHRASE} value={modes.phrase} show={String} min={3} max={5} step={1} onChange={(phrase) => set({ phrase })} />}
      {modes.guide !== "off" && <Range name={SPEED} value={modes.wpm} show={aMinute} min={WPM_MIN} max={WPM_MAX} step={10} onChange={(wpm) => set({ wpm })} />}
      {AIDS.map((a) => <Row key={a.id} name={a.name} about={a.about}><Switch name={a.name} on={modes[a.id]} onChange={(on) => set({ [a.id]: on })} /></Row>)}
    </>
  );
}

const LEADING: readonly (readonly [Settings["leading"], string])[] = [["tight", "Tight"], ["normal", "Normal"], ["loose", "Loose"]];
const DRAW: Draw = {
  slide: (name, words, input) => <Row key={name} name={name} about={words}>{input}</Row>,
  pick: (name, value, options, onPick) => <Row key={name} name={name}><Choice name={name} value={value} options={options} onPick={onPick} /></Row>,
};

function ComfortSettings({ settings }: { settings: Settings }) {
  // Each look has its own list of typefaces. The one chosen here goes for both, where both have it.
  const look = pickLook(settings.look, deviceWidth()), font = fontFor(settings, look);
  const pickFont = (id: string) => {
    const has = (view: "pocket" | "studio") => VIEW_FONTS[view].some((f) => f[0] === id);
    void saveSettings({ font: { pocket: has("pocket") ? id : settings.font.pocket, studio: has("studio") ? id : settings.font.studio } });
  };
  return (
    <div className="wy-comfort">
      <h3>Comfort</h3>
      <div className="wy-stays"><Example settings={settings} look={look} font={font} /></div>
      <Row name="Typeface" col><FontChoice fonts={VIEW_FONTS[look]} value={font} onPick={pickFont} /></Row>
      <Range name="Text size" value={clampSize(settings.size)} show={String} min={SIZE_MIN} max={SIZE_MAX} step={1} onChange={(size) => void saveSettings({ size })} />
      <Row name="Line spacing"><Choice name="Line spacing" value={settings.leading} options={LEADING} onPick={(leading) => void saveSettings({ leading })} /></Row>
      <details className="adv">
        <summary>Spacing and contrast{!usualComfort(settings.comfort) && <small className="wy-changed">changed</small>}</summary>
        <Spacing comfort={settings.comfort} onChange={(comfort) => void saveSettings({ comfort })} draw={DRAW} />
      </details>
    </div>
  );
}

/** A few lines as they look while reading: the page colour, typeface, size and spacing of the look in use. */
function Example({ settings, look, font }: { settings: Settings; look: "pocket" | "studio"; font: string }) {
  const mode = resolveMode(settings.mode), tone = themeFor(settings, look, mode), { letter, word, para, contrast } = settings.comfort;
  const [, bg, ink] = VIEW_TONES[look][mode].find((t) => t[0] === tone)!;
  const style = {
    "--paper": bg, "--text": ink, fontFamily: FONT_STACKS[font], fontSize: clampSize(settings.size),
    letterSpacing: letter ? `${letter}em` : undefined, wordSpacing: word ? `${word}em` : undefined,
  } as CSSProperties;
  return (
    <div className="wy-example" role="group" aria-label="Example" data-tone={tone} data-contrast={contrast} data-para={para} data-leading={settings.leading} style={style}>
      <p>This is how your text will look.</p>
      <p>Change something below and watch these lines. Keep what feels calm.</p>
    </div>
  );
}

/** The person's own presets: rename or delete. They are made while reading, from how the page is set there. */
function Own() {
  const list = useLive<Preset[]>(() => listPresets(), [], []);
  const [naming, setNaming] = useState<{ id: string; name: string; problem?: string } | null>(null), [gone, setGone] = useState<Preset | null>(null);
  const box = useRef<HTMLDivElement>(null), goTo = useGoTo(box);
  const attempt = async (work: () => Promise<unknown>) => {
    try { await work(); return true; } catch (err) { toast(`Couldn’t save that. ${messageFor(err)}`, true); return false; }
  };
  const start = (p: Preset) => { setNaming({ id: p.id, name: p.name }); setGone(null); goTo(`${rowOf(p.id)} input`); };
  const stop = (id: string) => { setNaming(null); goTo(`${rowOf(id)} button`); };
  const rename = async () => {
    const { id, name } = naming!, other = sameName(list, name, id);
    if (!name.trim() || other) return setNaming({ id, name, problem: other ? `You already have “${other.name}”.` : "Give it a name." });
    if (await attempt(() => savePreset({ id, name: name.trim() }))) stop(id);
  };
  const remove = async (p: Preset) => { if (await attempt(() => removePreset(p.id))) { setGone(p); goTo(".wy-undo"); } };
  const restore = async (p: Preset) => { if (await attempt(() => savePreset(p))) { setGone(null); goTo(`${rowOf(p.id)} button`); } };
  // A deleted one keeps its place in the list, with Undo in it.
  const rows = gone && !list.some((p) => p.id === gone.id) ? [...list, gone].sort((a, b) => a.created - b.created) : list;
  return (
    <div ref={box}>
      <h3>Your own ways to read</h3>
      {!rows.length && <p className="muted">None yet. While you read, open “Ways to read”, set the page as you like it, and choose “Save as my own”.</p>}
      {rows.map((p) => (
        <div key={p.id} data-id={p.id} className="set-row wy-set">
          {p === gone ? (
            <><div role="status"><p className="muted">“{p.name}” is deleted.</p></div><button type="button" className="btn wy-undo" onClick={() => void restore(p)}>Undo</button></>
          ) : naming?.id === p.id ? (
            <form className="field" onSubmit={(e) => { e.preventDefault(); void rename(); }} onKeyDown={(e) => { if (e.key === "Escape") stop(p.id); }}>
              <input aria-label={`New name for “${p.name}”`} aria-invalid={!!naming.problem || undefined} maxLength={40} autoComplete="off" value={naming.name} onChange={(e) => setNaming({ id: p.id, name: e.target.value })} />
              <button className="btn primary">Save</button>
              <button type="button" className="btn" onClick={() => stop(p.id)}>Cancel</button>
              {naming.problem && <p className="status err" role="alert">{naming.problem}</p>}
            </form>
          ) : (
            <>
              <div><b>{p.name}</b><p className="muted">{holds(p)}</p></div>
              <div className="wy-does">
                <button type="button" className="btn" aria-label={`Rename “${p.name}”`} onClick={() => start(p)}>Rename</button>
                <button type="button" className="btn" aria-label={`Delete “${p.name}”`} onClick={() => void remove(p)}>Delete</button>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
