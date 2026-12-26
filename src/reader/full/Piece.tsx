// One step by itself, as it looks on the page: a sentence in the person's own typeface with their highlights, a
// heading, a list item with its bullet, or a whole picture, table or piece of code.
import { useLayoutEffect, useRef } from "react";
import type { Place } from "../../lib/search";
import { useReader } from "../reader";
import { copyOf, rangeIn } from "./copy";
import { stepsOf, type Step } from "./steps";

/** `now`: the words being heard or shown at this moment, marked in the text. */
export function Piece({ step, now, className = "" }: { step: Step; now?: Place | null; className?: string }) {
  const { api, list } = useReader(), { stop } = step, box = useRef<HTMLDivElement>(null), from = useRef(0);
  useLayoutEffect(() => {
    if (!api || !box.current) return;
    const copy = copyOf(api, step, stepsOf(api).after(step));
    box.current.replaceChildren(copy.node);
    // Whoever has no finger or wheel to move a wide table with can go to it with Tab, and then use the arrows.
    box.current.querySelectorAll<HTMLElement>(".fw-wide").forEach((el) => { if (el.scrollWidth > el.clientWidth + 1) { el.tabIndex = 0; el.setAttribute("role", "group"); el.setAttribute("aria-label", "Table"); } });
    from.current = copy.from;
  }, [api, step, list]);
  useLayoutEffect(() => {
    const range = now && box.current && typeof Highlight !== "undefined" ? rangeIn(box.current, from.current, now) : null;
    if (!range) return;
    CSS.highlights.set("full-now", new Highlight(range));
    // In a text that scrolls, the marked words stay in view.
    const words = range.getBoundingClientRect(), room = box.current!.closest(".fw-room"), view = room?.getBoundingClientRect();
    if (room && view && (words.top < view.top || words.bottom > view.bottom - words.height)) room.scrollTop += words.top - view.top - words.height;
    return () => { CSS.highlights.delete("full-now"); };
  }, [now?.[0], now?.[1], step, list]); // eslint-disable-line react-hooks/exhaustive-deps
  const heading = stop.kind === "heading";
  return (
    <div className={`fw-piece is-${stop.kind}${stop.quote ? " is-quote" : ""}${stop.cite ? " is-cite" : ""} ${className}`} lang={api?.root.closest("[lang]")?.getAttribute("lang") || undefined} dir={stop.holder.closest("[dir]")?.getAttribute("dir") as "ltr" | "rtl" | undefined ?? "auto"} role={heading ? "heading" : undefined} aria-level={heading ? 2 : undefined}>
      {stop.mark !== null && <span className="fw-bullet">{step.n ? "" : stop.mark}</span>}
      <div className="fw-copy" ref={box} />
    </div>
  );
}
