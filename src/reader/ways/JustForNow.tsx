// "Tired, just for now": the bar that stays while a mood or an own mix is on for this visit. It says how to keep it
// and how to go back. After a while of reading it shrinks to a small label, and a tap opens it again.
import { useEffect, useRef, useState } from "react";
import { moodOf } from "../../lib/presets";
import { InDock } from "../dock";
import { useReader } from "../reader";
import { useVisitEnd } from "./visitEnd";

/** How many seconds of reading before it makes itself small. */
const SHRINK_AFTER = 15;

export function JustForNow() {
  const r = useReader(), { visit, attention } = r, { keep, back } = useVisitEnd();
  const box = useRef<HTMLDivElement>(null);
  /** Folded or opened, once that was decided; null: not yet. */
  const [folded, setSmall] = useState<boolean | null>(null);
  const id = visit?.preset.id;
  // On a phone with another bar there (the guide, the voice, the minutes) it starts small: one row, not two.
  const phone = r.size === "phone", crowded = phone && (r.settings.modes.guide !== "off" || !!r.narr?.active || !!visit?.preset.minutes);
  const small = folded ?? crowded;
  // Another preset: say so again.
  useEffect(() => { setSmall(null); }, [id]);
  // It is under a sheet or a window while one is open, so that time doesn't count.
  const covered = r.sheet !== null;
  useEffect(() => {
    if (!attention || !id || small || covered) return;
    let left = SHRINK_AFTER;
    return attention.on(() => { if (!box.current?.matches(":hover, :focus-within") && --left <= 0) setSmall(true); });
  }, [attention, id, small, covered]);
  if (!visit) return null;

  const { name } = visit.preset, emoji = moodOf(visit.preset.id)?.emoji;
  const label = <>{emoji && <span aria-hidden="true">{emoji}</span>}<b>{name}</b></>;
  return (
    <InDock place="visit">
      {small ? (
        <button type="button" className="wy-pill" aria-label={`${name}, just for now. Keep it or go back`} onClick={() => { setSmall(false); setTimeout(() => box.current?.focus()); }}><span>{label}{phone && <> <i>just for now</i></>}</span></button>
      ) : (
        <div className="rx-bar wy-visit" ref={box} role="group" aria-label={`${name}, just for now`} tabIndex={-1}>
          <span className="wy-now" role="status">{label}<span>just for now</span></span>
          <button type="button" onClick={() => void keep()}>Keep</button>
          <button type="button" onClick={back}>Back to my usual</button>
        </div>
      )}
    </InDock>
  );
}
