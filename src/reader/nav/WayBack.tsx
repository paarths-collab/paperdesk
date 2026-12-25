// "Back to where you were": a small pill after a jump (the contents, a link in the text, a search result, a
// highlight). It leaves by itself once someone reads on in the new place.
import { useEffect, useReducer, useRef } from "react";
import { InDock } from "../dock";
import { useKitEvent, useReader } from "../reader";
import { Icon } from "../shared";
import { HOME, showsBack, trip } from "./trip";

/** The line whose words are remembered as the place left (kit.js). */
const LINE = 72;

export function WayBack() {
  const { api, attention, run } = useReader();
  const [t, tell] = useReducer(trip, HOME), before = useRef(0);
  // Another text, or the same one drawn again: the places left before mean nothing in it.
  useEffect(() => { before.current = 0; tell({ type: "dismissed" }); }, [api]);
  useKitEvent("trail", ({ back }) => {
    const left = back >= before.current;
    before.current = back;
    // It is told before the page moves, so this is still the place being left.
    if (api) tell(left ? { type: "left", from: api.position().offset } : { type: "back" });
  });
  const from = t.places[t.places.length - 1];
  useKitEvent("move", () => {
    const y = from === undefined ? null : api?.yOf(from);
    if (y != null) tell({ type: "moved", windows: Math.abs(y - LINE - window.scrollY) / Math.max(1, window.innerHeight) });
  });
  const shown = showsBack(t);
  useEffect(() => (shown ? attention?.on(() => tell({ type: "read" })) : undefined), [shown, attention]);
  if (!shown) return null;
  return (
    <InDock place="back">
      <div className="rx-bar nv-back">
        <button type="button" onClick={() => run("back")}><Icon name="back" />Back to where you were</button>
        <button type="button" className="nv-x" aria-label="Stay here" title="Stay here" onClick={() => tell({ type: "dismissed" })}><Icon name="x" /></button>
      </div>
    </InDock>
  );
}
