// Search, the kinds in words, and behind "More filters" everything else. What is chosen lives in the address.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Folder } from "../../lib/types";
import { Icon } from "../icons";
import { cardColor } from "../quoteCard";
import { NO_FILTERS, moreOn, type Filters, type GroupBy, type Kind, type When } from "./model";

export interface Choices {
  kinds: Kind[];
  items: { id: string; title: string; n: number }[];
  folders: Pick<Folder, "id" | "name">[];
  tags: string[];
}

/** The search field answers at once; the address follows a moment later. */
function Search({ value, onChange }: { value: string; onChange(q: string): void }) {
  const [typed, set] = useState(value), sent = useRef(value), latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => { if (value !== sent.current) { sent.current = value; set(value); } }, [value]);
  useEffect(() => {
    if (typed === sent.current) return;
    const t = setTimeout(() => { sent.current = typed; latest.current(typed); }, 200);
    return () => clearTimeout(t);
  }, [typed]);
  return (
    <label className="search">
      <Icon name="search" />
      <input type="search" value={typed} onChange={(e) => set(e.target.value)} placeholder="Search your highlights" aria-label="Search your highlights" />
    </label>
  );
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange(v: string): void; children: ReactNode }) {
  return <label className="field">{label}<select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>;
}

export function FilterBar({ f, set, choices, onTags }: { f: Filters; set(patch: Partial<Filters>): void; choices: Choices; onTags(): void }) {
  const [open, setOpen] = useState(() => moreOn(f) > 0), on = moreOn(f);
  const { kinds, items, folders, tags } = choices;
  return (
    <div className="hl-filters">
      <Search value={f.q} onChange={(q) => set({ q })} />
      <div className="hl-colors" role="group" aria-label="Show">
        <button type="button" className="chip" aria-pressed={!f.kind} onClick={() => set({ kind: "" })}>Everything</button>
        {kinds.map((k) => (
          <button key={k.key} type="button" className="chip" aria-pressed={f.kind === k.key} onClick={() => set({ kind: f.kind === k.key ? "" : k.key })}>
            <i style={{ background: cardColor(k.color) }} aria-hidden="true" />{k.label}
          </button>
        ))}
        <button type="button" className="chip hl-morefilters" aria-expanded={open} aria-controls="hl-more" onClick={() => setOpen(!open)}>
          <Icon name="filter" />More filters{on ? ` (${on})` : ""}
        </button>
      </div>
      {open && (
        <div className="hl-morepanel" id="hl-more">
          <Select label="From" value={f.doc} onChange={(doc) => set({ doc })}>
            <option value="">All items</option>
            {items.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.n})</option>)}
          </Select>
          {folders.length > 0 && (
            <Select label="Folder" value={f.folder} onChange={(folder) => set({ folder })}>
              <option value="">Any folder</option>
              {folders.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          )}
          {tags.length > 0 && (
            <Select label="Tag" value={tags.find((t) => t.toLowerCase() === f.tag.toLowerCase()) ?? f.tag} onChange={(tag) => set({ tag })}>
              <option value="">Any tag</option>
              {tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          )}
          <Select label="Marked" value={f.when} onChange={(when) => set({ when: when as When })}>
            <option value="">Any time</option>
            <option value="week">This week</option>
            <option value="month">This month</option>
            <option value="range">Between two days</option>
          </Select>
          {f.when === "range" && (
            <>
              <label className="field">From day<input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
              <label className="field">To day<input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
            </>
          )}
          <Select label="Group by" value={f.by} onChange={(by) => set({ by: by as GroupBy })}>
            <option value="date">Date</option>
            <option value="item">Item</option>
            <option value="tag">Tag</option>
          </Select>
          <div className="hl-ticks">
            <label><input type="checkbox" checked={f.note} onChange={(e) => set({ note: e.target.checked })} />With a note</label>
            <label><input type="checkbox" checked={f.nocard} onChange={(e) => set({ nocard: e.target.checked })} />Without a flashcard</label>
          </div>
          <div className="hl-moreacts">
            {tags.length > 0 && <button type="button" className="btn ghost sm" onClick={onTags}><Icon name="tag" />Rename or remove tags</button>}
            {on > 0 && <button type="button" className="btn ghost sm" onClick={() => set({ ...NO_FILTERS, q: f.q, kind: f.kind, by: f.by })}>Clear these filters</button>}
          </div>
        </div>
      )}
    </div>
  );
}
