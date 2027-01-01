// "Jump to…": type a few letters, press Enter. The list belongs to the field (a combobox), so the arrow keys move
// through it while you type and a screen reader hears each place.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { findLately, findNames, holdSearch, type Names } from "../../lib/find";
import { trapTab } from "../focusTrap";
import { Icon } from "../icons";
import { navigate, parseHash } from "../router";
import { linkTo } from "./address";
import { Marked } from "./bits";
import { jumps, placesOf, type Jump, type Places } from "./jump";
import { isJumpKey } from "./QuickKey";
import "./quick.css";

const NONE: Places = { recent: [], all: [] };

export default function QuickSwitch({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState(""), [places, setPlaces] = useState<Places | null>(null), [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const letGo = holdSearch(false), { name, id } = parseHash(location.hash), here = name === "notes" ? "" : id;
    let open = true;
    const show = (names: Names) => { if (open) setPlaces(placesOf(names, here)); };
    const first = findLately().then((items) => show({ items, notes: [], folders: [] }), () => {});
    findNames().then((names) => first.then(() => show(names)), () => { if (open) setPlaces((some) => some ?? NONE); });
    return () => { open = false; letGo(); };
  }, []);
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    field.current!.focus();
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);

  const words = q.trim(), { recent, screens, found } = useMemo(() => jumps(words, places), [words, places]);
  const everywhere: Jump[] = words ? [{ href: linkTo({ q: words }), icon: "search", name: [{ text: `Search everywhere for “${words}”`, mark: false }], about: "" }] : [];
  // Until the names are here there is nothing to choose from, unless a word fits a screen.
  const rows = words || places ? [...recent, ...screens, ...found, ...everywhere] : [], active = Math.min(at, rows.length - 1);
  useEffect(() => { document.getElementById(`qs-${active}`)?.scrollIntoView?.({ block: "nearest" }); }, [active]);

  const key = (e: KeyboardEvent) => {
    e.stopPropagation(); // the page behind has keys of its own
    if (e.nativeEvent.isComposing) return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (e.key === "Escape" || isJumpKey(e)) { e.preventDefault(); onClose(); }
    else if (step && rows.length) { e.preventDefault(); setAt((active + step + rows.length) % rows.length); }
    else if (e.key === "Enter" && e.target === field.current) { e.preventDefault(); if (rows[active]) { onClose(); navigate(rows[active].href); } }
    else trapTab(box.current, e);
  };
  const row = (jump: Jump) => {
    const i = rows.indexOf(jump);
    return (
      <a key={i} id={`qs-${i}`} className="qs-row" role="option" aria-selected={i === active} tabIndex={-1} href={jump.href} onClick={onClose} onMouseMove={() => setAt(i)}>
        <Icon name={jump.icon} /><span className="qs-name" dir="auto"><Marked pieces={jump.name} /></span>{jump.about && <small dir="auto">{jump.about}</small>}{i === active && <kbd aria-hidden="true">↵</kbd>}
      </a>
    );
  };
  return (
    <div className="qs-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="qs" role="dialog" aria-modal="true" aria-label="Jump to" ref={box} onKeyDown={key}>
        <div className="qs-field">
          <Icon name="search" />
          <input ref={field} type="text" role="combobox" aria-label="Jump to" aria-expanded={rows.length > 0} aria-controls="qs-list" aria-autocomplete="list" aria-activedescendant={rows.length ? `qs-${active}` : undefined}
            value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Jump to an item, note or screen" enterKeyHint="go" autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <button type="button" aria-label="Close" title="Close" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="qs-list" id="qs-list" role="listbox" aria-label="Places">
          {rows.length > 0 && (words ? <>{found.map(row)}{everywhere.map(row)}</> : <>
            {recent.length > 0 && <Part title="Opened last">{recent.map(row)}</Part>}
            <Part title="Go to">{screens.map(row)}</Part>
          </>)}
        </div>
      </div>
    </div>
  );
}
function Part({ title, children }: { title: string; children: ReactNode }) {
  return <div role="group" aria-label={title}><div className="qs-part" aria-hidden="true">{title}</div>{children}</div>;
}
