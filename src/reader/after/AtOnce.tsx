// "Highlight as soon as you select" (Settings → Reading, off to begin with): letting go after selecting a few words
// highlights them in the colour used last, and a small bar changes or undoes it. A single word is left alone (it is
// usually being looked up), and so is a selection that is still being dragged.
import { useEffect, useRef, useState } from "react";
import { labelOf, shortLabelOf } from "../../lib/meanings";
import { canonColor } from "../../lib/palette";
import { words } from "../../lib/sentences";
import { prefs } from "../../ui/prefs";
import { InDock } from "../dock";
import { useKitEvent, useReader } from "../reader";
import { Icon } from "../shared";

const LAST = "reader:last-color";
/** How long a selection made with a finger or the keyboard has to stay still (ms): its handles may still move. */
export const STILL = 1100;
/** How long the bar stays when nobody is using it. */
const STAYS = 8000;

export function AtOnce() {
  const r = useReader(), { api } = r, on = !!r.settings.atOnce;
  const [made, setMade] = useState<string | null>(null), [open, setOpen] = useState(false), [held, setHeld] = useState(false);
  const latest = useRef(r);
  latest.current = r;
  // The colour used last, however it was used, is the one the next selection gets.
  useKitEvent("op", ({ type, highlight, by }) => { if (by === "you" && type !== "remove") prefs.set(LAST, highlight.color); });

  useEffect(() => {
    if (!on || !api) return;
    let timer: ReturnType<typeof setTimeout> | undefined, down = false, released = "";
    const mark = () => {
      const now = latest.current, sel = window.getSelection();
      // A sheet or window is over the text, or the toolbar's second row is open: something else is being chosen.
      if (now.sheet || !sel || sel.isCollapsed || !sel.rangeCount || document.querySelector('.kit-toolbar [data-act="more"][aria-expanded="true"]')) return;
      const range = sel.getRangeAt(0);
      if (!api.root.contains(range.startContainer) || !api.root.contains(range.endContainer)) return;
      const anchor = api.anchorFrom(range);
      if (!anchor || words(anchor.text, api.root.lang || now.doc.lang).length < 2) return;
      if (now.list.some((h) => h.start < anchor.end && h.end > anchor.start)) return;
      const last = prefs.get(LAST), colors = now.settings.colors.map(canonColor);
      const h = api.add(anchor, { color: last && colors.includes(last) ? last : colors[0] });
      sel.removeAllRanges();
      api.hideToolbar();
      setOpen(false);
      setMade(h.id);
    };
    const wait = (ms: number) => { clearTimeout(timer); timer = setTimeout(mark, ms); };
    const now = () => window.getSelection()?.toString() ?? "";
    const onDown = () => { down = true; released = ""; clearTimeout(timer); };
    const onUp = (e: Event) => {
      down = false;
      // With a mouse, letting go is the end of it. A finger or pen may go on to move the handles.
      if ((e.target as Element | null)?.closest?.(".kit-toolbar, .kit-pop")) return;
      const mouse = (e as PointerEvent).pointerType === "mouse";
      released = mouse ? now() : "";
      wait(mouse ? 0 : STILL);
    };
    const onCancel = () => { down = false; wait(STILL); };
    // A browser may say the selection changed a moment after the mouse was let go: that is not a new one.
    const onSelect = () => { if (released && now() === released) return; released = ""; clearTimeout(timer); if (!down) wait(STILL); };
    const events = [["pointerdown", onDown], ["pointerup", onUp], ["pointercancel", onCancel], ["touchend", onCancel], ["selectionchange", onSelect]] as const;
    events.forEach(([name, fn]) => document.addEventListener(name, fn));
    return () => { clearTimeout(timer); events.forEach(([name, fn]) => document.removeEventListener(name, fn)); };
  }, [on, api]);

  const h = made ? r.list.find((x) => x.id === made) : undefined;
  useEffect(() => {
    if (!made || open || held) return;
    const t = setTimeout(() => setMade(null), STAYS);
    return () => clearTimeout(t);
  }, [made, open, held]);
  if (!api || !h || r.sheet) return null;
  const { meanings, colors } = r.settings;
  const close = () => { setMade(null); setOpen(false); setHeld(false); };
  return (
    <InDock place="back">
      <div className={`rx-bar af-atonce${open ? " is-open" : ""}`} role="group" aria-label="The highlight just made"
        onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
        {open ? (
          <>
            {colors.map((c) => (
              <button key={c} type="button" aria-pressed={canonColor(h.color) === canonColor(c)} title={labelOf(c, meanings)}
                onClick={() => { api.update(h.id, { color: canonColor(c) }); setOpen(false); }}>
                <i style={{ background: `var(--sw-${canonColor(c)})` }} aria-hidden="true" />{shortLabelOf(c, meanings)}
              </button>
            ))}
            <button type="button" onClick={() => { close(); api.openHighlight(h.id); }}><Icon name="note" />Note</button>
          </>
        ) : (
          <>
            <span className="rx-say" role="status"><i style={{ background: `var(--sw-${canonColor(h.color)})` }} aria-hidden="true" />{labelOf(h.color, meanings)}</span>
            <button type="button" onClick={() => setOpen(true)}>Change</button>
            <button type="button" onClick={() => { close(); api.remove(h.id); }}>Undo</button>
          </>
        )}
        <button type="button" aria-label="Close" onClick={close}><Icon name="x" /></button>
      </div>
    </InDock>
  );
}
