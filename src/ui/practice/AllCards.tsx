// Every card there is, to find, change or remove one, or to write a new one; and the words that were looked up, from A to Z.
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { searchWords } from "../../lib/search";
import type { Card } from "../../lib/types";
import { removeCard, updateCard } from "../deps";
import { messageFor } from "../errors";
import { Icon } from "../icons";
import { markPieces } from "../library-logic";
import { hrefFor, navigate } from "../router";
import { toast } from "../toast";
import { EditCard } from "./EditCard";
import { wordIn } from "./grade";
import { filtered, KINDS, rowsOf, STAGES, stageOf, type Filter, type Row } from "./list";
import { linkOf, placeOf, useShelf } from "./shelf";
import { cardsText, named, whenText } from "./wording";

/** This many at a time: the list grows as someone scrolls, so thousands of cards open as fast as ten. */
const PAGE = 100;
/** The card whose passage was opened from here, so that coming back finds the same place in the list. */
let left: { at: string; id: string; many: number } | null = null;

export function AllCards({ view, params }: { view: "all" | "words"; params: URLSearchParams }) {
  const shelf = useShelf(), onlyWords = view === "words";
  const f: Filter = { docId: params.get("doc") ?? "", kind: onlyWords ? "" : params.get("kind") ?? "", stage: params.get("stage") ?? "" };
  const [q, setQ] = useState(params.get("q") ?? ""), asked = useDeferredValue(q), words = useMemo(() => searchWords(asked), [asked]);
  const rows = useMemo(() => shelf && rowsOf(shelf, onlyWords), [shelf, onlyWords]);
  const found = useMemo(() => rows && filtered(rows, f, words), [rows, f.docId, f.kind, f.stage, words]); // eslint-disable-line react-hooks/exhaustive-deps
  const [from] = useState(() => (left?.at === location.hash ? left : null));
  const [many, setMany] = useState(from?.many ?? PAGE), [editing, setEditing] = useState<Card | "new" | null>(null), [gone, setGone] = useState<Card[]>([]);
  const picked = [f.docId, f.kind, f.stage].filter(Boolean).length, [filters, setFilters] = useState(picked > 0);
  const list = useRef<HTMLUListElement>(null), back = useRef(from?.id ?? ""), narrow = `${asked}\n${f.docId}\n${f.kind}\n${f.stage}`, was = useRef(narrow);

  // The address follows, so coming back from a passage finds the same list.
  const go = (p: Partial<Filter & { q: string }>) => {
    const all = { doc: p.docId ?? f.docId, kind: p.kind ?? f.kind, stage: p.stage ?? f.stage, q: (p.q ?? q).trim() };
    navigate(hrefFor.practice({ view, ...Object.fromEntries(Object.entries(all).filter(([, v]) => v)) }), { replace: true });
  };
  useEffect(() => {
    if (q.trim() === (params.get("q") ?? "")) return;
    const t = setTimeout(() => go({ q }), 500);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { left = null; document.documentElement.scrollTop = 0; }, []);
  useEffect(() => { if (was.current !== narrow) { was.current = narrow; setMany(PAGE); } }, [narrow]);
  // The focus goes back to a card that was brought back, or whose passage was looked at.
  useEffect(() => {
    const row = back.current && [...list.current?.children ?? []].find((li) => (li as HTMLElement).dataset.id === back.current);
    if (row instanceof HTMLElement) { row.scrollIntoView?.({ block: "center" }); row.focus({ preventScroll: true }); back.current = ""; }
  }, [found]);

  // The focus moves to the next row and not to its button: a key held down can then not remove one card after the other.
  const remove = useRef(async (c: Card, button: HTMLElement) => {
    const row = button.closest("li"), near = (row?.nextElementSibling ?? row?.previousElementSibling) as HTMLElement | null;
    try { await removeCard(c.id); setGone((g) => [...g, c]); near?.focus({ preventScroll: true }); } catch (e) { toast(`Couldn’t remove it. ${messageFor(e)}`, true); }
  });
  const leave = useRef((_: Card) => {});
  leave.current = (c) => { left = { at: location.hash, id: c.id, many }; };
  /** Brings back the last one, then the one before it. */
  const putBack = useRef(async () => {});
  putBack.current = async () => {
    const c = gone.at(-1);
    if (!c) return;
    try { back.current = c.id; await updateCard(c.id, { deleted: false }); setGone((g) => g.filter((x) => x.id !== c.id)); } catch (e) { toast(`Couldn’t bring it back. ${messageFor(e)}`, true); }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey || (e.target instanceof Element && e.target.closest("input, textarea, [role='dialog']"))) return;
      e.preventDefault(); void putBack.current();
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);

  const total = rows?.length ?? 0, n = found?.length ?? 0, narrowed = !!(words.length || f.docId || f.kind || f.stage);
  const used = useMemo(() => new Set(rows?.map((r) => r.card.docId)), [rows]), hasPaused = useMemo(() => !!rows?.some((r) => r.card.suspended), [rows]);
  return (
    <main className="wrap page practice pr-list" aria-busy={!shelf}>
      <p className="pr-back"><a className="btn ghost" href={hrefFor.practice()}><Icon name="back" />Practice</a></p>
      <header className="hero">
        <h1>{onlyWords ? "Words" : "All cards"}</h1>
        <button className="btn" type="button" onClick={() => setEditing("new")}><Icon name="plus" />{onlyWords ? "Add a word" : "Add a card"}</button>
      </header>
      <nav className="seg tabs pr-tabs" aria-label="Which list">
        <a href={hrefFor.practice({ view: "all" })} aria-current={onlyWords ? undefined : "page"}>All cards</a>
        <a href={hrefFor.practice({ view: "words" })} aria-current={onlyWords ? "page" : undefined}>Words</a>
      </nav>
      {total > 0 && (
        <div className="pr-find" role="search">
          <label className="search"><Icon name="search" /><input type="search" value={q} placeholder={onlyWords ? "Search your words" : "Search your cards"} aria-label={onlyWords ? "Search your words" : "Search your cards"} onChange={(e) => setQ(e.target.value)} /></label>
          <button className="btn pr-filter" type="button" aria-expanded={filters} aria-controls="pr-filters" onClick={() => setFilters(!filters)}><Icon name="filter" />Filter{picked > 0 && ` (${picked})`}</button>
          <div className={`pr-filters${filters ? " is-open" : ""}`} id="pr-filters">
            <select aria-label="From which item" value={f.docId} onChange={(e) => go({ docId: e.target.value })}>
              <option value="">Every item</option>
              {shelf!.recent.filter((x) => used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{named(x.title)}</option>)}
            </select>
            {!onlyWords && <select aria-label="Which kind" value={f.kind} onChange={(e) => go({ kind: e.target.value })}>
              <option value="">Every kind</option>
              {KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
            </select>}
            <select aria-label="How well you know them" value={f.stage} onChange={(e) => go({ stage: e.target.value })}>
              <option value="">Every stage</option>
              {STAGES.filter(([s]) => s !== "paused" || hasPaused || f.stage === s).map(([s, name]) => <option key={s} value={s}>{name}</option>)}
            </select>
          </div>
        </div>
      )}
      {shelf && <p className="muted pr-count" role="status">{!total ? "" : narrowed ? `${n.toLocaleString()} of ${cardsText(total)}` : cardsText(total)}</p>}
      {shelf && !total && <div className="empty"><b>{onlyWords ? "No words yet" : "No cards yet"}</b>{onlyWords ? "Look up a word while you read and add it to your words. It then comes back until you know it." : "Highlight something worth remembering while you read, or write a card yourself."}</div>}
      {total > 0 && !n && <div className="empty"><b>Nothing found</b><p><button className="btn" type="button" onClick={() => { setQ(""); go({ q: "", docId: "", kind: "", stage: "" }); }}>Show all</button></p></div>}
      {n > 0 && <ul className="pr-items" ref={list}>{found!.slice(0, many).map((r) => <Line key={r.card.id} row={r} words={words} sentence={onlyWords} onEdit={setEditing} onRemove={remove.current} leave={leave} />)}</ul>}
      {n > many && <ShowMore left={n - many} onMore={() => setMany((x) => x + PAGE)} />}
      {editing && <EditCard card={editing === "new" ? undefined : editing} form={onlyWords ? "word" : undefined} docId={f.docId} items={shelf?.recent} onClose={() => setEditing(null)}
        onSaved={() => { toast(editing === "new" ? "Saved. It comes tomorrow for the first time." : "Saved"); setEditing(null); }} />}
      <div role="status">{gone.length > 0 && !editing && (
        <div className="note-undo">
          <span>{gone.length > 1 ? `${gone.length} cards removed` : "Card removed"}</span>
          <button className="btn sm" type="button" title="Undo (Ctrl or ⌘ and Z)" onClick={() => void putBack.current()}>Undo</button>
          <button className="btn ghost sm" type="button" aria-label="Dismiss" onClick={() => setGone([])}><Icon name="x" /></button>
        </div>
      )}</div>
    </main>
  );
}

const Marked = ({ text, words }: { text: string; words: string[] }) => <>{words.length ? markPieces(text, words).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : p.text)) : text}</>;

const Line = memo(function Line({ row: { card, ask, answer, title }, words, sentence, onEdit, onRemove, leave }: {
  row: Row; words: string[]; sentence: boolean; onEdit(c: Card): void; onRemove(c: Card, button: HTMLElement): void; leave: RefObject<(c: Card) => void>;
}) {
  const at = sentence && card.context ? wordIn(card.context, card.front) : null, short = ask.slice(0, 80);
  return (
    <li data-id={card.id} tabIndex={-1}>
      <div>
        <p className="pr-q" dir="auto"><Marked text={ask} words={words} /></p>
        {(answer || card.kind === "word") && <p className="pr-a" dir="auto">{answer ? <Marked text={answer} words={words} /> : "No meaning yet"}</p>}
        {sentence && card.context && <p className="pr-c" dir="auto">{at ? <>{card.context.slice(0, at[0])}<b>{card.context.slice(...at)}</b>{card.context.slice(at[1])}</> : card.context}</p>}
        <p className="pr-meta">
          <span>{STAGES.find(([s]) => s === stageOf(card))![1]}</span>
          {!card.suspended && <span>{whenText(card, Date.now())}</span>}
          {card.source === "ai" && <span>Written by AI</span>}
          {title && <a href={linkOf(card)} onClick={async (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); leave.current(card); location.hash = await placeOf(card); }}>{title}</a>}
        </p>
      </div>
      <button className="pr-icon" type="button" aria-label={`Change “${short}”`} title="Change" onClick={() => onEdit(card)}><Icon name="pencil" /></button>
      <button className="pr-icon" type="button" data-remove aria-label={`Remove “${short}”`} title="Remove" onClick={(e) => onRemove(card, e.currentTarget)}><Icon name="trash" /></button>
    </li>
  );
});

/** Adds the next ones when it comes near the screen; the button is for the keyboard, and for browsers that can't tell. */
function ShowMore({ left, onMore }: { left: number; onMore(): void }) {
  const button = useRef<HTMLButtonElement>(null), more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more.current(); }, { rootMargin: "900px" });
    o.observe(button.current!);
    return () => o.disconnect();
  }, [left]);
  return <p className="btns pr-more"><button className="btn" type="button" ref={button} onClick={onMore}>Show more ({left.toLocaleString()})</button></p>;
}
