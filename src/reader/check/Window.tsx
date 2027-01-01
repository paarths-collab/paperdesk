// The window of a check, its keys, and the trip to a passage and back: the window makes way for the text, and a small
// bar at the bottom leads back to the question that was being asked.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { findQuote } from "../../lib/quotes";
import type { Place } from "../../lib/search";
import { sentenceOf } from "../../ui/practice/grade";
import { useBackButton } from "../backButton";
import { InDock } from "../dock";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Full } from "../sheet";
import type { Ask } from "./asks";
import { About, Done, Point, Question, Say, Words, Writing } from "./Steps";
import { Result } from "./teach/Teach";
import { useCheck, type Memory, type Opening } from "./useCheck";
import type { Voice } from "./voice";
import "./check.css";

/** What lies over the page and has Esc first: a sheet or a menu, and what opens at selected words. (So does a panel over the text.) */
const OVER = "[role=dialog]:not([inert]), [role=menu], .kit-pop, .kit-toolbar.is-open", FIELD = "input, textarea, select, [contenteditable=true]";

/** Looking at passages: which ones, and where the page was before. */
interface Look { places: Place[]; i: number; y: number; offset: number; then: "ask" | "read"; from: string }

interface Props {
  opening: Opening;
  memory: { current: Memory };
  voice: Voice;
  onEnd(): void;
}
export function CheckWindow({ opening, memory, voice, onEnd }: Props) {
  const r = useReader(), c = useCheck(opening, memory), { setSheet, toast } = r, api = r.api!;
  const [look, setLook] = useState<Look | null>(null), here = r.window === "check", opened = useRef(false);
  // Closed in whatever way, and not to look at a passage: this check is over.
  useEffect(() => { if (here) opened.current = true; else if (opened.current && !look) onEnd(); }, [here, look, onEnd]);

  const placeOf = ({ card, at }: Ask): Place | null => {
    if (at) return at;
    const h = card.highlightId ? api.get(card.highlightId) : undefined, words = sentenceOf(card);
    if (h && h._pos === undefined) api.rangeOf(h);
    return h?._pos ?? (words ? findQuote(api.text(), words) : null);
  };
  /** Straight there, so that the way back is this bar's and not one more in the list of places. */
  const show = (p: Place) => {
    const y = api.yOf(p[0]);
    if (y != null) window.scrollTo(0, Math.max(0, y - window.innerHeight * 0.32));
    api.revealRange(...p);
  };
  const lookAt = (list: Ask[], then: Look["then"]) => {
    const places = list.map(placeOf).filter((p): p is Place => !!p);
    if (!places.length) { toast("That passage isn’t in this text any more."); return; }
    setLook({ places, i: 0, y: window.scrollY, offset: api.position().offset, then, from: c.step });
    setSheet(null);
    show(places[0]);
  };
  /** Back to where the page was. In a long book it may have moved a little: then to the same words. */
  const comeBack = ({ y, offset }: Look) => {
    window.scrollTo(0, y);
    if (Math.abs(api.position().offset - offset) > 200) api.goTo(offset, { remember: false });
  };
  const back = () => {
    if (!look) return;
    comeBack(look);
    if (look.then === "ask") setSheet("check"); else voice.goOn();
    setLook(null);
  };
  useEffect(() => { memory.current.back = look?.then === "ask" ? back : null; });
  useEffect(() => () => { memory.current.back = null; }, [memory]);
  // Esc and Android's Back go back as well, unless they are meant for something else.
  useBackButton(!!look && !here);
  useEffect(() => {
    if (!look || here) return;
    const on = (e: globalThis.KeyboardEvent) => {
      const { panel } = r, covered = !!document.querySelector(OVER) || (panel.open && (panel.placement === "over" || panel.placement === "sheet"));
      if (e.key !== "Escape" || covered || (e.target instanceof Element && e.target.closest(FIELD))) return;
      e.preventDefault(); e.stopPropagation();
      back();
    };
    document.addEventListener("keydown", on, true);
    return () => document.removeEventListener("keydown", on, true);
  });
  const next = () => { if (look) { show(look.places[look.i + 1]); setLook({ ...look, i: look.i + 1 }); } };

  /** Space presses the main button, 1 to 4 an answer. In a field, and on a button someone went to, the keys are theirs. */
  const onKey = (e: KeyboardEvent) => {
    const el = e.target as Element, key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey || el.closest("input, textarea, select")) return false;
    const press = (b: HTMLButtonElement | null | undefined) => { if (!b || b.disabled) return false; if (!e.repeat) b.click(); return true; };
    const find = (q: string) => e.currentTarget.querySelector<HTMLButtonElement>(q);
    if (key === " " || key === "enter") return !el.closest("button, a") && press(find("[data-main]"));
    if (/^[1-9u]$/.test(key)) return press(find(`[aria-keyshortcuts~="${key}"]`) ?? e.currentTarget.querySelectorAll<HTMLButtonElement>(".pc-options button:not(:disabled)")[Number(key) - 1]);
    return false;
  };

  // When a button goes away with the focus on it, the words have it, or the keys would go to the page behind.
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => { if (r.sheet === "check" && document.activeElement === document.body) page.current?.querySelector<HTMLElement>("[data-ask]")?.focus({ preventScroll: true }); });

  const { step, round, over } = c, inRound = step === "round" && !!round, asking = inRound && !over;
  const read = () => { setSheet(null); voice.goOn(); };
  const goOn = <button type="button" className="rx-btn" onClick={read}>Go on reading</button>;
  return (
    <>
      <Full id="check" title={c.teaching ? "Explain it back" : "Quick check"} className="ck" onKey={onKey} onClose={voice.goOn} tools={inRound && <>
        {!over && <span className="ck-at">{round.answers.length + 1} of {round.asks.length}</span>}
        {round.answers.length > 0 && <button type="button" className="rx-x" aria-label="Undo the last answer" title="Undo (U)" aria-keyshortcuts="u" onClick={() => void c.undo()}><Icon name="undo" /></button>}
      </>}>
        <div className="ck-page" ref={page}>
          <About c={c} />
          {c.note && !over && <p className="ck-note" role="status">{c.note}</p>}
          {step === "words" && <Words c={c} />}
          {step === "writing" && <Writing c={c} />}
          {step === "compared" && <Result c={c} onRead={read} onLook={(q) => lookAt([q], "ask")} />}
          {asking && (round.kind === "points" ? <Point c={c} onLook={(q) => lookAt([q], "ask")} /> : <Question c={c} onLook={(q) => lookAt([q], "ask")} />)}
          {step === "round" && over && <Done c={c} onRead={read} onLook={(list) => lookAt(list, "read")} />}
          {step === "fresh" && <Say title="You’ve only just opened this." foot={<button type="button" className="rx-btn is-main" data-main onClick={read}>Start reading</button>}><p className="ck-lead">Read a little first. Then come back and see what stayed with you.</p></Say>}
          {step === "little" && <Say title="There’s too little here to ask about." foot={<button type="button" className="rx-btn is-main" data-main onClick={read}>Go on reading</button>}><p className="ck-lead">Read on a little, then try again.</p></Say>}
          {step === "none-due" && <Say title="No flashcards are due now." foot={<>{!!c.part && <button type="button" className="rx-btn is-main" data-main onClick={() => c.choose(c.part!.kind)}>Check what you just read</button>}{goOn}</>} />}
        </div>
      </Full>
      {look && !here && (
        <InDock place="back">
          <div className="rx-bar ck-bar">
            {look.then === "ask" ? <button type="button" autoFocus onClick={back}><Icon name="back" />Back to {look.from === "compared" ? "what you got" : "the question"}</button> : <>
              {look.places.length > 1 && <span className="rx-say">{look.i + 1} of {look.places.length}</span>}
              {look.i + 1 < look.places.length ? <button type="button" autoFocus onClick={next}>Next one<Icon name="forward" /></button> : <button type="button" autoFocus onClick={back}><Icon name="back" />Go on reading</button>}
            </>}
            <button type="button" aria-label="Stay here" title="Stay here" onClick={() => setLook(null)}><Icon name="x" /></button>
          </div>
        </InDock>
      )}
    </>
  );
}
