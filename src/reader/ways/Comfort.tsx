// Reading comfort, shared by the settings cards of both looks and the Settings screen: the typeface, the room between
// letters, words and paragraphs, and the contrast. What there is to choose is said once, here; each place draws the
// rows in its own style (`draw`).
import { useId, useRef, type ReactNode } from "react";
import { DEFAULT_COMFORT } from "../../lib/reading";
import type { Comfort } from "../../lib/types";
import { EASY_FONTS } from "../appearance";
import { FONT_STACKS } from "../typefaces";
import { FOR_NOW } from "./aids";
import { useUnhurried } from "./unhurried";
import "./comfort.css";

type Font = readonly [id: string, label: string];

/** Every typeface on offer, each name in its own letters. The ones made to be easy to read stand together at the end. */
export function FontChoice({ fonts, value, onPick }: { fonts: readonly Font[]; value: string; onPick(id: string): void }) {
  const easier = useId(), isEasy = ([id]: Font) => EASY_FONTS.some((f) => f[0] === id);
  const names = (list: readonly Font[]) => list.map(([id, label]) => (
    <button key={id} type="button" aria-pressed={value === id} style={{ fontFamily: FONT_STACKS[id] }} onClick={() => onPick(id)}><span>{label}</span></button>
  ));
  return (
    <div className="wy-fonts">
      <div className="wy-names" role="group" aria-label="Typeface">{names(fonts.filter((f) => !isEasy(f)))}</div>
      <p id={easier}>Easier for some readers</p>
      <div className="wy-names is-easy" role="group" aria-labelledby={easier}>{names(fonts.filter(isEasy))}</div>
    </div>
  );
}

/** How a place draws a row: the ready slider beside or under its name, and a few choices with one of them picked. */
export interface Draw {
  slide(name: string, words: string, input: ReactNode): ReactNode;
  pick<T extends string>(name: string, value: T, options: readonly (readonly [T, string])[], onPick: (v: T) => void): ReactNode;
}

const PARAS: readonly (readonly [Comfort["para"], string])[] = [["tight", "Tight"], ["normal", "Normal"], ["loose", "Loose"]];
const CONTRASTS: readonly (readonly [Comfort["contrast"], string])[] = [["soft", "Soft"], ["normal", "Normal"], ["strong", "Strong"]];
/** How much more room than usual, in words: a number of ems means nothing to a reader. */
const room = (v: number, max: number) => (v <= 0 ? "Usual" : v <= max / 3 ? "A little more" : v <= (max * 2) / 3 ? "More" : "A lot more");

function Room({ name, value, max, step, onChange, draw }: { name: string; value: number; max: number; step: number; onChange(v: number): void; draw: Draw["slide"] }) {
  const [now, move] = useUnhurried(value, onChange), words = room(now, max);
  return draw(name, words, <input className="wy-range" type="range" min={0} max={max} step={step} value={now} aria-label={name} aria-valuetext={words} onChange={(e) => move(+e.target.value)} />);
}

/** Letter, word and paragraph spacing, and contrast. `forNow`: the preset in use brought its own, so changes go with it. */
export function Spacing({ comfort, forNow, onChange, draw }: { comfort: Comfort; forNow?: boolean; onChange(c: Comfort): void; draw: Draw }) {
  const box = useRef<HTMLDivElement>(null), set = (patch: Partial<Comfort>) => onChange({ ...comfort, ...patch });
  const { letter, word, para } = DEFAULT_COMFORT, spaced = comfort.letter !== letter || comfort.word !== word || comfort.para !== para;
  return (
    <div className="wy-spacing" ref={box}>
      {forNow && <p className="hint">{FOR_NOW}</p>}
      <Room name="Letter spacing" value={comfort.letter} max={0.12} step={0.01} onChange={(v) => set({ letter: v })} draw={draw.slide} />
      <Room name="Word spacing" value={comfort.word} max={0.4} step={0.02} onChange={(v) => set({ word: v })} draw={draw.slide} />
      {draw.pick("Paragraph spacing", comfort.para, PARAS, (v) => set({ para: v }))}
      {draw.pick("Contrast", comfort.contrast, CONTRASTS, (v) => set({ contrast: v }))}
      {/* It goes away once it is pressed, so the focus moves to the first slider. */}
      {spaced && <button type="button" className="wy-usual" onClick={() => { set({ letter, word, para }); box.current?.querySelector("input")?.focus(); }}>Back to usual spacing</button>}
    </div>
  );
}
