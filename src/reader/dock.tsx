// The place for small bars at the bottom of the page (the guide's arrows, a running session, "just for now", an
// offer). They stack in one column above the phone's own bar, in a fixed order, so no two parts ever cover each
// other. Offers wait their turn: only one is shown at a time.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useReader } from "./reader";
import { Icon } from "./shared";
import "./sheet.css";

const Host = createContext<HTMLElement | null>(null);
/** What the reading screen itself has to say (an undo, a place from another device): offered here like anything else. */
export const Notices = createContext<readonly Offer[]>([]);
/** From the top of the column down: the guide stays closest to the thumb. */
export type DockPlace = "offer" | "back" | "voice" | "visit" | "session" | "guide";
const ORDER: Record<DockPlace, number> = { offer: 1, back: 2, voice: 3, visit: 4, session: 5, guide: 6 };

export function Dock({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const { look } = useReader();
  // On phones the column sits on top of the bar with Listen, Ask and the player, however tall that is now. (Noted on
  // the column itself: a variable on the whole page makes a long book work out all its styles again.)
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".rd-pocket .dock");
    if (!host || !bar || typeof ResizeObserver === "undefined") return;
    const measure = () => host.style.setProperty("--rx-dock", `${bar.offsetHeight + 2}px`);
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    measure();
    return () => { ro.disconnect(); host.style.removeProperty("--rx-dock"); };
  }, [look, host]);
  return (
    <Host.Provider value={host}>
      {children}
      <Offers />
      <FromOutside />
      <div className="rx-dock" ref={setHost} />
    </Host.Provider>
  );
}

/** Puts its children in the column. */
export function InDock({ place, children }: { place: DockPlace; children: ReactNode }) {
  const host = useContext(Host);
  return host ? createPortal(<div className="rx-dock-item" style={{ order: ORDER[place] }}>{children}</div>, host) : null;
}

/** Something offered while reading ("You're at a good place to stop"). Same id: replaces the earlier one. */
export interface Offer {
  id: string;
  text: ReactNode;
  /** A quieter second line. */
  detail?: ReactNode;
  icon?: string;
  /** At most two; the first is the main one. Pressing one takes the offer away. */
  actions: { label: string; run(): void }[];
  /** Higher ones are shown first (0 when left out). */
  priority?: number;
  /** Goes away by itself after this long (not while it is being pointed at). Without it, it stays until answered. */
  seconds?: number;
  /** × was pressed, or its time ran out. */
  onDismiss?(): void;
  /** What the × is called, when "Not now" doesn't say it. */
  no?: string;
}

/** Puts the screen's own messages among the offers, and takes back those it no longer has. */
function FromOutside() {
  const notices = useContext(Notices), { offer, withdraw } = useReader(), up = useRef<string[]>([]);
  useEffect(() => {
    up.current.filter((id) => !notices.some((n) => n.id === id)).forEach(withdraw);
    notices.forEach(offer);
    up.current = notices.map((n) => n.id);
  }, [notices, offer, withdraw]);
  return null;
}

function Offers() {
  const { offers, withdraw, sheet } = useReader();
  const best = offers.reduce<Offer | null>((a, b) => (!a || (b.priority ?? 0) > (a.priority ?? 0) ? b : a), null);
  const [held, setHeld] = useState(false);
  useEffect(() => { setHeld(false); }, [best]);
  useEffect(() => {
    if (!best?.seconds || held || sheet) return;
    const t = setTimeout(() => { withdraw(best.id); best.onDismiss?.(); }, best.seconds * 1000);
    return () => clearTimeout(t);
  }, [best, held, sheet, withdraw]);
  if (!best || sheet) return null;
  return (
    <InDock place="offer">
      <div className="rx-offer" role="status" key={best.id} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
        {best.icon && <Icon name={best.icon} />}
        <span className="rx-words"><b>{best.text}</b>{best.detail && <small>{best.detail}</small>}</span>
        <span className="rx-offer-acts">
          {best.actions.slice(0, 2).map((a, i) => <button key={a.label} type="button" className={i ? "" : "is-main"} onClick={() => { withdraw(best.id); a.run(); }}>{a.label}</button>)}
          <button type="button" className="rx-offer-x" aria-label={best.no ?? "Not now"} onClick={() => { withdraw(best.id); best.onDismiss?.(); }}><Icon name="x" /></button>
        </span>
      </div>
    </InDock>
  );
}
