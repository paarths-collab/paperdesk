// One sentence at a time, for someone who is distracted: the whole page goes away and one sentence stays, large, in
// their own typeface and colours, with the one before it faint above so the thread isn't lost. Everything in the
// item has its turn, in order. It goes on by a tap, a swipe or a key, by itself, or with the voice that reads it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { slowFactor } from "../language/hard";
import { useCommand, useReader } from "../reader";
import { Icon } from "../shared";
import { useGivesBack } from "../waiting";
import { useBehind, type Left, type Reached } from "./behind";
import { End } from "./End";
import { Frame } from "./Frame";
import { useAwake, useHidden, useOther, useTouch } from "./hooks";
import { isForElement, runKey } from "./keys";
import { itemIsRightToLeft } from "./letters";
import { MarkButton, useMarks } from "./marks";
import { nextSpeed, stepMs } from "./pace";
import { Piece } from "./Piece";
import { stepsOf, type Step } from "./steps";
import { Tempo } from "./Tempo";
import { useVoice } from "./voice";
import { ownSpeed, sectionStart, whereIs } from "./where";

const ON: Record<string, 1 | -1> = { " ": 1, Enter: 1, ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 };

export function Sentence({ start, known, onLeft }: { start: number; /** Someone who has found out how it goes on needs no hint. */ known: RefObject<boolean>; onLeft(at: Left): void }) {
  const r = useReader(), api = r.api!, { modes, size } = r.settings, onTop = r.sheet === "sentence";
  const steps = useMemo(() => stepsOf(api), [api]), rtl = useMemo(() => itemIsRightToLeft(api.text()), [api]);
  const [step, setStep] = useState(() => steps.at(start)), [ended, setEnded] = useState(false), [moving, setMoving] = useState(false), [turns, setTurns] = useState(0);
  const explain = useOther("explain", "Explaining isn’t available here.");
  const stage = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null);
  const reached = useRef<Reached | null>(null);
  reached.current = step && { sentence: [step.start, step.end], end: ended };
  const follow = useBehind(reached, onLeft);

  const finish = () => { setMoving(false); setEnded(true); };
  const show = (s: Step) => { setEnded(false); setStep(s); };
  const voice = useVoice(steps, step, onTop, show, finish), marks = useMarks(step), busy = moving || voice.on;
  const pause = () => { setMoving(false); if (voice.on) voice.stop(); };
  const goTo = (s: Step | null) => { if (!s) return; if (voice.on) voice.say(s); else show(s); };

  function go(by: 1 | -1) {
    known.current = true;
    if (ended) { if (by < 0) setEnded(false); return; }
    if (!voice.on && turnPage(room.current, by)) return;
    const next = step && (by > 0 ? steps.after(step) : steps.before(step));
    if (next) goTo(next); else if (by > 0) { pause(); finish(); }
  }
  const section = (by: 1 | -1) => { const to = step && sectionStart(api, steps, step, by); if (to) goTo(to); };
  /** Reads aloud from the sentence in view, or stops. Asked for from a certain place, it always starts there. */
  const listen = (from?: number) => {
    const s = from === undefined ? step : steps.at(from);
    if (voice.on && from === undefined) voice.stop(); else if (s) { setMoving(false); setEnded(false); voice.start(s); }
  };
  const speed = (by: 1 | -1) => r.onSettings({ modes: { ...modes, wpm: nextSpeed(modes.wpm, by) } });

  useCommand("next", () => go(1));
  useCommand("previous", () => go(-1));
  useCommand("next-section", () => section(1));
  useCommand("previous-section", () => section(-1));
  useCommand("mark", (arg) => marks.mark(arg.color));
  useCommand("listen", (arg) => listen(arg.offset));
  // Faster and slower are about the voice while it reads.
  useCommand("faster", () => (moving ? speed(1) : false));
  useCommand("slower", () => (moving ? speed(-1) : false));
  // It waits while something lies over it (help, an explanation), and then gives back what was on.
  useGivesBack({
    covered: !onTop, pause, moving: () => (voice.on ? "voice" : moving ? "move" : null),
    // (A voice that someone else started again already is left to read.)
    resume: (what) => { if (ended || !step) return; if (what === "move") setMoving(true); else if (!api.narrator.state().playing) voice.say(step); },
  });
  useHidden(() => setMoving(false));
  useAwake(busy && onTop);

  useEffect(() => { if (voice.on) setMoving(false); }, [voice.on]);
  useEffect(() => {
    follow();
    // Nobody touches anything while it moves by itself, but someone is reading (attention.ts).
    if (moving) stage.current?.dispatchEvent(new Event("scroll"));
  }, [step, ended]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!moving || !step || ended) return;
    const el = room.current, pages = el && el.clientHeight ? Math.max(1, Math.ceil(el.scrollHeight / el.clientHeight - 0.1)) : 1;
    const timer = setTimeout(() => { go(1); setTurns((n) => n + 1); }, stepMs(steps, api.text(), step, modes.wpm) * (modes.slowHard ? slowFactor(api, step.start) : 1) / pages);
    return () => clearTimeout(timer);
  }, [moving, step, ended, turns, modes.wpm]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!stage.current || !room.current) return;
    const fit = () => fitText(stage.current!, room.current!, size);
    room.current.scrollTop = 0;
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [step, ended, size]);
  // A button that went away takes the keyboard's place with it: the window needs it back to hear the next key.
  useEffect(() => { if (onTop && (!document.activeElement || document.activeElement === document.body)) room.current?.focus({ preventScroll: true }); });

  const touch = useTouch((across) => { if (marks.open) marks.setOpen(false); else go((rtl ? 1 - across : across) < 1 / 3 ? -1 : 1); }, (by) => go(rtl ? (-by as 1 | -1) : by));
  function onKey(e: React.KeyboardEvent): boolean {
    if (e.key === "Escape" && marks.open) { marks.setOpen(false); return true; }
    if (isForElement(e)) return false;
    const plain = !(e.ctrlKey || e.metaKey || e.altKey), sideways = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (plain && sideways) { go((rtl ? -sideways : sideways) as 1 | -1); return true; }
    if (plain && ON[e.key]) { go(e.shiftKey ? (-ON[e.key] as 1 | -1) : ON[e.key]); return true; }
    if (plain && (e.key === "Home" || e.key === "End")) return true; // they would scroll the page behind
    return runKey(r, e, step ? { offset: step.start, end: step.end } : undefined);
  }

  const title = "One sentence at a time", [onSide, backSide] = rtl ? ["left", "right"] : ["right", "left"];
  if (!step) return (
    <Frame id="sentence" title={title} where={{ name: r.doc.title, share: 0, left: "" }} onKey={onKey}>
      <div className="fw-end" data-first tabIndex={-1}><h2>There’s nothing to read here yet.</h2><button type="button" className="rx-btn" onClick={() => r.setSheet(null)}>Back to the page</button></div>
    </Frame>
  );
  const where = whereIs(r, step.start, moving ? modes.wpm : voice.on ? 165 * (r.narr?.rate || 1) : ownSpeed(r)), before = steps.before(step);
  // The line before a heading belongs to another part, and a picture needs the room.
  const faint = !ended && !step.stop.whole && step.stop.kind !== "heading" && before && !before.stop.whole ? before : null;
  return (
    <Frame id="sentence" title={title} where={ended ? { name: r.doc.title, share: 1, left: "" } : where} onKey={onKey} className={`fw-sentence${rtl ? " is-rtl" : ""}`}>
      <div ref={stage} className={`fw-stage${ended ? " is-end" : step.stop.whole ? " is-whole" : ""}`} {...touch}>
        <div className="fw-before" aria-hidden="true">{faint && <Piece key={`${faint.stop.index}.${faint.n}`} step={faint} />}</div>
        <div ref={room} className="fw-room" tabIndex={-1} data-first aria-live={busy || marks.touched ? "off" : "polite"}>
          {ended ? <End onLeave={() => r.setSheet(null)} /> : <Piece key={`${step.stop.index}.${step.n}`} className="fw-in" step={step} now={voice.word} />}
        </div>
      </div>
      {!ended && (
        // After a press with a mouse or a finger, the keys belong to the sentence again: Space goes on.
        <div className="fw-foot" onClick={(e) => { if (e.detail) room.current?.focus({ preventScroll: true }); }}>
          {!known.current && !busy && <p className="fw-hint">{window.matchMedia?.("(pointer: coarse)").matches ? `Tap ${onSide} to go on, ${backSide} to go back.` : `Press Space to go on, ${rtl ? "→" : "←"} to go back.`}</p>}
          <div className="fw-acts">
            {moving ? <Tempo wpm={modes.wpm} onChange={speed} /> : step.stop.kind === "text" && <>
              <MarkButton marks={marks} />
              {marks.undoable && <button type="button" className="rx-btn is-quiet" onClick={() => r.run("undo")}><Icon name="undo" />Undo</button>}
              {explain.there && <button type="button" className="rx-btn is-quiet" onClick={() => explain.ask({ offset: step.start, end: step.end })}><Icon name="bulb" />Explain</button>}
            </>}
          </div>
          <div className="fw-bar">
            <button type="button" aria-disabled={!before} onClick={() => go(-1)}><Icon name="back" className="is-back" />Back</button>
            {!moving && <button key="voice" type="button" onClick={() => listen()}><Icon name={voice.on ? "pause" : "headphones"} />{voice.on ? "Pause" : "Read to me"}</button>}
            {!voice.on && <button key="move" type="button" onClick={() => setMoving(!moving)}><Icon name={moving ? "pause" : "play"} />{moving ? "Pause" : "Move by itself"}</button>}
            <button type="button" className="is-go" onClick={() => go(1)}><Icon name="back" className="is-next" />Next</button>
          </div>
        </div>
      )}
    </Frame>
  );
}

/** A long text is read a screen at a time before it goes on. False when there is nothing more of it that way. */
function turnPage(room: HTMLElement | null, by: 1 | -1): boolean {
  if (!room || (by > 0 ? room.scrollHeight - room.clientHeight - room.scrollTop : room.scrollTop) < 8) return false;
  room.scrollTop += by * room.clientHeight * 0.8;
  return true;
}

/** As large as fits: over one and a half times the person's own size, less for a long sentence or a long word, never under their own. */
const SIZES = [1.6, 1.35, 1.15, 1];
function fitText(stage: HTMLElement, room: HTMLElement, own: number): void {
  const tooLong = () => room.scrollHeight > room.clientHeight + 2, tooWide = () => room.scrollWidth > room.clientWidth + 1;
  stage.dataset.fit = "";
  delete stage.dataset.wide;
  for (const by of SIZES) {
    stage.style.setProperty("--fw-size", `${Math.max(own, Math.min(own * by, 40))}px`);
    if (!tooLong() && !tooWide()) return;
  }
  // Only now is a word cut in two, and if the sentence is still too long, the one before it makes room. After that it scrolls.
  if (tooWide()) stage.dataset.wide = "";
  if (tooLong()) stage.dataset.fit = "tight";
  if (tooLong()) stage.dataset.fit = "scroll";
}
