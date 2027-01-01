// The Layout sheet (inside the reader): this screen size's layout, presets, panel tabs and bar
// buttons (Move up / Move down, not dragging), and Reset with a 10-second Undo (ReaderScreen shows it).
import { useEffect, useRef } from "react";
import type { Layouts, ScreenLayout, ScreenSize } from "../lib/types";
import {
  BAR_CHOICES, BAR_LABEL, PANEL_CHOICES, PANEL_LABEL, PHONE_BAR_MAX, PRESETS, PRESET_LABEL, SIDE_MAX, SIZE_LABEL, TAB_IDS, TAB_LABEL,
  defaultLayout, defaultLayouts, editLayout, move, presetLayout, toggle,
} from "./layouts";
import { trapTab } from "../ui/focusTrap";
import { Icon } from "./shared";

const ON_OPEN: [ScreenLayout["onOpen"], string][] = [["closed", "Closed"], ["open", "Open"], ["last", "As I left it"]];
const WIDTHS: Record<ScreenSize, [ScreenLayout["textWidth"], string][]> = {
  phone: [["", "As in Aa"], ["wide", "Small"], ["normal", "Medium"], ["narrow", "Large"]],
  middle: [["", "As in Aa"], ["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]],
  wide: [["", "As in Aa"], ["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]],
};

export function LayoutSheet({ open, size, layouts, onLayouts, onClose, toast }: {
  open: boolean;
  size: ScreenSize;
  layouts: Layouts;
  onLayouts(next: Layouts, undo?: string): void;
  onClose(): void;
  toast(m: string): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement;
    const t = setTimeout(() => box.current?.querySelector<HTMLElement>("button, [tabindex]")?.focus(), 40);
    return () => { clearTimeout(t); (back.current as HTMLElement | null)?.focus?.(); };
  }, [open]);
  if (!open) return null;

  const l = layouts[size];
  const set = (patch: Partial<ScreenLayout>) => onLayouts({ ...layouts, [size]: editLayout(l, patch) });
  const tabsHidden = TAB_IDS.filter((t) => !l.tabs.includes(t));
  const barAll = BAR_CHOICES[size];
  const barHidden = barAll.filter((b) => !l.bar.includes(b));

  const seg = <T extends string>(label: string, value: T, options: [T, string][], on: (v: T) => void) => (
    <div className="lay-grp">
      <h3 className="lay-h">{label}</h3>
      <div className="lay-seg" role="group" aria-label={label}>
        {options.map(([v, text]) => <button key={v || "x"} type="button" aria-pressed={value === v} onClick={() => on(v)}>{text}</button>)}
      </div>
    </div>
  );

  return (
    <div className="lay-scrim" role="presentation" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={box}
        className="lay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lay-title"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } else trapTab(box.current, e); }}
      >
        <div className="lay-top">
          <div>
            <h2 id="lay-title" className="lay-title">Layout</h2>
            <p className="lay-sub">{SIZE_LABEL[size]} · saved in this browser</p>
          </div>
          <button type="button" className="kit-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </div>

        <div className="lay-body">
          {seg("Ready-made", l.preset === "custom" ? ("custom" as const) : l.preset, [...PRESETS[size].map((p) => [p, PRESET_LABEL[p]] as [ScreenLayout["preset"], string]), ...(l.preset === "custom" ? [["custom", "Custom"] as [ScreenLayout["preset"], string]] : [])], (p) => {
            if (p === "custom") return;
            onLayouts({ ...layouts, [size]: presetLayout(size, p) }, `${PRESET_LABEL[p]} layout`);
          })}

          {size !== "phone" && seg("Look", l.look, [["auto", "Auto"], ["studio", "Studio"], ["pocket", "Pocket"]], (v) => set({ look: v }))}

          {size !== "phone" && seg("Panel", l.panel, PANEL_CHOICES[size].map((p) => [p, PANEL_LABEL[p]] as [ScreenLayout["panel"], string]), (v) => set({ panel: v }))}
          {size === "phone" && seg("Panel opens at", l.sheet, [["half", "Half height"], ["full", "Full height"]], (v) => set({ sheet: v }))}

          {size === "wide" && (l.panel === "right" || l.panel === "left") && (
            <div className="lay-grp">
              <h3 className="lay-h"><label htmlFor="lay-side">Panel width: {Math.round(l.side * 100)}% of the window</label></h3>
              <input id="lay-side" type="range" min={20} max={SIDE_MAX * 100} step={1} value={Math.round(l.side * 100)} onChange={(e) => set({ side: +e.target.value / 100 })} />
              <p className="lay-hint">If the text would get too narrow, the panel moves below instead.</p>
            </div>
          )}
          {size === "middle" && l.panel === "below" && (
            <div className="lay-grp">
              <h3 className="lay-h"><label htmlFor="lay-below">Panel height: {Math.round(l.below * 100)}% of the window</label></h3>
              <input id="lay-below" type="range" min={25} max={70} step={1} value={Math.round(l.below * 100)} onChange={(e) => set({ below: +e.target.value / 100 })} />
            </div>
          )}

          {size !== "phone" && seg("When an article opens, the panel is", l.onOpen, ON_OPEN, (v) => set({ onOpen: v }))}

          {seg(size === "phone" ? "Text margins" : "Text width", l.textWidth, WIDTHS[size], (v) => set({ textWidth: v }))}

          <div className="lay-grp">
            <h3 className="lay-h">Panel tabs <span className="lay-hint-inline">· the first opens first</span></h3>
            <ul className="lay-list">
              {l.tabs.map((t, i) => (
                <li key={t}>
                  <span className="lay-name">{TAB_LABEL[t]}{i === 0 && <span className="lay-badge">opens first</span>}</span>
                  <button type="button" className="kit-btn" aria-label={`Move ${TAB_LABEL[t]} up`} disabled={i === 0} onClick={() => set({ tabs: move(l.tabs, t, -1) })}><Icon name="up" /></button>
                  <button type="button" className="kit-btn" aria-label={`Move ${TAB_LABEL[t]} down`} disabled={i === l.tabs.length - 1} onClick={() => set({ tabs: move(l.tabs, t, 1) })}><Icon name="down" /></button>
                  <button type="button" className="kit-btn" onClick={() => { const r = toggle(l.tabs, t, TAB_IDS, { min: 1 }); if (r.error) toast(r.error); else set({ tabs: r.list }); }}>Hide</button>
                </li>
              ))}
              {tabsHidden.map((t) => (
                <li key={t} className="is-hidden">
                  <span className="lay-name">{TAB_LABEL[t]} <span className="lay-hint-inline">hidden · still in the panel’s ⋯ menu</span></span>
                  <button type="button" className="kit-btn" onClick={() => set({ tabs: toggle(l.tabs, t, TAB_IDS).list })}>Show</button>
                </li>
              ))}
            </ul>
          </div>

          <div className="lay-grp">
            <h3 className="lay-h">{size === "phone" ? `Bottom buttons (up to ${PHONE_BAR_MAX})` : "Top strip buttons"}</h3>
            <ul className="lay-list">
              {l.bar.map((b, i) => (
                <li key={b}>
                  <span className="lay-name">{BAR_LABEL[b]}</span>
                  <button type="button" className="kit-btn" aria-label={`Move ${BAR_LABEL[b]} up`} disabled={i === 0} onClick={() => set({ bar: move(l.bar, b, -1) })}><Icon name="up" /></button>
                  <button type="button" className="kit-btn" aria-label={`Move ${BAR_LABEL[b]} down`} disabled={i === l.bar.length - 1} onClick={() => set({ bar: move(l.bar, b, 1) })}><Icon name="down" /></button>
                  <button type="button" className="kit-btn" onClick={() => set({ bar: toggle(l.bar, b, barAll).list })}>Hide</button>
                </li>
              ))}
              {barHidden.map((b) => (
                <li key={b} className="is-hidden">
                  <span className="lay-name">{BAR_LABEL[b]} <span className="lay-hint-inline">hidden</span></span>
                  <button type="button" className="kit-btn" onClick={() => { const r = toggle(l.bar, b, barAll, { max: size === "phone" ? PHONE_BAR_MAX : undefined }); if (r.error) toast(r.error); else set({ bar: r.list }); }}>Show</button>
                </li>
              ))}
            </ul>
            <p className="lay-hint">{size === "phone" ? "Anything hidden stays in the ⋯ menu at the top." : "The panel button, Aa and the ⋯ menu always stay."}</p>
          </div>

          <div className="lay-grp lay-switches">
            <Switch label="Hide the bars while scrolling down" on={l.hideBars} set={(v) => set({ hideBars: v })} />
            {size === "wide" && <Switch label="Contents beside the text (in a large window)" on={l.contents} set={(v) => set({ contents: v })} />}
            {size === "wide" && <Switch label="Highlights map" on={l.minimap} set={(v) => set({ minimap: v })} />}
          </div>

          <div className="lay-grp lay-reset">
            <button type="button" className="kit-btn" onClick={() => onLayouts({ ...layouts, [size]: defaultLayout(size) }, "This screen size was reset")}>Reset this screen size</button>
            <button type="button" className="kit-btn" onClick={() => onLayouts(defaultLayouts(), "All layouts were reset")}>Reset all</button>
          </div>
          <p className="lay-hint">Each screen size keeps its own layout in this browser. Whether the panel is open right now is kept for this screen only.</p>
        </div>
      </div>
    </div>
  );
}

function Switch({ label, on, set }: { label: string; on: boolean; set(v: boolean): void }) {
  return (
    <div className="lay-switch">
      <span>{label}</span>
      <button type="button" className="lay-toggle" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} />
    </div>
  );
}
