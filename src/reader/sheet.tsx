// The reader's sheets, full-screen views and small controls, so every part looks and behaves the same: a sheet
// from the bottom on phones, a card beside the rail (or in the middle) on bigger screens. Which one is open is
// reader.sheet (a view over the whole window: reader.window). Styles: sheet.css.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { trapTab } from "../ui/focusTrap";
import { useReader, type SheetId, type WindowId } from "./reader";
import { Icon } from "./shared";
import "./sheet.css";

/** Focus goes in when it opens and back to where it was when it closes. */
export function useFocusInside(open: boolean, first?: string) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      if (box.current?.contains(document.activeElement)) return;
      (box.current?.querySelector<HTMLElement>(first || "[data-first]") ?? box.current)?.focus({ preventScroll: true });
    }, 30);
    return () => { clearTimeout(t); if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, [open, first]);
  return box;
}

export interface SheetProps {
  id: SheetId;
  title: string;
  /** One quiet line under the title. */
  lead?: ReactNode;
  /** "side" leaves the text in view (for things that change how it looks), "middle" covers it a little. */
  at?: "side" | "middle";
  /** Stays in place below the scrolling part: the main button. */
  footer?: ReactNode;
  className?: string;
  /** Runs when it is closed by the person (×, Esc, a press outside), before it goes. */
  onClose?(): void;
  /** For a sheet that holds typed words: asked by every way of closing it; false keeps it open. */
  mayClose?(): boolean;
  children: ReactNode;
}

/** Shown while reader.sheet is its id. The element that should get focus first can say data-first. */
export function Sheet({ id, title, lead, at = "middle", footer, className = "", onClose, mayClose, children }: SheetProps) {
  const { sheet, setSheet } = useReader();
  const open = sheet === id, box = useFocusInside(open), name = useId();
  const close = () => { if (mayClose && !mayClose()) return; onClose?.(); setSheet(null); };
  // With words to lose, keys are heard here even when the focus has slipped out of the sheet (a pressed button that goes
  // away leaves it on the page): Esc still asks, and no other key reaches the reader, whose shortcuts would put another
  // sheet in this one's place unasked. Tab is left to the browser, and so are its own shortcuts.
  const escape = useRef(close), guarded = open && !!mayClose;
  escape.current = close;
  useEffect(() => {
    if (!guarded) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === "Tab" || box.current?.contains(e.target as Node)) return;
      e.stopPropagation(); // without preventDefault the browser still does its part: reload, zoom, pressing a button
      if (e.key === "Escape") { e.preventDefault(); escape.current(); }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [guarded, box]);
  if (!open) return null;
  return (
    <div className={`rx-scrim at-${at}`} role="presentation" onPointerDown={(e) => {
      if (e.target !== e.currentTarget) return;
      if (mayClose) e.preventDefault(); // the focus stays in the field when the answer is no
      close();
    }}>
      <div
        ref={box} className={`rx-sheet ${className}`} role="dialog" aria-modal="true" aria-labelledby={name} tabIndex={-1}
        // The page behind it doesn't hear keys: J must not scroll it, H must not highlight.
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); close(); } else trapTab(box.current, e); }}
      >
        <div className="rx-top">
          <div><h2 id={name}>{title}</h2>{lead && <p>{lead}</p>}</div>
          <button type="button" className="rx-x" aria-label="Close" onClick={close}><Icon name="x" /></button>
        </div>
        <div className="rx-body">{children}</div>
        {footer && <footer className="rx-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/** A view over the whole window (one sentence at a time, speed reading, questions). It stays while a sheet lies over
 *  it. `onKey` gets every key first; return true when it was used. */
export function Full({ id, title, tools, className = "", onClose, onKey, children }: {
  id: WindowId; title: string; tools?: ReactNode; className?: string; onClose?(): void; onKey?(e: React.KeyboardEvent): boolean | void; children: ReactNode;
}) {
  const { window: current, setSheet } = useReader();
  const open = current === id, box = useFocusInside(open);
  if (!open) return null;
  const close = () => { onClose?.(); setSheet(null); };
  return (
    <div
      ref={box} className={`rx-full ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (onKey?.(e)) e.preventDefault();
        else if (e.key === "Escape") close(); else trapTab(box.current, e);
      }}
    >
      <div className="rx-full-top">
        <span className="rx-full-title">{title}</span>
        {tools}
        <button type="button" className="rx-x" aria-label={`Close ${title.toLowerCase()}`} onClick={close}><Icon name="x" /></button>
      </div>
      {children}
    </div>
  );
}

// ── Controls ──

/** A heading inside a sheet, for a few settings that belong together. */
export function Group({ title, about, children }: { title?: string; about?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="rx-group" aria-labelledby={title ? id : undefined}>
      {title && <h3 id={id}>{title}</h3>}
      {about && <p className="rx-about">{about}</p>}
      {children}
    </section>
  );
}

/** Something that is on or off. The whole row can be pressed. */
export function Toggle({ name, about, icon, on, onChange }: { name: string; about?: ReactNode; icon?: string; on: boolean; onChange(v: boolean): void }) {
  return (
    <button type="button" className="rx-row rx-toggle" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      {icon && <Icon name={icon} />}
      <span className="rx-words"><b>{name}</b>{about && <small>{about}</small>}</span>
      <span className="rx-switch" aria-hidden="true" />
    </button>
  );
}

/** A label with its control. */
export function Row({ name, about, children }: { name: string; about?: ReactNode; children: ReactNode }) {
  return <div className="rx-row"><span className="rx-words"><b>{name}</b>{about && <small>{about}</small>}</span>{children}</div>;
}

/** A few choices side by side, one of them picked. */
export function Seg<T extends string | number>({ name, value, options, onPick }: { name: string; value: T; options: readonly (readonly [T, string])[]; onPick(v: NoInfer<T>): void }) {
  return (
    <div className="rx-seg" role="group" aria-label={name}>
      {options.map(([v, label]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(v)}>{label}</button>)}
    </div>
  );
}

/** A slider with its value beside its name. */
export function Slide({ name, value, min, max, step = 1, show, onChange }: { name: string; value: number; min: number; max: number; step?: number; show?(v: number): string; onChange(v: number): void }) {
  const id = useId(), text = show ? show(value) : String(value);
  return (
    <div className="rx-row rx-slide">
      <label htmlFor={id}><b>{name}</b><span>{text}</span></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} onChange={(e) => onChange(+e.target.value)} />
    </div>
  );
}

/** A large choice: a picture or emoji, its name, and what it does. */
export function Tile({ icon, emoji, name, note, on, onPick, first }: { icon?: string; emoji?: string; name: string; note?: ReactNode; on?: boolean; onPick(): void; first?: boolean }) {
  return (
    <button type="button" className="rx-tile" aria-pressed={on} data-first={first || undefined} onClick={onPick}>
      {emoji ? <span className="rx-emoji" aria-hidden="true">{emoji}</span> : icon ? <Icon name={icon} /> : null}
      <span className="rx-words"><b>{name}</b>{note && <small>{note}</small>}</span>
    </button>
  );
}
