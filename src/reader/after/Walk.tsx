// Going through highlights one after another with the text in view: "Go through them" and "Clear these up" in the
// Highlights tab start it. A small bar at the foot of the page leads on, so it works where the panel covers the page.
import { passageWords } from "../../lib/highlightWords";
import { useEffect, useRef, useState } from "react";
import { labelOf, plainColor } from "../../lib/meanings";
import type { Highlight as Mark } from "../../lib/types";
import { InDock } from "../dock";
import { short, type KitApi } from "../kit";
import { useKitEvent, useReader, useReaderEvent } from "../reader";
import { Icon } from "../shared";

interface Round { ids: string[]; at: number; clear?: boolean }

/** The one that is being looked at stays underlined: the flash when it comes into view is soon gone. */
function useUnderlined(api: KitApi | null, id: string | undefined, list: Mark[]): void {
  useEffect(() => {
    const marks = typeof CSS === "undefined" ? undefined : CSS.highlights, at = id && api?.get(id)?._pos, range = at && api.rangeAt(at[0], at[1]);
    if (!marks || !range) return;
    const mark = new Highlight(range);
    mark.priority = 1;
    marks.set("after-here", mark);
    return () => { marks.delete("after-here"); };
  }, [api, id, list]);
}

export function Walk() {
  const r = useReader(), { api } = r, [round, setRound] = useState<Round | null>(null), next = useRef<HTMLButtonElement>(null), from = useRef<Element | null>(null);
  useUnderlined(api, round?.ids[round.at], r.list);
  const go = (to: Round) => {
    setRound(to);
    api?.scrollTo(to.ids[to.at]);
    const pos = to.clear && api?.get(to.ids[to.at])?._pos;
    if (pos) r.run("explain", { offset: pos[0], end: pos[1] });
  };
  const [starts, setStarts] = useState(0);
  useReaderEvent("walk", (to) => { if (to.ids.length) { from.current = document.activeElement; go(to); setStarts((n) => n + 1); } });
  useEffect(() => { if (starts) next.current?.focus({ preventScroll: true }); }, [starts]);
  // One that was removed meanwhile is left out.
  useKitEvent("list", (list) => setRound((x) => {
    const ids = x?.ids.filter((id) => list.some((h) => h.id === id));
    return !x || ids!.length === x.ids.length ? x : ids!.length ? { ...x, ids: ids!, at: Math.min(x.at, ids!.length - 1) } : null;
  }));
  if (!round || !api) return null;

  const { ids, at, clear } = round, h = r.list.find((x) => x.id === ids[at]), last = at === ids.length - 1;
  /** Back to the button that started it, if that is still there. */
  const stop = () => { setRound(null); if (from.current instanceof HTMLElement && from.current.isConnected) from.current.focus({ preventScroll: true }); };
  const step = (by: number) => { if (ids[at + by]) go({ ...round, at: at + by }); };
  /** It isn't confusing any more. The highlight has done its work and goes; one with a note or tags stays, as a plain one. */
  const cleared = () => {
    if (!h) return;
    const rest = ids.filter((id) => id !== h.id), { colors, meanings } = r.settings, plain = h.note || h.tags?.length ? plainColor(meanings, colors) : undefined;
    if (plain) api.update(h.id, { color: plain }); else api.remove(h.id);
    const undo = { label: "Undo", run: () => { if (plain) api.update(h.id, { color: h.color }); else api.putBack(h); setRound(round); } };
    r.toast(plain ? `Cleared up. Its ${h.note ? "note is" : "tags are"} kept` : "Cleared up, so the highlight is gone", false, undo);
    if (rest.length) go({ ids: rest, at: Math.min(at, rest.length - 1), clear }); else stop();
  };
  const keys = (e: React.KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by && e.key !== "Escape") return;
    e.preventDefault(); e.stopPropagation();
    if (by) step(by); else stop();
  };
  return (
    <InDock place="session">
      <div className="rx-bar hl-walk" role="group" aria-label={clear ? "Clear up what was confusing" : "Go through your highlights"} onKeyDown={keys}>
        <button type="button" aria-label="Previous one" aria-disabled={!at} onClick={() => step(-1)}><Icon name="back" /></button>
        <span className="rx-say" role="status">{!clear && h && <b>{labelOf(h.color, r.settings.meanings)} </b>}{at + 1} of {ids.length}{h && <span className="hl-heard">: {short(passageWords(h), 300)}{h.note && `. Your note: ${h.note}`}</span>}</span>
        {clear && <button type="button" onClick={cleared}>It’s clear now</button>}
        <button type="button" ref={next} aria-label={last ? undefined : "Next one"} onClick={() => (last ? stop() : step(1))}>{last ? "Done" : <Icon name="back" className="is-next" />}</button>
        {!last && <button type="button" aria-label="Stop" onClick={stop}><Icon name="x" /></button>}
      </div>
    </InDock>
  );
}
