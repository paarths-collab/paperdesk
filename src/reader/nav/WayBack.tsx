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
  useKitEvent("trail", ({ back, from }) => {
    const left = back >= before.current;
    before.current = back;
    if (api) tell(left ? { type: "left", from: from ?? api.position().offset } : { type: "back" });
  });
  const from = t.places[t.places.length - 1];
  const measure = () => {
    const y = from === undefined ? null : api?.yOf(from);
    if (y != null) tell({ type: "moved", windows: Math.abs(y - LINE - window.scrollY) / Math.max(1, window.innerHeight) });
  };
  useKitEvent("move", measure);
  // A far jump moves the page once, and that can be before the place left is known here: look once more.
  useEffect(() => { const frame = requestAnimationFrame(measure); return () => cancelAnimationFrame(frame); }, [from]); // eslint-disable-line react-hooks/exhaustive-deps
  // The button is done with (read on there, put away, or used): where the person is now is their place.
  const places = t.places.length, had = useRef(0);
  useEffect(() => { if (had.current && !places) api?.settled(); had.current = places; }, [api, places]);
  const shown = showsBack(t);
  // Reading on settles someone in the new place, unless a place further on is still theirs: then the way there stays.
  useEffect(() => (shown ? attention?.on(() => { if (!api?.placeHeld()) tell({ type: "read" }); }) : undefined), [shown, attention, api]);
  if (!shown) return null;
  return (
    <InDock place="back">
      <div className="rx-bar nv-back">
        <button type="button" onClick={() => run("back")}><Icon name="back" />Back to where you were</button>
        <button type="button" className="nv-x" aria-label="Stay here" title="Stay here" onClick={() => { api?.stay(); tell({ type: "dismissed" }); }}><Icon name="x" /></button>
      </div>
    </InDock>
  );
}
