// A small menu behind a button: arrows move in it, Esc and a press elsewhere close it, and it opens upwards when
// there is no room below.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { focusMenu, menuKeyDown } from "../focusTrap";

export interface Item { label: string; icon?: ReactNode; danger?: boolean; href?: string; run?(): void }

export function Menu({ label, className = "btn ghost sm", children, items }: { label: string; className?: string; children: ReactNode; items: (Item | false | null | undefined)[] }) {
  const [open, setOpen] = useState(false), [up, setUp] = useState(false);
  const box = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) { setUp(false); return; }
    const menu = box.current?.querySelector<HTMLElement>(".menu");
    // The tab bar of a phone lies over the last stretch of the window.
    if (menu && menu.getBoundingClientRect().bottom > window.innerHeight - 90 && button.current!.getBoundingClientRect().top > menu.offsetHeight) setUp(true);
    focusMenu(menu ?? null);
  }, [open]);
  const pick = (i: Item) => { close(); i.run?.(); };
  return (
    <span className="more hl-more" ref={box}>
      <button ref={button} type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>{children}</button>
      {open && (
        <div className={`menu${up ? " up" : ""}`} role="menu" aria-label={label} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } else if (e.key === "Tab") setOpen(false); else menuKeyDown(e); }}>
          {items.filter((i): i is Item => !!i).map((i) => i.href
            ? <a key={i.label} role="menuitem" href={i.href} onClick={() => setOpen(false)}>{i.icon}{i.label}</a>
            : <button key={i.label} type="button" role="menuitem" className={i.danger ? "danger" : undefined} onClick={() => pick(i)}>{i.icon}{i.label}</button>)}
        </div>
      )}
    </span>
  );
}
