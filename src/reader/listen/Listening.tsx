// Listening: one button to be read to, the same button to read on. The speech itself is narrator.ts; here is what
// belongs to the page around it: where it starts, how the page goes along (follow.ts), the voice sheet, and what is
// offered at the end.
import { useEffect, useRef, useState } from "react";
import { RATES } from "../../lib/reading";
import { InDock } from "../dock";
import { sectionHere } from "../passage";
import { useCommand, useKitEvent, useReader, type CommandArg } from "../reader";
import { Icon } from "../shared";
import { useDevice } from "./device";
import { useFollow } from "./follow";
import { useOffers } from "./offers";
import { inSight, startAt } from "./place";
import { LowPlayer } from "./Player";
import { VoiceSheet, markFor, type StopAfter } from "./VoiceSheet";
import { useWaitsForWriting } from "./writing";
import "./listen.css";

/** A second press this soon is a slip of the finger (or a key held down), not "start and stop". */
const TWICE_MS = 400;
/** A paused voice that is left behind for this long is done with: whoever reads on doesn't need its player. */
const LEFT_MS = 20_000;

export function Listening() {
  const r = useReader(), { api, narr, settings } = r;
  const { away, back } = useFollow(), playing = !!narr?.playing;
  useDevice();
  useOffers();
  useWaitsForWriting();
  const pressed = useRef(0);
  useCommand("listen", (arg) => {
    if (!api) return false;
    listen(arg);
  });
  function listen({ offset, end }: CommandArg) {
    const n = api!.narrator, now = Date.now(), again = offset === undefined && now - pressed.current < TWICE_MS;
    pressed.current = now;
    if (again) return;
    if (offset === undefined && n.state().playing) { n.pause(); return; }
    const from = offset ?? startAt(r);
    if (offset === undefined) {
      // The words were only selected to say where.
      window.getSelection()?.removeAllRanges();
      api!.hideToolbar();
    }
    if (from === null) n.play(); else n.playAt(from, end);
    if (!n.state().active) r.toast("There are no words to read here");
  }
  // Only while it speaks: otherwise the same keys belong to the guide.
  const step = (by: 1 | -1) => { if (!api?.narrator.state().playing) return false; api.narrator.skip(by); };
  useCommand("next", () => step(1));
  useCommand("previous", () => step(-1));
  const speed = (by: 1 | -1) => {
    if (!api?.narrator.state().playing) return false;
    const now = api.narrator.state().rate, to = by > 0 ? RATES.find((x) => x > now + 0.01) : RATES.findLast((x) => x < now - 0.01);
    if (to === undefined) return;
    api.narrator.setRate(to);
    r.onSettings({ voice: { ...settings.voice, rate: to } });
  };
  useCommand("faster", () => speed(1));
  useCommand("slower", () => speed(-1));

  // A guide marks the sentence itself.
  const mark = markFor(settings.voice.mark, !!narr?.silent), guided = settings.modes.guide !== "off";
  useEffect(() => { api?.narrator.setMarks({ word: mark === "word", sentence: mark !== "none" && !guided }); }, [api, mark, guided]);

  // The other paragraphs step back a little, but not for someone who is looking at them.
  const selecting = useSelecting(playing), dim = playing && !away && !selecting && mark !== "none";
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.narrating = dim ? "on" : "off";
    return () => { delete html.dataset.narrating; };
  }, [dim]);

  useLeftBehind();
  const [stopAfter, setStopAfter] = useStopAfter();
  return (
    <>
      <VoiceSheet stopAfter={stopAfter} onStopAfter={setStopAfter} />
      {/* (Above the player, so that the player's buttons don't move when it comes.) */}
      {narr?.active && away && <InDock place="back"><div className="rx-bar ln-back"><button type="button" onClick={back}><Icon name={away} />Back to the voice</button></div></InDock>}
      {narr?.active && r.look === "studio" && <InDock place="voice"><LowPlayer /></InDock>}
    </>
  );
}

/** Are words in the article selected? (Only looked at while `on`.) */
function useSelecting(on: boolean): boolean {
  const { root } = useReader(), [yes, set] = useState(false);
  useEffect(() => {
    if (!on) { set(false); return; }
    const look = () => { const s = window.getSelection(); set(!!s && !s.isCollapsed && !!root?.contains(s.anchorNode)); };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, [on, root]);
  return yes;
}

/** Closes a paused voice that someone has read on from. */
function useLeftBehind(): void {
  const { api, narr } = useReader(), paused = !!narr?.active && !narr.playing;
  useEffect(() => {
    if (!api || !paused) return;
    let gone = 0;
    const timer = setInterval(() => {
      const { sentence } = api.narrator.state();
      gone = !sentence || document.visibilityState === "hidden" || inSight(api, sentence) ? 0 : gone + 5000;
      if (gone >= LEFT_MS) api.narrator.stop();
    }, 5000);
    return () => clearInterval(timer);
  }, [api, paused]);
}

/** "Stop after 15 minutes": what was picked, until it has stopped. */
function useStopAfter(): [StopAfter, (v: StopAfter) => void] {
  const r = useReader(), { api } = r, [value, set] = useState<StopAfter>("");
  useKitEvent("narration", (s) => {
    if (!value || s.stopsIn !== null) return;
    set("");
    if (s.ended === "limit") r.toast(value === "section" ? "Paused at the end of the section" : `Paused after ${value} minutes`);
  });
  return [value, (v) => {
    set(v);
    api?.narrator.stopAfter(v === "" ? null : v === "section" ? { offset: sectionHere(r)?.end ?? Infinity } : { minutes: +v });
  }];
}
