// Speed reading: one to three words at a time in one fixed place, at a speed the person chooses. Paused, the whole
// sentence stands below with those words marked, so it is always clear where they are.
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { slowFactor } from "../language/hard";
import { SlowHard } from "../language/SlowHard";
import { useCommand, useReader } from "../reader";
import { Icon } from "../shared";
import { Seg } from "../sheet";
import { useGivesBack } from "../waiting";
import { useBehind, type Left, type Reached } from "./behind";
import { End } from "./End";
import { Frame } from "./Frame";
import { useAwake, useHidden, useTouch } from "./hooks";
import { isForElement, runKey } from "./keys";
import { itemIsRightToLeft, lettersThatFit } from "./letters";
import { makePlayer, nextSpeed } from "./pace";
import { Piece } from "./Piece";
import { stepsOf } from "./steps";
import { Tempo } from "./Tempo";
import { sectionStart, whereIs } from "./where";
import { Word } from "./Word";

/** Above this most people miss things. It is said, and it stops nobody. */
const FAST = 400;
/** How wide the words can be (full.css). */
const roomFor = () => Math.min(680, window.innerWidth - 48);

export function SpeedReading({ start, onLeft }: { start: number; onLeft(at: Left): void }) {
  const r = useReader(), api = r.api!, { modes, size } = r.settings, { chunk } = modes, onTop = r.sheet === "speed";
  // A speed of its own: single words can go much faster than a page of sentences should.
  const wpm = modes.speedWpm ?? modes.wpm;
  const steps = useMemo(() => stepsOf(api), [api]), rtl = useMemo(() => itemIsRightToLeft(api.text()), [api]);
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const slowly = useRef(false);
  slowly.current = !!modes.slowHard;
  const [player] = useState(() => makePlayer(steps, api.text(), { at: start, wpm, size: chunk, most: lettersThatFit(roomFor(), size), onChange: draw, slow: (at) => (slowly.current ? slowFactor(api, at) : 1) }));
  const { now, playing } = player, step = now?.step, last = steps.at(api.text().length);
  const stage = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null);
  const reached = useRef<Reached | null>(null);
  reached.current = now ? { sentence: [now.step.start, now.step.end], words: now.place } : last && { sentence: [last.start, last.end], end: true };
  const follow = useBehind(reached, onLeft);

  const leave = () => r.setSheet(null);
  const toggle = () => { if (playing) player.pause(); else if (now) player.play(); };
  const speed = (by: 1 | -1) => r.onSettings({ modes: { ...modes, speedWpm: nextSpeed(wpm, by) } });
  const section = (by: 1 | -1) => { const to = step && sectionStart(api, steps, step, by); if (to) player.to(to.start); };
  useCommand("next", () => player.sentence(1));
  useCommand("previous", () => player.sentence(-1));
  useCommand("next-section", () => section(1));
  useCommand("previous-section", () => section(-1));
  useCommand("faster", () => speed(1));
  useCommand("slower", () => speed(-1));
  // A voice and moving words don't go together: it reads the page instead, from the same place.
  useCommand("listen", (arg) => { if (arg.offset === undefined && now) return r.run("listen", { offset: now.place[0] }); leave(); return false; });

  useEffect(() => { player.set({ wpm, size: chunk }); }, [player, wpm, chunk]);
  // It waits while something lies over it or the tab is put away, and it doesn't talk over a voice.
  useGivesBack({ covered: !onTop, moving: () => (player.playing ? true : null), pause: () => player.pause(), resume: () => { if (player.now) player.play(); } });
  useHidden(() => player.pause());
  useEffect(() => { if (api.narrator.state().playing) api.narrator.pause(); return () => player.pause(); }, [api, player]);
  useAwake(playing);
  useEffect(() => {
    // Seldom while they move: scrolling a long book behind them can hold a slow phone up. After a pause it follows as always.
    follow(playing ? 30_000 : undefined);
    // Nobody touches anything while the words move, but someone is reading (attention.ts).
    if (playing) stage.current?.dispatchEvent(new Event("scroll"));
  }, [now, playing, follow]);
  // A button that went away takes the keyboard's place with it: the window needs it back to hear the next key.
  useEffect(() => { if (onTop && (!document.activeElement || document.activeElement === document.body)) room.current?.focus({ preventScroll: true }); });

  const touch = useTouch(toggle, (by) => player.sentence(rtl ? (-by as 1 | -1) : by));
  function onKey(e: React.KeyboardEvent): boolean {
    if (isForElement(e)) return false;
    if (!(e.ctrlKey || e.metaKey || e.altKey)) switch (e.key) {
      case " ": case "Enter": toggle(); return true;
      case "ArrowLeft": player.sentence(rtl ? 1 : -1); return true;
      case "ArrowRight": player.sentence(rtl ? -1 : 1); return true;
      case "ArrowUp": case "+": case "=": speed(1); return true;
      case "ArrowDown": case "-": case "_": speed(-1); return true;
      case "1": case "2": case "3": r.onSettings({ modes: { ...modes, chunk: +e.key } }); return true;
      case "PageUp": case "PageDown": case "Home": case "End": return true; // they would scroll the page behind
    }
    return runKey(r, e, step && { offset: step.start, end: step.end });
  }

  const title = "Speed reading";
  if (!last) return (
    <Frame id="speed" title={title} where={{ name: r.doc.title, share: 0, left: "" }} onKey={onKey}>
      <div className="fw-end" data-first tabIndex={-1}><h2>There’s nothing to read here yet.</h2><button type="button" className="rx-btn" onClick={leave}>Back to the page</button></div>
    </Frame>
  );
  const asItIs = step && step.stop.kind !== "text";
  return (
    <Frame id="speed" title={title} where={now ? whereIs(r, now.place[0], wpm) : { name: r.doc.title, share: 1, left: "" }} onKey={onKey} className={`fw-rapid${rtl ? " is-rtl" : ""}${playing ? " is-playing" : ""}`}>
      <p className="fw-heard">The words move on the screen, so they aren’t read out. Pause to hear the sentence, or close this window to go on with the normal text.</p>
      <div ref={stage} className={`fw-stage${!now ? " is-end" : now.step.stop.whole ? " is-whole" : ""}`} {...touch}>
        {now && (asItIs ? <div className="fw-show" aria-hidden={playing}><Piece key={now.step.stop.index} step={now.step} /></div> : <Word text={`${steps.say(now.step, now.place)}${now.cut ? "-" : ""}`} lang={steps.lang} rtl={rtl} />)}
        <div ref={room} className="fw-room" tabIndex={-1} data-first aria-live="polite">
          {!now ? <End onLeave={leave} /> : !playing && !asItIs && <Piece key={`${now.step.stop.index}.${now.step.n}`} step={now.step} now={now.place} />}
        </div>
      </div>
      {now && (
        // After a press with a mouse or a finger, the keys belong to the words again: Space plays and pauses.
        <div className="fw-foot" onClick={(e) => { if (e.detail) room.current?.focus({ preventScroll: true }); }}>
          <Tempo wpm={wpm} onChange={speed} />
          <p className="fw-hint" role="status">{!playing && player.real > 0 ? `It was really ${player.real} a minute, with the pauses.` : wpm > FAST ? "Most people take in less above 400 words a minute." : ""}</p>
          <SlowHard />
          <Seg name="Words at a time" value={chunk} options={[[1, "1 word"], [2, "2 words"], [3, "3 words"]]} onPick={(n) => r.onSettings({ modes: { ...modes, chunk: n } })} />
          <div className="fw-bar">
            <button type="button" aria-label="Back a sentence" onClick={() => player.sentence(-1)}><Icon name="back" className="is-back" />Back</button>
            <button type="button" className="is-main" onClick={toggle}><Icon name={playing ? "pause" : "play"} />{playing ? "Pause" : "Play"}</button>
            <button type="button" aria-label="Next sentence" onClick={() => player.sentence(1)}><Icon name="back" className="is-next" />Next</button>
          </div>
        </div>
      )}
    </Frame>
  );
}
