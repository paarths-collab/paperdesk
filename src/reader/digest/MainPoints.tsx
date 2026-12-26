// One sheet for looking back, with two answers: the main points of this part, or the story so far. “digest” opens it at
// the first, “recap” (“I forgot”) at the second.
import { useRef, useState } from "react";
import type { Place } from "../../lib/search";
import type { AiHelp } from "../aiHelp";
import type { Moment } from "../rescue/about";
import { Recap } from "../rescue/Recap";
import { PartPoints } from "./PartPoints";
import "./digest.css";

export interface MainPointsProps {
  id: "recap" | "digest";
  moment: Moment;
  /** A part picked in the contents. */
  offset?: number;
  ai: AiHelp;
  onLeave(): void;
  onGo(place: Place): void;
  /** Off to something that covers the page: the voice stays paused. */
  onAway(): void;
}

export function MainPoints({ id, moment, offset, ai, onLeave, onGo, onAway }: MainPointsProps) {
  const [all, setAll] = useState(id === "recap"), changed = useRef(false);
  const pick = (to: boolean) => { changed.current = true; setAll(to); };
  const choice = (
    <div className={`rx-seg dg-choice${changed.current ? " is-changed" : ""}`} role="group" aria-label="What to look back on">
      {([[false, "This part"], [true, "Everything so far"]] as const).map(([v, label]) => (
        <button key={label} type="button" aria-pressed={all === v} data-first={(all === v && changed.current) || undefined} onClick={() => pick(v)}>{label}</button>
      ))}
    </div>
  );
  return all ? <Recap id={id} choice={choice} moment={moment} ai={ai} onLeave={onLeave} onGo={onGo} />
    : <PartPoints id={id} choice={choice} moment={moment} offset={offset} ai={ai} onLeave={onLeave} onGo={onGo} onAway={onAway} />;
}
