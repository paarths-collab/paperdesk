// Reading ruler: a soft band about two lines high, with the text above and below it slightly shaded, like a ruler laid
// on a page. It goes to what is being read or heard. With nothing to follow it stays under the mouse, and on touch
// screens it rests a third of the way down, where it can be moved by its handle, and the text scrolls through it.
// When everything is still it lies on whole lines, never across the middle of one, and leaves pictures alone.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Pressed } from "react";
import type { Place } from "../../lib/search";
import { prefs } from "../../ui/prefs";
import { useKitEvent, useReader } from "../reader";
import type { Box } from "./band";
import { bandAround, bandAt, lineFinder, lineNear } from "./lines";

const REST = "reader:ruler-rest";
/** The page counts as still when it hasn't moved for this long. */
const STILL_MS = 120;

/** Where the handle was left, as a share of the window. */
const saved = () => { const v = Number(prefs.get(REST)); return v > 0 && v < 1 ? v : 1 / 3; };
const inWindow = (share: number) => Math.max(0.1, Math.min(0.85, share));

/** A press that didn't move the handle was meant for the words under it: a highlight, a link. */
function passOn(e: Pressed): void {
  const handle = e.currentTarget as HTMLElement, { clientX, clientY, pointerType } = e;
  handle.style.pointerEvents = "none";
  // The engine looks a moment later which highlight that was.
  setTimeout(() => { handle.style.pointerEvents = ""; }, 60);
  const under = document.elementFromPoint(clientX, clientY);
  for (const again of [new PointerEvent("pointerup", { bubbles: true, clientX, clientY, pointerType }), new MouseEvent("click", { bubbles: true, cancelable: true, clientX, clientY })]) under?.dispatchEvent(again);
}

export interface RulerProps {
  /** What is being read, heard or pointed at. */
  target: Place | null;
  /** The voice leads: the ruler goes to the word being heard. */
  voice: boolean;
  /** The guide or the voice is on, so the mouse doesn't take the ruler away. */
  fixed: boolean;
  /** Where a place is in the window, once the page has stopped moving. */
  boxOf(p: Place): Box | null;
}

export function Ruler({ target, voice, fixed, boxOf }: RulerProps) {
  const { api, settings } = useReader();
  const layer = useRef<HTMLDivElement>(null), rolling = useRef(0);
  /** The mouse's height in the window, once it has moved after everything else. */
  const mouse = useRef<number | null>(null);
  const [rest, setRest] = useState(saved), [grip, setGrip] = useState<number | null>(null), still = useRef(true);

  const place = () => {
    const el = layer.current;
    if (!el || !api) return;
    const height = window.innerHeight, line = parseFloat(getComputedStyle(api.root).lineHeight) || 30;
    const p = mouse.current !== null && !fixed ? null : (voice && api.narrator.at()) || target;
    const box = p && boxOf(p), there = !!box && box.bottom > 0 && box.top < height, column = api.root.getBoundingClientRect();
    const ahead = there ? api.rangeAt(p![0], p![1])!.getBoundingClientRect().top - box.top : 0;
    const y = mouse.current ?? height * rest, lineAt = lineFinder(api, column.left + Math.min(300, column.width / 2), line, ahead);
    const on = there ? box : grip === null ? lineNear(lineAt, y, line) : null, band = on ? bandAround(on, lineAt, line) : bandAt(y, line, height);
    const put = (name: string, v: number) => el.style.setProperty(name, `${Math.round(v)}px`);
    put("--from", band.top); put("--to", band.bottom); put("--left", column.left); put("--wide", column.width);
    el.classList.toggle("is-led", there);
    el.classList.toggle("is-away", !on && grip === null);
  };
  const latest = useRef(place);
  latest.current = place;
  useLayoutEffect(place, [api, target, voice, fixed, rest, grip, settings]); // eslint-disable-line react-hooks/exhaustive-deps
  useKitEvent("layout", place);
  // While the page moves, the ruler lies still and the text goes by under it. Then it goes to the line again.
  useKitEvent("move", () => { clearTimeout(rolling.current); rolling.current = window.setTimeout(() => { rolling.current = 0; latest.current(); }, STILL_MS); });
  useKitEvent("word", (w) => { if (w && !rolling.current) place(); });
  useEffect(() => () => clearTimeout(rolling.current), []);

  useEffect(() => {
    if (!api) return;
    let frame = 0;
    const follow = (e: PointerEvent) => {
      const at = e.target as Element, byMouse = e.pointerType === "mouse";
      // Only over the text and the blank page around it, not on the way to a button.
      if (byMouse && !api.root.contains(at) && !at.contains(api.root)) return;
      if (byMouse ? mouse.current === e.clientY : mouse.current === null) return;
      mouse.current = byMouse ? e.clientY : null;
      frame ||= requestAnimationFrame(() => { frame = 0; latest.current(); });
    };
    document.addEventListener("pointermove", follow, { passive: true });
    document.addEventListener("pointerdown", follow, { passive: true });
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointermove", follow); document.removeEventListener("pointerdown", follow); };
  }, [api]);

  const move = (share: number) => { const s = inWindow(share); setRest(s); prefs.set(REST, s.toFixed(3)); };
  const press = (e: Pressed) => { mouse.current = null; still.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); setGrip(e.clientY - rest * window.innerHeight); };
  const drag = (e: Pressed) => {
    const to = grip === null ? rest : (e.clientY - grip) / window.innerHeight;
    if (still.current && Math.abs(to - rest) * window.innerHeight < 4) return;
    still.current = false;
    move(to);
  };
  const release = (e: Pressed) => { setGrip(null); if (still.current && e.type === "pointerup") passOn(e); };
  const keys = (e: KeyboardEvent) => {
    const by = e.key === "ArrowUp" ? -0.03 : e.key === "ArrowDown" ? 0.03 : 0;
    if (by) { e.preventDefault(); move(rest + by); }
  };
  return (
    <div className="rm-ruler" data-held={grip !== null || undefined} ref={layer}>
      <span className="is-above" /><span className="is-band" /><span className="is-below" />
      <div
        className="rm-grip" role="slider" tabIndex={0} aria-label="Reading ruler" aria-orientation="vertical" aria-valuemin={10} aria-valuemax={85}
        aria-valuenow={Math.round(rest * 100)} aria-valuetext={`${Math.round(rest * 100)}% of the way down`}
        onPointerDown={press} onPointerMove={drag} onPointerUp={release} onPointerCancel={release} onKeyDown={keys}
      />
    </div>
  );
}
