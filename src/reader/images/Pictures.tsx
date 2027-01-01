// A press on a picture, a wide table or a formula opens it large on a plain background: two fingers or the wheel make it
// larger, it can be dragged about, the arrow keys go to the next one, and Escape closes.
import { useEffect, useRef, useState } from "react";
import { useReader } from "../reader";
import { Full } from "../sheet";
import "./images.css";

/** What can be looked at. Small pictures (signs, icons) and linked ones are left as they are. */
export function viewable(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("img, table, svg, math[display='block']")].filter((e) => {
    if (e.closest("a[href]") || e.matches("[data-missing]") || (e.matches("img, svg") && e.closest("table, math, svg svg"))) return false;
    if (e.matches("table")) return e.scrollWidth > (e.parentElement?.clientWidth ?? Infinity) + 2 || e.querySelectorAll("tr:first-child > *").length > 3;
    const w = Number(e.getAttribute("width")) || (e as HTMLImageElement).naturalWidth || e.getBoundingClientRect().width;
    return !w || w >= 80;
  });
}

const captionOf = (e: Element) => e.closest("figure")?.querySelector("figcaption")?.textContent?.trim() || e.querySelector("caption")?.textContent?.trim() || e.getAttribute("alt") || "";

export function Pictures() {
  const r = useReader(), { root, api, setSheet } = r;
  const [shown, setShown] = useState<{ list: HTMLElement[]; i: number } | null>(null);

  useEffect(() => {
    if (!root) return;
    // Pictures can be reached with the keyboard, like anything that can be pressed.
    const mark = () => viewable(root).forEach((e) => { e.tabIndex = 0; e.dataset.large = ""; if (e.matches("img, svg")) { e.setAttribute("role", "button"); e.setAttribute("aria-label", `${captionOf(e) || "Picture"}. Show large`); } });
    mark();
    const open = (e: Event) => {
      const t = (e.target as Element).closest<HTMLElement>("[data-large]");
      if (!t || window.getSelection()?.toString()) return;
      // A table that fits is read where it is; a wide one opens large, except on a highlight.
      if (e.type === "click" && t.matches("table")) {
        const m = e as MouseEvent, offset = api?.offsetAt(m.clientX, m.clientY) ?? -1;
        if (t.scrollWidth <= t.clientWidth + 2 || api?.highlights.some((h) => h._pos && offset >= h._pos[0] && offset < h._pos[1])) return;
      }
      if (e.type === "keydown" && ((e as KeyboardEvent).key !== "Enter" || e.target !== t)) return;
      e.preventDefault();
      e.stopPropagation();
      const list = viewable(root);
      setShown({ list, i: Math.max(0, list.indexOf(t)) });
      setSheet("picture");
    };
    root.addEventListener("click", open);
    root.addEventListener("keydown", open);
    root.addEventListener("load", mark, true);
    return () => { root.removeEventListener("click", open); root.removeEventListener("keydown", open); root.removeEventListener("load", mark, true); };
  }, [root, api, setSheet]);

  if (!shown) return null;
  const el = shown.list[shown.i], to = (by: number) => setShown((s) => s && { ...s, i: Math.min(s.list.length - 1, Math.max(0, s.i + by)) });
  const goThere = () => { setSheet(null); if (api && el.isConnected) { api.leave(); requestAnimationFrame(() => el.scrollIntoView({ block: "center" })); } };
  return (
    <Full id="picture" title={el.matches("table") ? "Table" : "Picture"} className="im-full"
      onKey={(e) => { if (e.key === "ArrowRight") to(1); else if (e.key === "ArrowLeft") to(-1); else return false; return true; }}>
      <Large key={shown.i} el={el} />
      <div className="im-foot">
        {captionOf(el) && <p dir="auto">{captionOf(el)}</p>}
        <div>
          {shown.list.length > 1 && <button type="button" className="rx-btn" disabled={!shown.i} onClick={() => to(-1)}>Previous</button>}
          <button type="button" className="rx-btn" onClick={goThere}>Go to its place</button>
          {shown.list.length > 1 && <button type="button" className="rx-btn" disabled={shown.i === shown.list.length - 1} onClick={() => to(1)}>Next</button>}
        </div>
      </div>
    </Full>
  );
}

function Large({ el }: { el: HTMLElement }) {
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const stage = useRef<HTMLDivElement>(null), thing = useRef<HTMLDivElement>(null);
  const zoom = (by: number) => setView((v) => { const z = Math.min(8, Math.max(1, v.z * by)); return z === 1 ? { z, x: 0, y: 0 } : { z, x: v.x * (z / v.z), y: v.y * (z / v.z) }; });

  useEffect(() => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute("tabindex");
    copy.removeAttribute("role");
    copy.removeAttribute("data-large");
    copy.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
    thing.current!.replaceChildren(copy);
  }, [el]);

  useEffect(() => {
    const box = stage.current!, fingers = new Map<number, { x: number; y: number }>();
    const apart = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const down = (e: PointerEvent) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); box.setPointerCapture?.(e.pointerId); };
    const move = (e: PointerEvent) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const before = fingers.size === 2 ? apart() : 0;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (before) zoom(apart() / before);
      else setView((v) => (v.z > 1 ? { ...v, x: v.x + e.clientX - was.x, y: v.y + e.clientY - was.y } : v));
    };
    const up = (e: PointerEvent) => fingers.delete(e.pointerId);
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); };
    box.addEventListener("pointerdown", down);
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    box.addEventListener("wheel", wheel, { passive: false });
    return () => { box.removeEventListener("pointerdown", down); box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", up); box.removeEventListener("pointercancel", up); box.removeEventListener("wheel", wheel); };
  }, []);

  return (
    <>
      <div className="im-stage" ref={stage} onDoubleClick={() => (view.z > 1 ? setView({ z: 1, x: 0, y: 0 }) : zoom(2.5))}>
        <div className="im-thing rd article-body" ref={thing} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }} />
      </div>
      <div className="im-zoom">
        <button type="button" className="rx-x" aria-label="Smaller" onClick={() => zoom(1 / 1.4)}>−</button>
        <button type="button" className="rx-x" aria-label="Larger" data-first onClick={() => zoom(1.4)}>+</button>
      </div>
    </>
  );
}
