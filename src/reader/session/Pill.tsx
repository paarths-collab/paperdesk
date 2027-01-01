// A running session on screen: how many minutes are left, and nothing that ticks. Pressing it shows what can be done.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { trapTab } from "../../ui/focusTrap";
import { InDock } from "../dock";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { runSaid, type Run } from "./run";
import type { Sitting } from "./makeSitting";

/** The three things to do with a running session, as buttons for the little bar and for the sheet. `then` runs once one was chosen. */
export function RunActions({ run, sitting, className, short = false, then }: { run: Run; sitting: Sitting; className?: string; short?: boolean; then?(): void }) {
  const paused = run.phase === "paused", choose = (fn: () => void) => () => { fn(); then?.(); };
  return (
    <>
      {run.phase !== "over" && <button type="button" className={className} onClick={choose(paused ? sitting.goOn : sitting.pause)}>{paused ? "Go on" : "Pause"}</button>}
      <button type="button" className={className} aria-label="5 more minutes" onClick={choose(() => sitting.more(5))}>{short ? "5 more" : "5 more minutes"}</button>
      <button type="button" className={className} onClick={choose(() => sitting.finish())}>End now</button>
    </>
  );
}

export function Pill({ run, sitting }: { run: Run; sitting: Sitting }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  const said = runSaid(run), fold = () => { setOpen(false); box.current?.querySelector("button")?.focus(); };
  // It folds up again once something was chosen, and on a press anywhere else.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  return (
    <InDock place="session">
      <div
        ref={box} className={`rx-bar sn-pill${open ? " is-open" : ""}`} role="group" aria-label="Short session"
        onKeyDown={(e) => { if (open && e.key === "Escape") { e.stopPropagation(); fold(); } }}
      >
        <button type="button" className="sn-left" aria-expanded={open} aria-label={`Short session: ${said}`} onClick={() => setOpen(!open)}><Icon name={run.phase === "paused" ? "pause" : "clock"} />{said}</button>
        {open && <span className="sn-do"><RunActions run={run} sitting={sitting} short then={fold} /></span>}
      </div>
    </InDock>
  );
}

/** One sentence at a time and speed reading cover the page, and with it the offers at the bottom: there the offer to stop is shown in the window itself. */
export function StopInWindow() {
  const { offers, window: view, sheet, withdraw } = useReader(), [host, setHost] = useState<HTMLElement | null>(null);
  const offer = offers.find((o) => o.id === "stop"), reading = view === "sentence" || view === "speed", shown = !!offer && reading && sheet === view;
  useEffect(() => { setHost(shown ? document.querySelector<HTMLElement>(".rx-full") : null); }, [shown]);
  if (!shown || !host) return null;
  const answer = (run?: () => void) => { withdraw(offer.id); run?.(); };
  return createPortal(
    <div className="rx-offer sn-stop" role="status" onKeyDown={(e) => { e.stopPropagation(); trapTab(host, e); if (e.key === "Escape") answer(offer.onDismiss); }}>
      <Icon name="clock" />
      <span className="rx-words"><b>{offer.text}</b></span>
      <span className="rx-offer-acts">
        {offer.actions.map((a, i) => <button key={a.label} type="button" className={i ? "" : "is-main"} onClick={() => answer(a.run)}>{a.label}</button>)}
        <button type="button" className="rx-offer-x" aria-label="Not now" onClick={() => answer(offer.onDismiss)}><Icon name="x" /></button>
      </span>
    </div>,
    host,
  );
}
