// The side panel's tabs: Notepad · Highlights · Ask AI · Search (and Charts once a table is charted).
// Every tab keeps its place while you switch (they stay mounted, hidden), each scrolls in its own box,
// and the tab row works with the arrow keys and screen readers.
import { useRef, useState, type ReactNode, type Ref } from "react";
import type { Doc, Highlight, PanelTabId } from "../lib/types";
import { barChart, type ArticleMeta, type KitApi, type TableData } from "./kit";
import { Icon } from "./shared";
import { focusMenu, menuKeyDown } from "../ui/focusTrap";
import { TAB_IDS, TAB_LABEL } from "./layouts";
import { NotepadTab, clipMarkdown, type NotepadApi } from "./NotepadTab";
import { AskTab, type AskRequest, type Passage } from "./AskTab";
import { SearchTab, type SearchApi } from "./SearchTab";
import { HighlightsTab } from "./HighlightsTab";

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
  onAsked(): void;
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
  /** Opens Search with these words in it (the tab may have to be drawn first). */
  const search = (words: string) => { onTab("search"); setTimeout(() => { if (p.searchRef && "current" in p.searchRef) p.searchRef.current?.look(words); }, 60); };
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
          {t === "notepad" && <NotepadTab ref={p.notepadRef} doc={p.doc} highlights={highlights} shown={p.active && tab === "notepad"} toast={p.toast} />}
          {t === "highlights" && <HighlightsTab quoted={p.quoted} meta={p.meta} onJump={p.onJump} toNotepad={p.toNotepad} onSearch={search} />}
          {t === "ask" && (
            <AskTab
              doc={p.doc}
              articleText={() => api?.text() || p.doc.text || ""}
              place={() => (api && !api.isDestroyed() ? api.position().offset : 0)}
              passage={p.passage}
              onClearPassage={p.onClearPassage}
              request={p.askRequest}
              onAsked={p.onAsked}
              onJump={p.onJump}
              shown={p.active && tab === "ask"}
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
