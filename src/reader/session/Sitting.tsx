// Reading time: what a visit leaves behind, short sessions with a good place to stop, and coming back after a while.
// For people who don't get round to reading, or stop halfway and lose the thread. It is quiet and kind: nothing
// ticks, nothing is lost by stopping, and nobody hears about days without reading.
import { useEffect, useReducer, useRef, useState } from "react";
import { ownPace } from "../../lib/habit";
import { listSessions } from "../../lib/study";
import { useCommand, useKitEvent, useReader, useReaderEvent } from "../reader";
import { EndCard } from "./EndCard";
import { Pill, StopInWindow } from "./Pill";
import { RunningSheet, StartSheet } from "./SessionSheet";
import { makeSitting } from "./makeSitting";
import { GoalReached } from "./Today";
import { Welcome } from "./Welcome";
import "./session.css";

const MONTH_MS = 30 * 86_400_000;
/** What a link asks for is done within this time after the page is there. */
const OPENING_MS = 5000;

export function Sitting() {
  const r = useReader(), latest = useRef(r), { api, attention, sheet, start } = r;
  latest.current = r;
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [sitting] = useState(() => makeSitting(() => latest.current, changed)), [opened] = useState(Date.now);
  const { stay, ending } = sitting, { run } = stay;

  useEffect(() => (attention ? sitting.follow() : undefined), [attention, sitting]);
  useKitEvent("narration", sitting.onVoice);
  useKitEvent("word", sitting.onWord);
  useReaderEvent("answered", ({ right }) => { stay.asked++; if (right) stay.right++; });
  // From 1 up: 0 in a saved session means that nobody asked.
  useReaderEvent("understood", ({ level, own }) => {
    if (stay.rated && !own) return;
    stay.rated ||= own;
    stay.understood = Math.max(1, Math.min(5, Math.round(level))); void sitting.save();
  });

  useReaderEvent("moodOver", () => sitting.drop());
  useReaderEvent("moodKept", () => sitting.adopt());

  // "Minutes left" in the reader goes by the person's own speed, once there is enough reading to know it.
  useEffect(() => {
    if (!api) return;
    let live = true;
    const now = Date.now();
    listSessions(now - MONTH_MS).then((sessions) => {
      sitting.own = ownPace(sessions, now);
      if (live && sitting.own) api.setPace(sitting.own);
    }, () => { /* the usual speed will do */ });
    return () => { live = false; };
  }, [api, sitting]);

  useCommand("session", ({ minutes, mood }) => {
    if (!minutes) return r.setSheet("session");
    // A link that starts a session is followed once, not again when the look changes.
    if (start && Date.now() - opened < OPENING_MS) {
      if (stay.start === start) return;
      stay.start = start;
    }
    sitting.begin(Math.min(600, Math.round(minutes)), undefined, mood);
  });
  // The end card goes when its sheet does.
  useEffect(() => { if (sheet !== "session") sitting.close(); }, [sheet, sitting]);

  return (
    <>
      {run && run.phase !== "offered" && <Pill run={run} sitting={sitting} />}
      {sheet === "session" && (ending ? <EndCard ending={ending} sitting={sitting} /> : run ? <RunningSheet run={run} sitting={sitting} /> : <StartSheet sitting={sitting} />)}
      {/* At the very end the window has its own last card: the offer waits on the page. */}
      {run?.stop?.kind !== "end" && <StopInWindow />}
      <Welcome sitting={sitting} />
      <GoalReached sitting={sitting} />
    </>
  );
}
