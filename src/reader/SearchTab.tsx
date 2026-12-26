// Search (side panel): within the article (jump to each match) and across the library (articles,
// highlights and notes) through repo.searchAll.
import { passageWords } from "../lib/highlightWords";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Doc, Highlight, Note } from "../lib/types";
import { getDoc, searchAll } from "../lib/repo";
import { fold } from "../lib/search";
import { short, type KitApi } from "./kit";
import { Icon } from "./shared";
import { besideName, openBeside, type Target } from "./beside/open";

export interface SearchApi { focus(): void; /** Searches for these words. */ look(words: string): void }
const MAX_MATCHES = 300;

/** Every match of q in text (whatever the case or accents), as [start, end] offsets into text. */
export function findAll(text: string, q: string, max = MAX_MATCHES): [number, number][] {
  const needle = fold(q.trim());
  if (!needle) return [];
  const hay = fold(text);
  const out: [number, number][] = [];
  for (let i = hay.indexOf(needle); i !== -1 && out.length < max; i = hay.indexOf(needle, i + needle.length)) out.push([i, i + needle.length]);
  return out;
}

/** Puts a result next to the text instead of going to it. Shift-click on the result does the same. */
const Beside = ({ what, to }: { what: string; to: Target }) => <button type="button" className="kit-btn rp-beside" aria-label={`${besideName()}: ${what}`} title={besideName()} onClick={() => openBeside(to)}><Icon name="panel" /></button>;

const readHref = (id: string, h?: string) => `#/read/${encodeURIComponent(id)}${h ? `?h=${encodeURIComponent(h)}` : ""}`;

export const SearchTab = forwardRef<SearchApi, { api: KitApi | null; doc: Doc; active: boolean; onJump(): void }>(function SearchTab({ api, doc, active, onJump }, ref) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [cur, setCur] = useState(0);
  const [lib, setLib] = useState<{ docs: Doc[]; highlights: Highlight[]; notes: Note[] } | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => { input.current?.focus(); input.current?.select(); }, look: (words) => { setQ(words); input.current?.focus(); } }));

  // Wait for a pause in typing.
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 220); return () => clearTimeout(t); }, [q]);

  const text = useMemo(() => (api && query ? api.text() : ""), [api, query]);
  const matches = useMemo(() => findAll(text, query), [text, query]);
  const visited = useRef(false);
  useEffect(() => { setCur(0); visited.current = false; }, [query]);
  useEffect(() => {
    if (!api) return;
    api.setFinds(active ? matches : [], cur);
  }, [api, matches, cur, active]);
  useEffect(() => () => api?.setFinds([]), [api]);

  useEffect(() => {
    let live = true;
    if (!query) { setLib(null); return; }
    searchAll(query).then(async (r) => {
      if (!live) return;
      setLib(r);
      const want = [...new Set(r.highlights.slice(0, 30).map((h) => h.docId))].filter((id) => id !== doc.id);
      const got: Record<string, string> = {};
      await Promise.all(want.map(async (id) => { const d = await getDoc(id).catch(() => undefined); got[id] = d ? d.title || "Untitled" : "Removed item"; }));
      if (live) setTitles(got);
    }, () => { if (live) setLib({ docs: [], highlights: [], notes: [] }); });
    return () => { live = false; };
  }, [query, doc.id]);

  const go = (k: number) => {
    if (!matches.length || !api) return;
    const i = ((k % matches.length) + matches.length) % matches.length;
    setCur(i);
    visited.current = true;
    onJump();
    api.revealRange(matches[i][0], matches[i][1]);
  };

  const others = lib ? lib.docs.filter((d) => d.id !== doc.id) : [];
  return (
    <div className="rp-search">
      <form role="search" className="rp-search-box" onSubmit={(e) => e.preventDefault()}>
        <Icon name="search" />
        <label className="sr-only" htmlFor="rp-search-input">Search this article and your library</label>
        <input
          id="rp-search-input"
          ref={input}
          type="search"
          value={q}
          placeholder="Search this article and your library"
          autoComplete="off"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            // Enter goes to the first match, then on to the next each time (Shift+Enter goes back).
            if (e.key === "Enter") { e.preventDefault(); go(!visited.current ? cur : e.shiftKey ? cur - 1 : cur + 1); visited.current = true; }
            if (e.key === "Escape" && q) { e.stopPropagation(); setQ(""); }
          }}
        />
      </form>

      {!query && <p className="rp-empty">Type a word or phrase. Matches in this article are marked in the text; results from your library (articles, highlights and notes) are listed below.</p>}

      {query && (
        <section aria-label="In this article">
          <div className="rp-row">
            <p className="rp-label">In this article</p>
            <span className="rp-meta" aria-live="polite">{matches.length ? `${cur + 1} of ${matches.length}${matches.length >= MAX_MATCHES ? "+" : ""}` : "No matches"}</span>
            <span className="kit-spacer" />
            <button className="kit-btn" aria-label="Previous match" disabled={!matches.length} onClick={() => go(cur - 1)}><Icon name="up" /></button>
            <button className="kit-btn" aria-label="Next match" disabled={!matches.length} onClick={() => go(cur + 1)}><Icon name="down" /></button>
          </div>
          <ul className="rp-results">
            {matches.slice(0, 50).map(([a, b], i) => (
              <li key={a} className="rp-row2">
                <button className={`rp-hit${i === cur ? " is-on" : ""}`} onClick={(e) => (e.shiftKey ? openBeside({ kind: "item", id: doc.id, at: a }) : go(i))}>
                  <span className="sec">{api?.sectionAt(a) || ""}</span>
                  <span>{text.slice(Math.max(0, a - 50), a).replace(/^\S*\s/, "…")}<mark>{text.slice(a, b)}</mark>{text.slice(b, b + 70).replace(/\s\S*$/, "…")}</span>
                </button>
                <Beside what={`match ${i + 1}`} to={{ kind: "item", id: doc.id, at: a }} />
              </li>
            ))}
          </ul>
          {matches.length > 50 && <p className="rp-meta">Showing the first 50. Use the arrows (or Enter) to go through all of them.</p>}
        </section>
      )}

      {query && lib && (
        <section aria-label="In your library">
          <p className="rp-label" style={{ marginTop: 18 }}>In your library</p>
          {!others.length && !lib.highlights.length && !lib.notes.length && <p className="rp-empty">Nothing else in your library matches.</p>}
          {others.length > 0 && (
            <>
              <p className="rp-sub">Articles</p>
              <ul className="rp-results">{others.slice(0, 20).map((d) => <li key={d.id} className="rp-row2"><a className="rp-hit" href={readHref(d.id)}><b>{d.title || "Untitled"}</b><span className="rp-meta">{[d.author, d.siteName].filter(Boolean).join(" · ")}</span></a><Beside what={d.title || "Untitled"} to={{ kind: "item", id: d.id }} /></li>)}</ul>
            </>
          )}
          {lib.highlights.length > 0 && (
            <>
              <p className="rp-sub">Highlights</p>
              <ul className="rp-results">
                {lib.highlights.slice(0, 30).map((h) => (
                  <li key={h.id} className="rp-row2">
                    <a className="rp-hit" href={readHref(h.docId, h.id)} style={{ "--hl": `var(--sw-${h.color})` } as React.CSSProperties} onClick={() => { if (h.docId === doc.id) onJump(); }}>
                      <span className="sec">{h.docId === doc.id ? "This article" : titles[h.docId] || ""}</span>
                      <span className="q">“{short(passageWords(h), 160)}”</span>
                      {h.note && <span className="rp-meta">{short(h.note, 120)}</span>}
                    </a>
                    <Beside what={short(passageWords(h), 40)} to={{ kind: "item", id: h.docId, h: h.id }} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {lib.notes.length > 0 && (
            <>
              <p className="rp-sub">Notes</p>
              <ul className="rp-results">{lib.notes.slice(0, 20).map((n) => <li key={n.id} className="rp-row2"><a className="rp-hit" href={`#/notes/${encodeURIComponent(n.id)}`}><b>{n.title || "Untitled note"}</b><span className="rp-meta">{short(n.text.replace(/^.*\n?/, ""), 120)}</span></a><Beside what={n.title || "Untitled note"} to={{ kind: "note", id: n.id }} /></li>)}</ul>
            </>
          )}
        </section>
      )}
    </div>
  );
});
