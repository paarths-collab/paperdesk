// Translations and simpler words beside the text (commands "translate" and "simpler"), reading them aloud, translating
// selected words, and taking more time over hard passages. It offers; the person decides.
import { useCallback, useEffect, useRef, useState } from "react";
import { codeOf, targetName, type Target } from "../../lib/translate";
import { wordsOf } from "../../lib/words";
import { useAiHelp } from "../aiHelp";
import { InDock } from "../dock";
import { lookingAt } from "../passage";
import { useCommand, usePassageAction, useReader, useReaderEvent } from "../reader";
import { Icon } from "../shared";
import { join, take, type Sound } from "../sounding";
import { unitsOf } from "../units";
import { sayAll } from "./aloud";
import { besideOf } from "./beside";
import { slowFactor } from "./hard";
import { LanguageSheet, type Now } from "./LanguageSheet";
import { PassageSheet } from "./PassageSheet";
import { useBeside, type Beside } from "./useBeside";
import "./language.css";

export function Language() {
  const r = useReader(), { api } = r;
  const [on, setOn] = useState<Now | null>(null), [mode, setMode] = useState<Target["mode"]>("translate"), [passage, setPassage] = useState("");
  const beside = useBeside(on?.target ?? null, on?.show ?? "both");
  const { reading, read, stop } = useReadAloud(on, beside);

  const open = (m: Target["mode"]) => { if (!api) return false; setPassage(""); setMode(m); r.setSheet("translate"); };
  useCommand("translate", () => open("translate"));
  useCommand("simpler", () => open("simpler"));
  usePassageAction({ id: "translate", label: "Translate", icon: "globe", title: "Translate these words", more: true, run: (a) => { setPassage((wordsOf(api!.root, a.start, a.end) || a.text).replace(/\s+/g, " ").trim()); r.setSheet("translate"); } }, 24);

  useTapToShow(on?.show === "tap", beside);
  useAdapts(on, () => open("simpler"), (s) => { setMode("simpler"); setOn(s); });
  useSlowVoice();
  const off = () => { stop(); setOn(null); r.setSheet(null); };

  return (
    <>
      {r.sheet === "translate" && (passage
        ? <PassageSheet text={passage} />
        : <LanguageSheet
          mode={mode} on={on} beside={beside} reading={reading}
          onStart={(target, show) => { stop(); setOn({ target, show }); }} onShow={(show) => setOn((o) => o && { ...o, show })}
          onStop={off} onRead={() => { if (reading) stop(); else { r.setSheet(null); read(); } }}
        />)}
      {on && api && <InDock place="visit"><Bar on={on} beside={beside} reading={reading} onStop={stop} onOff={off} onChange={() => open(on.target.mode)} /></InDock>}
    </>
  );
}

/** While it is on: what is shown, what holds it up, and the way out. */
function Bar({ on, beside, reading, onStop, onOff, onChange }: { on: Now; beside: Beside; reading: boolean; onStop(): void; onOff(): void; onChange(): void }) {
  const r = useReader(), api = r.api!, help = useAiHelp();
  const name = targetName(on.target);
  const note = beside.problem ? beside.problem.message || "That didn’t work." : beside.held ? `Stopped: only ${beside.left} AI answers left today.`
    : beside.asking ? "Writing…" : beside.failed ? "Some paragraphs stayed as they are." : !help.ready ? "Only what was made before is shown." : "";
  const here = () => { const b = unitsOf(api).blockAt(lookingAt(r)); if (b) beside.toggle(b); };
  // While it is read aloud the bar keeps to one line, so as not to cover more of what is followed. On a phone, while
  // anything sounds, it shrinks to its globe (language.css), unless something here needs an answer.
  const stuck = !!beside.problem || beside.held;
  return (
    <div className="rx-bar lg-bar" role="group" aria-label={name} data-reading={(reading && !stuck) || undefined} data-sounding={reading || r.narr?.playing || undefined} data-stuck={stuck || undefined}>
      <button type="button" className="lg-name" aria-label={name} onClick={onChange}><Icon name="globe" /><span>{name}</span></button>
      {note && <span className="lg-note" role="status">{note}</span>}
      {beside.problem && <button type="button" onClick={beside.retry}>Try again</button>}
      {beside.held && <button type="button" onClick={beside.goOn}>Go on</button>}
      {reading && <button type="button" aria-label="Stop reading" onClick={onStop}><Icon name="pause" /><span>Stop</span></button>}
      {on.show === "tap" && !reading && <button type="button" className="lg-here" onClick={here}>This paragraph</button>}
      <button type="button" className="lg-off" aria-label={`Switch off ${name}`} onClick={onOff}><Icon name="x" /></button>
    </div>
  );
}

/** "Only when I tap a paragraph": a tap on one shows its other words, and a tap on those hides them. */
function useTapToShow(on: boolean, beside: Beside): void {
  const { api } = useReader(), latest = useRef(beside);
  latest.current = beside;
  useEffect(() => {
    if (!api || !on) return;
    const tap = (e: Event) => {
      const t = e.target as Element;
      if (e.defaultPrevented || t.closest("a, button, input, summary, figure, img, table, pre") || window.getSelection()?.toString()) return;
      const block = unitsOf(api).blocks.find((b) => b.el.contains(t) || besideOf(b.el) === t);
      if (block) latest.current.toggle(block);
    };
    // (The words beside keep their own presses to themselves, so those are caught on the way down.)
    const own = (e: Event) => { if ((e.target as Element).tagName === "RD-BESIDE") tap(e); };
    const text = (e: Event) => { if ((e.target as Element).tagName !== "RD-BESIDE") tap(e); };
    api.root.addEventListener("click", own, true);
    api.root.addEventListener("click", text);
    return () => { api.root.removeEventListener("click", own, true); api.root.removeEventListener("click", text); };
  }, [api, on]);
}

/** Reads the paragraphs on in their other language, from the one in view, waiting for each to be there. */
function useReadAloud(on: Now | null, beside: Beside) {
  const r = useReader(), { api } = r, [reading, setReading] = useState(false);
  const stopper = useRef<AbortController | null>(null), latest = useRef(beside);
  latest.current = beside;
  /** The paragraph it has come to, what takes it off the list of things that sound, and when it stops by itself. */
  const at = useRef(0), leave = useRef<(() => void) | null>(null), timer = useRef(0);
  const again = useRef<() => void>(() => {});
  const pause = useCallback(() => { stopper.current?.abort(); stopper.current = null; setReading(false); }, []);
  const stop = useCallback(() => { pause(); clearTimeout(timer.current); leave.current?.(); leave.current = null; }, [pause]);
  useEffect(() => stop, [stop]);
  // One voice at a time, and "pause" or "stop in ten minutes" reach this one too (sounding.ts).
  const sound = useRef<Sound>({
    playing: () => !!stopper.current,
    pause,
    resume: () => again.current(),
    stopAfter: (minutes) => { clearTimeout(timer.current); if (minutes) timer.current = window.setTimeout(pause, minutes * 60_000); },
    outdone: () => clearTimeout(timer.current),
  }).current;

  const read = (from?: number) => {
    if (!api || on?.target.mode !== "translate") return;
    const lang = codeOf(on.target.lang), tap = on.show === "tap", { signal } = (stopper.current = new AbortController());
    leave.current ??= join(api, sound);
    take(api, sound);
    setReading(true);
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    void (async () => {
      const units = unitsOf(api);
      for (let i = from ?? units.blockAt(lookingAt(r))?.index ?? 0; i < units.blocks.length && !signal.aborted; i++) {
        const block = units.blocks[i];
        at.current = i;
        api.goTo(block.start, { share: 0.3 });
        if (tap && !besideOf(block.el)) latest.current.toggle(block);
        for (let n = 0; n < 60 && !signal.aborted && latest.current.wordsFor(block) === undefined && !latest.current.problem; n++) await wait(500);
        const words = latest.current.wordsFor(block);
        if (signal.aborted) return;
        if (words === undefined) { r.toast("The translation hasn’t come, so reading stopped.", true); break; }
        const host = besideOf(block.el);
        host?.setAttribute("data-said", "");
        const said = await sayAll(words, lang, r.settings.voice.rate, signal);
        host?.removeAttribute("data-said");
        if (!said) break;
      }
      if (!signal.aborted) stop();
    })();
  };
  again.current = () => read(at.current);
  return { reading, read, stop };
}

/** Asked for help several times: simpler words are offered, once. Following well with them on: the original is. */
function useAdapts(on: Now | null, offerIt: () => void, set: (s: Now | null) => void): void {
  const r = useReader(), help = useAiHelp();
  const asked = useRef({ n: 0, at: 0, offered: false, right: 0, back: false });
  const struggled = () => {
    const a = asked.current, now = Date.now();
    // One press can say it twice (the help button, and the explanation it opens).
    if (now - a.at < 2000) return;
    a.at = now; a.n++;
    if (a.n >= 3 && !a.offered && !on && help.ready && help.share !== "passage") {
      a.offered = true;
      r.offer({ id: "simpler", icon: "bulb", text: "Would simpler words help?", actions: [{ label: "Show it simpler", run: offerIt }] });
    }
  };
  useReaderEvent("helped", ({ kind }) => { if (kind === "confused") struggled(); });
  useCommand("explain", () => { struggled(); return false; });
  const follows = () => {
    const a = asked.current;
    if (a.back || on?.target.mode !== "simpler") return;
    a.back = true;
    r.offer({ id: "original", icon: "bulb", text: "You’re following well.", actions: [{ label: "Back to the original", run: () => set(null) }] });
  };
  useReaderEvent("answered", ({ right }) => { const a = asked.current; a.right = right ? a.right + 1 : 0; if (a.right >= 3) follows(); });
  useReaderEvent("understood", ({ level }) => { if (level >= 4) follows(); });
}

/** The voice takes more time over hard passages too (the engine asks for each thing it says). */
function useSlowVoice(): void {
  const { api, settings } = useReader(), on = !!settings.modes.slowHard;
  useEffect(() => {
    if (!api || !on) return;
    api.slow = (offset) => slowFactor(api, offset);
    return () => { delete api.slow; };
  }, [api, on]);
}
