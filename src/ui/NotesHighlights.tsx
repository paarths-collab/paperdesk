// The Highlights view in Notes: every highlight in the library, filterable by what its colour stands for and by article.
// Select several and make a note from them (quote cards), optionally with an AI first draft.
import { useMemo, useState } from "react";
import type { Highlight, Settings } from "../lib/types";
import { docToText, quoteHref, quotesInDoc, titleFromText } from "../lib/notesMarkdown";
import { allHighlights, docTitles, newNote, saveNote, useLive } from "./notesDeps";
import { labelOf } from "../lib/meanings";
import { HL_COLORS, canonColor } from "../lib/palette";
import { ShowMore, otherLang, useSettings } from "./common";
import { cardColor, quoteAttrs } from "./quoteCard";
import { useAiOn } from "./NotesAiUi";
import { useShelf } from "./practice/shelf";
import { hrefFor, navigate } from "./router";
import { toast } from "./toast";
import { Icon } from "./icons";

export interface HlRow { h: Highlight; title: string; docGone: boolean; lang?: string }
/** This many at a time: the list grows as someone scrolls. */
const PAGE = 100;
const byName = new Intl.Collator().compare;

/** Filter by colour, article and words; reading order inside one article, else newest first. Two colours that are
 *  called the same are one. */
export function filterHighlights(rows: HlRow[], f: { color: string; docId: string; q: string }, meanings?: Settings["meanings"]): HlRow[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean), label = f.color && labelOf(f.color, meanings);
  const out = rows.filter((r) =>
    (!label || labelOf(r.h.color, meanings) === label) &&
    (!f.docId || r.h.docId === f.docId) &&
    words.every((w) => `${r.h.text}\n${r.h.note}\n${r.title}`.toLowerCase().includes(w)));
  return f.docId ? out.sort((a, b) => a.h.start - b.h.start) : out.sort((a, b) => b.h.created - a.h.created);
}

/** A note document made of quote cards: grouped by article (in the order given), reading order within each. */
export function noteFromHighlights(rows: HlRow[]): { doc: unknown; text: string; title: string; quotes: string[] } {
  const groups: { docId: string; title: string; hs: Highlight[] }[] = [];
  for (const r of rows) {
    let g = groups.find((x) => x.docId === r.h.docId);
    if (!g) groups.push((g = { docId: r.h.docId, title: r.title, hs: [] }));
    g.hs.push(r.h);
  }
  const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
  const content: unknown[] = [heading(1, groups.length === 1 ? `Notes on ${groups[0].title || "an article"}` : `Highlights from ${groups.length} articles`)];
  for (const g of groups) {
    if (groups.length > 1) content.push(heading(2, g.title || "An article"));
    for (const h of [...g.hs].sort((a, b) => a.start - b.start)) content.push({ type: "quoteCard", attrs: quoteAttrs(h, { title: g.title, docId: g.docId }) });
  }
  content.push({ type: "paragraph" });
  const doc = { type: "doc", content };
  const text = docToText(doc);
  return { doc, text, title: titleFromText(text), quotes: quotesInDoc(doc) };
}

/** Nothing marked yet: how to mark, and where to try it (the same button as an empty Practice). */
function NoHighlights() {
  const shelf = useShelf(), item = shelf && (shelf.goOn ?? shelf.recent[0]);
  return (
    <div className="empty">
      <b>No highlights yet</b>
      <p>Select a few words while you read and choose a colour. What you mark is gathered here.</p>
      {shelf && <a className="btn primary" href={item ? hrefFor.read(item.id) : hrefFor.add()}>{item ? "Try it now" : "Add something to read"}</a>}
    </div>
  );
}

export function HighlightsView() {
  const hs = useLive(() => allHighlights(), [], undefined as Highlight[] | undefined);
  const docs = useLive(() => docTitles(), [], [] as Awaited<ReturnType<typeof docTitles>>);
  const { meanings, colors: menu } = useSettings();
  const aiOn = useAiOn();
  const [color, setColor] = useState("");
  const [docId, setDocId] = useState("");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);

  const titles = useMemo(() => new Map(docs.map((d) => [d.id, d.title || "Untitled"])), [docs]);
  const langs = useMemo(() => new Map(docs.map((d) => [d.id, d.lang])), [docs]);
  const rows: HlRow[] = useMemo(() => (hs || []).map((h) => ({ h, title: titles.get(h.docId) || "Removed article", docGone: !titles.has(h.docId), lang: langs.get(h.docId) })), [hs, titles, langs]);
  const shown = useMemo(() => filterHighlights(rows, { color, docId, q }, meanings), [rows, color, docId, q, meanings]);
  /** What the colours in use are called, in the order of the menu they were picked from. */
  const kinds = useMemo(() => {
    const used = new Set(rows.map((r) => canonColor(r.h.color))), all = new Set([...menu, ...HL_COLORS.map((c) => c.id)]);
    return [...all].filter((id) => used.has(id)).map((id) => ({ id, label: labelOf(id, meanings) })).filter((k, i, list) => list.findIndex((x) => x.label === k.label) === i);
  }, [rows, menu, meanings]);
  const articles = useMemo(() => {
    const count = new Map<string, number>();
    for (const { h } of rows) count.set(h.docId, (count.get(h.docId) ?? 0) + 1);
    return [...count].map(([id, n]) => ({ id, title: titles.get(id) || "Removed article", n })).sort((a, b) => byName(a.title, b.title));
  }, [rows, titles]);
  const asked = `${color}\n${docId}\n${q}`, [grown, setGrown] = useState({ asked, many: PAGE }), many = grown.asked === asked ? grown.many : PAGE;
  const chosen = rows.filter((r) => picked.has(r.h.id));
  const allShownPicked = shown.length > 0 && shown.every((r) => picked.has(r.h.id));

  function toggle(id: string) {
    setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  async function make() {
    if (!chosen.length || busy) return;
    setBusy(true);
    try {
      // Keep the order the articles appear in the list.
      const order = new Map(shown.map((r, i) => [r.h.docId, i]));
      const rowsInOrder = [...chosen].sort((a, b) => (order.get(a.h.docId) ?? 1e9) - (order.get(b.h.docId) ?? 1e9));
      const made = noteFromHighlights(rowsInOrder);
      const n = newNote();
      const saved = await saveNote({ id: n.id, title: made.title, doc: made.doc, text: made.text, quotes: made.quotes } as Parameters<typeof saveNote>[0]);
      if (!saved) throw new Error("not saved");
      setPicked(new Set());
      navigate(hrefFor.notes(n.id) + (draft && aiOn ? "?draft=1" : ""));
    } catch {
      toast("The note couldn’t be made. Try again.", true);
    } finally {
      setBusy(false);
    }
  }

  if (hs === undefined) return <div className="hl-view" aria-busy="true" />;
  return (
    <div className="hl-view">
      {rows.length === 0 ? (
        <NoHighlights />
      ) : (
        <>
          <div className="hl-filters">
            <label className="search">
              <Icon name="search" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your highlights" aria-label="Search your highlights" />
            </label>
            <div className="hl-filter-row">
              <div className="hl-colors" role="group" aria-label="Meaning of the highlight">
                <button type="button" className="chip" aria-pressed={!color} onClick={() => setColor("")}>All</button>
                {kinds.map(({ id, label }) => (
                  <button key={id} type="button" className="chip" aria-pressed={color === id} onClick={() => setColor(color === id ? "" : id)} style={{ "--c": cardColor(id) } as React.CSSProperties}>
                    <span className="dot" aria-hidden="true" />{label}
                  </button>
                ))}
              </div>
              <select className="hl-article" aria-label="Article" value={docId} onChange={(e) => setDocId(e.target.value)}>
                <option value="">All articles</option>
                {articles.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.n})</option>)}
              </select>
            </div>
            <div className="hl-count">
              <span>{shown.length === rows.length ? `${rows.length} ${rows.length === 1 ? "highlight" : "highlights"}` : `${shown.length} of ${rows.length}`}</span>
              {shown.length ? (
                <button type="button" className="btn ghost sm" onClick={() => setPicked((p) => { const n = new Set(p); shown.forEach((r) => (allShownPicked ? n.delete(r.h.id) : n.add(r.h.id))); return n; })}>
                  {allShownPicked ? "Unselect these" : "Select all shown"}
                </button>
              ) : null}
            </div>
          </div>
          {shown.length === 0 ? (
            <div className="empty">
              <b>Nothing matches</b>
              <p><button className="btn" type="button" onClick={() => { setColor(""); setDocId(""); setQ(""); }}>Clear the filters</button></p>
            </div>
          ) : (
            <ul className="hl-rows">
              {shown.slice(0, many).map(({ h, title, docGone, lang }) => (
                <li key={h.id} className={`hl-row${picked.has(h.id) ? " is-picked" : ""}`} style={{ "--q": cardColor(h.color) } as React.CSSProperties}>
                  <label className="hl-pick">
                    <input type="checkbox" checked={picked.has(h.id)} onChange={() => toggle(h.id)} aria-label={`Select: ${h.text.slice(0, 60)}`} />
                  </label>
                  <div className="hl-body">
                    <blockquote lang={otherLang(lang)}>{h.text}</blockquote>
                    {h.note.trim() ? <p className="hl-note">{h.note}</p> : null}
                    <p className="hl-src">
                      <span><b>{labelOf(h.color, meanings)}</b> · <bdi lang={otherLang(lang)}>{title}</bdi></span>
                      {!docGone ? <a href={quoteHref(h.docId, h.id)} aria-label={`Show in ${title}`} title="Show in the article">↗</a> : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {shown.length > many && <ShowMore left={shown.length - many} onMore={(all) => setGrown({ asked, many: all ? shown.length : many * 2 })} />}
        </>
      )}
      {chosen.length ? (
        <div className="hl-bar" role="region" aria-label="Selected highlights">
          <span className="hl-bar-n">{chosen.length} selected</span>
          {aiOn ? (
            <label className="hl-draft"><input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />AI first draft</label>
          ) : null}
          <button className="btn primary sm" type="button" disabled={busy} onClick={make}><Icon name="note" />Make a note from these</button>
          <button className="btn ghost sm" type="button" aria-label="Clear the selection" onClick={() => setPicked(new Set())}><Icon name="x" /></button>
        </div>
      ) : null}
    </div>
  );
}
