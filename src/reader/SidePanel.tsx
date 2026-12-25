// The side panel's tabs: Notepad · Highlights · Ask AI · Search (and Charts once a table is charted).
// Every tab keeps its place while you switch (they stay mounted, hidden), each scrolls in its own box,
// and the tab row works with the arrow keys and screen readers.
import { useRef, useState, type ReactNode, type Ref } from "react";
import type { Doc, Highlight, PanelTabId } from "../lib/types";
import { barChart, short, type ArticleMeta, type KitApi, type TableData } from "./kit";
import { Icon } from "./shared";
import { focusMenu, menuKeyDown } from "../ui/focusTrap";
import { TAB_IDS, TAB_LABEL } from "./layouts";
import { NotepadTab, clipMarkdown, type NotepadApi } from "./NotepadTab";
import { AskTab, type AskRequest, type Passage } from "./AskTab";
import { SearchTab, type SearchApi } from "./SearchTab";

export type TabId = PanelTabId | "chart";

export interface ChartItem {
  id: number;
  data: TableData;
  table: HTMLTableElement;
  section: string;
}

interface Props {
  api: KitApi | null;
  doc: Doc;
  highlights: Highlight[];
  quoted: Set<string>;
  tabs: TabId[];
  tab: TabId;
  onTab(tab: TabId): void;
  onClose?(): void;
  /** Before jumping to a passage (a panel covering the text gets out of the way). */
  onJump(): void;
  onLayout(): void;
  passage: Passage | null;
  onClearPassage(): void;
  askRequest: AskRequest | null;
  charts: ChartItem[];
  meta: ArticleMeta;
  notepadRef: Ref<NotepadApi>;
  searchRef: Ref<SearchApi>;
  toNotepad(h: Highlight): void;
  toast(m: string): void;
  /** Extra controls at the end of the tab row (the sheet's size button). */
  extra?: ReactNode;
  active: boolean;
}

export function SidePanel(p: Props) {
  const { api, highlights, tabs, tab, onTab } = p;
  const [menu, setMenu] = useState(false);
  const [mounted, setMounted] = useState<Set<TabId>>(() => new Set<TabId>(["notepad", tab]));
  if (!mounted.has(tab)) setMounted(new Set([...mounted, tab]));
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hidden = TAB_IDS.filter((t) => !tabs.includes(t));
  const shownTabs: TabId[] = tabs.includes(tab) ? tabs : [...tabs, tab]; // a hidden tab asked for (e.g. Ask from a selection) shows while open

  const onKey = (e: React.KeyboardEvent) => {
    const i = shownTabs.indexOf(tab);
    let j = -1;
    if (e.key === "ArrowRight") j = (i + 1) % shownTabs.length;
    if (e.key === "ArrowLeft") j = (i - 1 + shownTabs.length) % shownTabs.length;
    if (e.key === "Home") j = 0;
    if (e.key === "End") j = shownTabs.length - 1;
    if (j < 0) return;
    e.preventDefault();
    onTab(shownTabs[j]);
    tabRefs.current[shownTabs[j]]?.focus();
  };
  const count = (t: TabId) => (t === "highlights" ? highlights.length || "" : t === "chart" ? p.charts.length || "" : "");

  return (
    <div className="rp">
      <div className="rp-tabs">
        <div className="rp-tablist" role="tablist" aria-label="Side panel" onKeyDown={onKey}>
          {shownTabs.map((t) => (
            <button
              key={t}
              ref={(el) => { tabRefs.current[t] = el; }}
              role="tab"
              id={`rp-tab-${t}`}
              aria-controls={`rp-panel-${t}`}
              aria-selected={tab === t}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => onTab(t)}
            >
              {TAB_LABEL[t]}
              <span className="rp-count">{count(t)}</span>
            </button>
          ))}
        </div>
        <div className="rp-more">
          <button className="rp-iconbtn" aria-label="Panel options" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Icon name="more" /></button>
          {menu && (
            <div className="rp-menu" role="menu" ref={focusMenu} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setMenu(false); } else menuKeyDown(e); }}>
              {hidden.map((t) => (
                <button key={t} role="menuitem" onClick={() => { setMenu(false); onTab(t); }}>Open {TAB_LABEL[t]} <span className="rp-meta">(hidden)</span></button>
              ))}
              <button role="menuitem" onClick={() => { setMenu(false); p.onLayout(); }}><Icon name="layout" />Layout…</button>
            </div>
          )}
        </div>
        {p.extra}
        {p.onClose && (
          <button className="rp-iconbtn rp-close" aria-label="Close panel" onClick={p.onClose}>
            <Icon name="x" />
          </button>
        )}
      </div>
      {[...mounted].map((t) => (
        <div key={t} className={`rp-body rp-body-${t}`} role="tabpanel" id={`rp-panel-${t}`} aria-labelledby={`rp-tab-${t}`} hidden={tab !== t} tabIndex={t === "notepad" ? undefined : 0}>
          {t === "notepad" && <NotepadTab ref={p.notepadRef} doc={p.doc} highlights={highlights} toast={p.toast} />}
          {t === "highlights" && <HighlightsList api={api} highlights={highlights} quoted={p.quoted} onJump={p.onJump} meta={p.meta} toast={p.toast} toNotepad={p.toNotepad} />}
          {t === "ask" && (
            <AskTab
              doc={p.doc}
              articleText={() => api?.text() || p.doc.text || ""}
              place={() => (api && !api.isDestroyed() ? api.position().offset : 0)}
              passage={p.passage}
              onClearPassage={p.onClearPassage}
              request={p.askRequest}
              clip={(md) => (p.notepadRef && "current" in p.notepadRef && p.notepadRef.current ? p.notepadRef.current.clip(md) : Promise.reject(new Error("no notepad")))}
              clipText={clipMarkdown}
              toast={p.toast}
            />
          )}
          {t === "search" && <SearchTab ref={p.searchRef} api={api} doc={p.doc} active={p.active && tab === "search"} onJump={p.onJump} />}
          {t === "chart" && <Charts charts={p.charts} onJump={p.onJump} />}
        </div>
      ))}
    </div>
  );
}

function HighlightsList({ api, highlights, quoted, onJump, meta, toast, toNotepad }: { api: KitApi | null; highlights: Highlight[]; quoted: Set<string>; onJump(): void; meta: ArticleMeta; toast(m: string): void; toNotepad(h: Highlight): void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  if (!highlights.length)
    return (
      <>
        <p className="rp-label">Highlights</p>
        <p className="rp-empty">Highlights and notes you make show up here, in reading order. Select text and pick a colour, or press H.</p>
      </>
    );
  const copy = () => {
    if (!api) return;
    const p = navigator.clipboard?.writeText(api.markdown(meta));
    if (p) p.then(() => toast("Notes copied as Markdown"), () => toast("Copy blocked by the browser"));
    else toast("Copy blocked by the browser");
  };
  const save = (id: string) => {
    if (!api) { toast("The article is still opening. Try again in a moment."); return; } // nothing was saved, so keep the editor open
    api.update(id, { note: draft.trim() });
    setEditing(null);
    toast(draft.trim() ? "Note saved" : "Note removed");
  };
  return (
    <>
      <div className="rp-actions" style={{ margin: "-6px 0 14px -10px" }}>
        <button className="kit-btn" onClick={copy}>
          <Icon name="download" />
          Copy as Markdown
        </button>
      </div>
      {highlights.map((h) => (
        <div key={h.id} className="rp-note" style={{ "--hl": `var(--sw-${h.color})` } as React.CSSProperties}>
          <button
            className="jump"
            aria-label={`Go to highlight: ${short(h.text, 60)}`}
            onClick={() => { onJump(); api?.scrollTo(h.id); }}
          >
            <span className="sec">{h.section || ""}{quoted.has(h.id) && <span className="rp-innotes"><Icon name="notepad" />In notes</span>}</span>
            <span className="q">“{short(h.text, 220)}”</span>
          </button>
          {editing === h.id ? (
            <>
              <textarea
                aria-label="Note"
                value={draft}
                autoFocus
                placeholder="Add a note…"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(h.id);
                  if (e.key === "Escape") setEditing(null);
                }}
              />
              <div className="rp-actions">
                <button className="kit-btn primary" onClick={() => save(h.id)}>Save note</button>
                <button className="kit-btn" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              {h.note && <span className="n">{h.note}</span>}
              <div className="rp-actions">
                <button className="kit-btn" onClick={() => { setEditing(h.id); setDraft(h.note || ""); }}>
                  <Icon name="note" />
                  {h.note ? "Edit note" : "Add note"}
                </button>
                <button className="kit-btn" onClick={() => toNotepad(h)}>
                  <Icon name="notepad" />
                  To notepad
                </button>
              </div>
            </>
          )}
        </div>
      ))}
    </>
  );
}

function Charts({ charts, onJump }: { charts: ChartItem[]; onJump(): void }) {
  if (!charts.length)
    return (
      <>
        <p className="rp-label">Charts</p>
        <p className="rp-empty">Select numbers in a table and choose the chart button to draw it here.</p>
      </>
    );
  return (
    <>
      {charts.map((c) => {
        const drawn = c.data.series.length && c.data.labels.length;
        return (
          <div className="rp-chart" key={c.id}>
            <h4>{c.data.title}</h4>
            <div dangerouslySetInnerHTML={{ __html: barChart(c.data) }} />
            <div className="rp-actions">
              <button className="kit-btn" onClick={() => { onJump(); c.table.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
                <Icon name="target" />
                Show the table
              </button>
            </div>
            <p className="rp-meta">From “{c.section}”{drawn ? " · drawn from the table’s own numbers" : ""}</p>
          </div>
        );
      })}
    </>
  );
}
