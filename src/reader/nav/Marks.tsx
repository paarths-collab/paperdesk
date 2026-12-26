// A quiet mark in the margin beside each bookmarked paragraph. The marks lie in a layer of their own just before
// the article, so its HTML stays as it is and they move with it when something above it opens or a panel slides in.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { KitApi } from "../kit";
import { useKitEvent, useReader } from "../reader";
import { Icon } from "../shared";
import { useBookmarks, type Placed } from "./bookmarks";

interface Spot { id: string; y: number }
/** Half a line, for places too far away to measure. They are measured when they come near. */
const HALF_LINE = 14;

/** The middle of the first marked line, counted from the top of the layer. */
function spotsOf(api: KitApi, layer: HTMLElement, marks: Placed[]): Spot[] {
  const top = layer.getBoundingClientRect().top;
  return marks.flatMap((b) => {
    const y = api.yOf(b.at);
    if (y === null) return [];
    const inWindow = y - window.scrollY, near = Math.abs(inWindow) < window.innerHeight * 2;
    const line = near ? api.rangeAt(b.at, b.at + 1)?.getClientRects()[0] : undefined;
    return [{ id: b.id, y: Math.round((line ? line.top + line.height / 2 : inWindow + HALF_LINE) - top) }];
  });
}
const same = (a: Spot[], b: Spot[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.y === b[i].y);

export function BookmarkMarks() {
  const { api, root } = useReader(), marks = useBookmarks(), any = marks.length > 0;
  const [layer, setLayer] = useState<HTMLElement | null>(null), [spots, setSpots] = useState<Spot[]>([]);
  useLayoutEffect(() => {
    if (!any || !root) return;
    const el = Object.assign(document.createElement("div"), { className: "nv-layer" });
    el.setAttribute("aria-hidden", "true");
    root.before(el);
    setLayer(el);
    return () => { el.remove(); setLayer(null); };
  }, [any, root]);
  const draw = useRef(() => {}), wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  draw.current = () => {
    if (!api || !layer) return;
    const now = spotsOf(api, layer, marks);
    setSpots((old) => (same(old, now) ? old : now));
  };
  useLayoutEffect(() => draw.current(), [api, layer, marks]);
  useKitEvent("layout", () => draw.current());
  // Only a long book changes shape while it scrolls: its parts get their real height as they come near.
  useKitEvent("move", () => {
    if (!any || wait.current || !root?.querySelector(".rd-part")) return;
    wait.current = setTimeout(() => { wait.current = undefined; draw.current(); }, 120);
  });
  useEffect(() => () => clearTimeout(wait.current), []);
  return layer && createPortal(spots.map((s) => <span key={s.id} className="nv-spot" style={{ top: s.y }}><Icon name="bookmark" /></span>), layer);
}
