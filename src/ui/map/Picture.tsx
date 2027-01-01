// The picture of one idea: it stands in the middle with what belongs to it around it. Every thing is an ordinary link,
// so Tab goes through them; dragging, pinching, the arrow keys and + and − move and size the picture.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Icon } from "../icons";
import { BOX, extent, layout, MOST, type Point } from "./layout";

export interface Thing { id: string; kind: "item" | "idea" | "highlight" | "note"; label: string; sub: string; href: string; colour?: string }
const ICON = { item: "book", idea: "bulb", highlight: "marker", note: "note" } as const;
export const KIND_NAME = { item: "Item", idea: "Idea", highlight: "Highlight", note: "Note" } as const;
/** The size of the writing in the picture, in px at the usual browser setting: places are given in it, so it all grows together. */
const EM = 14;
/** At the smallest a box is still tall enough for a thumb. */
const SMALLEST = 0.66, READS = 0.85, LARGEST = 1.8, STEP = 60;

interface View { x: number; y: number; zoom: number }
const bounded = (z: number) => Math.min(LARGEST, Math.max(SMALLEST, z));

export function Picture({ name, seed, things }: { name: string; seed: string; things: Thing[] }) {
  const [page, setPage] = useState(0), pages = Math.max(1, Math.ceil(things.length / MOST)), at = page % pages;
  const shown = things.slice(at * MOST, (at + 1) * MOST);
  const places = useMemo(() => layout(shown.length, seed), [shown.length, seed]);
  const box = useRef<HTMLDivElement>(null), [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const size = extent(places);
  /** All of it in sight, but no smaller than `least`: at first as far as it reads well, "Show all" goes further. */
  const fit = (least: number) => {
    const el = box.current;
    if (!el?.clientWidth) return setView({ x: 0, y: 0, zoom: 1 });
    setView({ x: 0, y: 0, zoom: bounded(Math.max(least, Math.min(1, el.clientWidth / size.w, el.clientHeight / size.h))) });
  };
  useLayoutEffect(() => fit(READS), [seed, at, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPage(0), [seed]);

  const move = (dx: number, dy: number) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  const zoom = (by: number) => setView((v) => ({ x: v.x * by, y: v.y * by, zoom: bounded(v.zoom * by) }));
  /** A thing that gets the focus is brought into sight. */
  const see = (p: Point) => {
    const el = box.current;
    if (!el?.clientWidth) return;
    setView((v) => {
      const into = (at: number, half: number, room: number) => (at + half > room ? room - half - at : at - half < -room ? -room + half - at : 0);
      const dx = into(v.x + p.x * v.zoom, (BOX.w / 2) * v.zoom, el.clientWidth / 2), dy = into(v.y + p.y * v.zoom, (BOX.h / 2) * v.zoom, el.clientHeight / 2);
      return dx || dy ? { ...v, x: v.x + dx, y: v.y + dy } : v;
    });
  };

  const fingers = useRef(new Map<number, Point>()), dragged = useRef(false), start = useRef<Point>({ x: 0, y: 0 });
  const down = (e: PointerEvent) => {
    if (!fingers.current.size) { dragged.current = false; start.current = { x: e.clientX, y: e.clientY }; }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const moved = (e: PointerEvent) => {
    const was = fingers.current.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY };
    if (!dragged.current && Math.hypot(now.x - start.current.x, now.y - start.current.y) < 6 && fingers.current.size < 2) return;
    // From here on it is a drag, and the link under the finger is not followed.
    if (!dragged.current) { dragged.current = true; box.current?.setPointerCapture?.(e.pointerId); }
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, now);
    if (!other) return move(now.x - was.x, now.y - was.y);
    const before = Math.hypot(was.x - other.x, was.y - other.y);
    if (before > 0) zoom(Math.hypot(now.x - other.x, now.y - other.y) / before);
  };
  const up = (e: PointerEvent) => { fingers.current.delete(e.pointerId); };
  const keys = (e: KeyboardEvent) => {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] };
    if (arrows[e.key]) move(...arrows[e.key]);
    else if (e.key === "+" || e.key === "=") zoom(1.2);
    else if (e.key === "-") zoom(1 / 1.2);
    else if (e.key === "0") fit(SMALLEST);
    else return;
    e.preventDefault();
  };

  const em = (px: number) => `${px / EM}em`;
  return (
    <div className="map-picture">
      <div ref={box} className="map-view" tabIndex={0} role="group" aria-label={`Picture of ${name}. Arrow keys move it, plus and minus size it, 0 shows all of it.`}
        onKeyDown={keys} onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={up}
        onScroll={(e) => { e.currentTarget.scrollLeft = 0; e.currentTarget.scrollTop = 0; }}
        onClickCapture={(e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); dragged.current = false; } }}>
        <div className="map-plane" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          <svg aria-hidden="true" className="map-lines" width="1" height="1">
            {places.map((p, i) => <line key={shown[i].id} x1="0" y1="0" x2={em(p.x)} y2={em(p.y)} />)}
          </svg>
          <p className="map-node is-middle" style={{ left: 0, top: 0 }}><b dir="auto">{name}</b></p>
          {shown.map((t, i) => (
            <a key={t.id} href={t.href} className={`map-node is-${t.kind}`} draggable={false} onFocus={() => see(places[i])}
              style={{ left: em(places[i].x), top: em(places[i].y), ...(t.colour ? { borderInlineStartColor: t.colour } : {}) }}>
              <b dir="auto">{t.label}</b>
              <span><Icon name={ICON[t.kind]} />{t.sub}</span>
            </a>
          ))}
        </div>
      </div>
      <div className="map-tools">
        <button type="button" className="btn sm" aria-label="Make the picture smaller" onClick={() => zoom(1 / 1.2)}>−</button>
        <button type="button" className="btn sm" aria-label="Make the picture bigger" onClick={() => zoom(1.2)}>+</button>
        <button type="button" className="btn sm" onClick={() => fit(SMALLEST)}>Show all</button>
        {pages > 1 && <button type="button" className="btn sm" onClick={() => setPage(at + 1)}>More ({(things.length - shown.length).toLocaleString()} not shown)</button>}
      </div>
    </div>
  );
}
