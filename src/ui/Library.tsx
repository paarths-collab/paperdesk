import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Doc } from "../lib/types";
import { genreColor } from "../lib/palette";
import { folderOfDoc, NO_FOLDER, pathLabel, subtree } from "../lib/folders";
import { allHighlights, classify, GENRES, getDoc, listDocs, listNotes, longMatches, updateDoc, useLive } from "./deps";
import { imageFor } from "./editions";
import { Icon } from "./icons";
import { toast } from "./toast";
import { messageFor } from "./errors";
import { Welcome, LibraryActions, PickUp } from "./Dashboard";
import { Empty, ShowMore, otherLang } from "./common";
import { hrefFor, navigate, type Route } from "./router";
import { BackupReminder, ago } from "./backup";
import { prefs, KEYS } from "./prefs";
import { countItems, Crumbs, DRAG_TYPE, FolderMenu, FolderTiles, MOVED, UNFILED, useFolderActions, useFolders } from "./Folders";
import { Cover, StatusPill } from "./Cover";
import { LaterBar } from "./later/LaterBar";
import {
  countHighlights, kindLabel, lengthLabel, matchDoc, removeQuestion, sortDocs, statusOf,
  type Filters, type HlCount, type Piece,
} from "./library-logic";
import { PlayAll } from "./PlayAll";
import { removeItem } from "./removing";
import { SummaryBy } from "./SummaryBy";
import { backToOpener } from "./focusTrap";
import "./library.css";

const SORTS: Filters["sort"][] = ["recent", "opened", "title", "progress", "length"];

export function Snippet({ pieces, lang }: { pieces: Piece[]; lang?: string }) {
  if (!pieces.length) return null;
  return (
    <p className="snippet" lang={lang}>
      {pieces.map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </p>
  );
}

const NOT_READY = Symbol("loading");
/** This many rows at a time: the list grows as someone scrolls. */
const PAGE = 60;
/** How far down each folder's list was and how many rows it had, so coming back from an item lands in the same place. */
const places = new Map<string, { y: number; many: number }>();
/** Dragging items onto folders is for mouse and trackpad; on touch it would fight with scrolling. */
const CAN_DRAG = typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches;

export function Library({ route }: { route: Route }) {
  const loaded = useLive<Doc[] | typeof NOT_READY | Error>(
    () => listDocs().catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))),
    [],
    NOT_READY,
  );
  const highlights = useLive(() => allHighlights().catch(() => []), [], []);
  const notes = useLive(() => listNotes().catch(() => []), [], []);
  const docs = Array.isArray(loaded) ? loaded : [];
  const counts = useMemo(() => countHighlights(highlights), [highlights]);
  const { ready: foldersReady, folders, tree } = useFolders();
  const itemCounts = useMemo(() => countItems(tree, docs), [tree, docs]);

  // Which folder is shown: "" = all items, "unfiled" = items in no folder, or a folder's id.
  const asked = route.params.get("folder") || "";
  const scope = asked === UNFILED || tree.byId.has(asked) ? asked : "";
  const folder = scope && scope !== UNFILED ? tree.byId.get(scope)! : null;
  const [includeSub, setIncludeSub] = useState(() => prefs.get(KEYS.includeSub) === "1");
  const actions = useFolderActions({ folders, tree, counts: itemCounts, current: folder ? folder.id : "" });
  const dialogOpen = actions.isOpen;
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const savedSort = prefs.get(KEYS.sort) as Filters["sort"] | null;
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<Filters>({
    type: "all", status: "any", genre: "all", q: "", sort: savedSort && SORTS.includes(savedSort) ? savedSort : "recent",
  });
  const initialQuery = route.params.get("q") || "";
  const [query, setQuery] = useState(initialQuery);
  useEffect(() => setQuery(initialQuery), [initialQuery]);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [resorting, setResorting] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Another folder has its own number of rows; other filters or another search start again.
  const [grown, setGrown] = useState({ scope, filters, many: places.get(scope)?.many ?? PAGE });
  const many = grown.scope !== scope ? places.get(scope)?.many ?? PAGE : grown.filters !== filters ? PAGE : grown.many;
  const manyNow = useRef(many);

  // Typing settles for a moment before the list filters.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === query ? f : { ...f, q: query })), 120);
    return () => clearTimeout(t);
  }, [query]);

  // One-time notes in the address: ?added=<id> after saving, ?missing=<id> from the reader.
  useEffect(() => {
    const added = route.params.get("added");
    const missing = route.params.has("missing");
    if (!added && !missing) return;
    if (added) { setFresh(added); toast("Saved to your library"); }
    if (missing) toast("That item isn’t in your library any more.");
    const keep = route.params.get("folder");
    navigate(hrefFor.library(keep ? { folder: keep } : undefined), { replace: true });
  }, [route]);
  // A folder that's gone (deleted here or in another tab): back to the whole library.
  useEffect(() => {
    if (foldersReady && asked && asked !== UNFILED && !tree.byId.has(asked)) navigate(hrefFor.library(), { replace: true });
  }, [foldersReady, asked, tree]);
  const shown = Array.isArray(loaded) && foldersReady;
  useLayoutEffect(() => {
    if (!shown) return;
    document.documentElement.scrollTop = places.get(scope)?.y ?? 0;
    const keep = () => places.set(scope, { y: window.scrollY, many: manyNow.current });
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep);
  }, [shown, scope]);
  // Leaving a folder ends a selection.
  useEffect(() => { setSelected(new Set()); }, [scope]);
  // So does dropping the selected items on a folder, here or in the sidebar.
  useEffect(() => {
    const clear = () => setSelected(new Set());
    window.addEventListener(MOVED, clear);
    return () => window.removeEventListener(MOVED, clear);
  }, []);
  useEffect(() => {
    if (!fresh || !docs.length) return;
    const el = [...document.querySelectorAll<HTMLElement>("[data-id]")].find((e) => e.dataset.id === fresh);
    el?.scrollIntoView?.({ block: "center" });
  }, [fresh, docs.length]);

  // "/" jumps to search; Escape closes a menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { backToOpener(document.activeElement?.closest(".more")); setMenuFor(null); if (!dialogOpen) setSelecting(false); }
      const t = e.target as HTMLElement | null;
      // Not while typing, with a modifier key, or on a button, link or other control (Enter and Space belong to them).
      const onControl = t && (t.isContentEditable || t.closest?.("input, textarea, select, button, a[href], summary, [contenteditable], [role=button], [role=menuitem], [role=tab], [role=textbox], [role=checkbox], [role=switch]"));
      if (e.key === "/" && !onControl && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing) { e.preventDefault(); searchRef.current?.focus(); }
    };
    const onClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.(".more")) setMenuFor(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("click", onClick); };
  }, [dialogOpen]);

  // The items in view: everything, items in no folder, or one folder (with or without its subfolders;
  // a search always looks inside subfolders too).
  const searching = filters.q.trim() !== "";
  const scoped = useMemo(() => {
    if (!scope) return docs;
    if (scope === UNFILED) return docs.filter((d) => folderOfDoc(tree, d) === NO_FOLDER);
    if (!includeSub && !searching) return docs.filter((d) => folderOfDoc(tree, d) === scope);
    const inside = subtree(tree, scope);
    return docs.filter((d) => inside.has(folderOfDoc(tree, d)));
  }, [docs, scope, tree, includeSub, searching]);

  const genreCounts = useMemo(() => {
    const c: Record<string, number> = {};
    scoped.forEach((d) => (c[d.genre] = (c[d.genre] || 0) + 1));
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }, [scoped]);

  // The words of a long book aren't in the list: they are looked up while the other results already show.
  const [inside, setInside] = useState<{ q: string; found: Map<string, string> }>({ q: "", found: new Map() });
  const looking = searching && inside.q !== filters.q && docs.some((d) => d.apart);
  useEffect(() => {
    if (!searching || !docs.some((d) => d.apart)) return;
    const stop = new AbortController(), q = filters.q;
    longMatches(q, docs, stop.signal).catch(() => new Map<string, string>())
      .then((found) => { if (!stop.signal.aborted) setInside({ q, found }); });
    return () => stop.abort();
  }, [searching, filters.q, docs]);

  const rows = useMemo(() => {
    const matched = scoped.map((d) => ({ d, m: matchDoc(d, filters, inside.q === filters.q ? inside.found.get(d.id) : undefined) })).filter((r) => r.m);
    const order = new Map(sortDocs(matched.map((r) => r.d), filters.sort).map((d, i) => [d.id, i]));
    return matched.sort((a, b) => order.get(a.d.id)! - order.get(b.d.id)!);
  }, [scoped, filters, inside]);

  // What was just added is always drawn, wherever it stands in the list.
  const upTo = Math.max(many, fresh ? rows.findIndex((r) => r.d.id === fresh) + 1 : 0);
  manyNow.current = upTo; // the way back needs as many rows as were drawn, or the place isn't there

  // What a search or a filter leaves is also said, a moment after the typing. Opening the screen says nothing.
  const [atFirst] = useState(filters), [said, setSaid] = useState("");
  useEffect(() => {
    setSaid("");
    if (filters === atFirst || looking) return;
    const t = setTimeout(() => setSaid(rows.length ? `${rows.length} ${rows.length === 1 ? "item" : "items"}` : "Nothing matches"), 700);
    return () => clearTimeout(t);
  }, [filters, rows.length, looking, atFirst]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const activeFilters = (filters.type !== "all" ? 1 : 0) + (filters.status !== "any" ? 1 : 0) + (filters.genre !== "all" ? 1 : 0);
  const panelOpen = showFilters;

  const toggleSelect = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const visibleIds = rows.map((r) => r.d.id);
  const allPicked = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  async function changeGenre(d: Doc, genre: string) {
    setMenuFor(null);
    try {
      await updateDoc(d.id, { genre, userSet: { ...d.userSet, genre: true } });
      toast(`Moved to ${genre}`);
    } catch (err) { toast(`Couldn’t save. ${messageFor(err)}`, true); }
  }

  async function remove(d: Doc) {
    if (!confirm(removeQuestion(d))) return;
    setMenuFor(null);
    await removeItem(d.id);
  }

  // AI manager: sort everything again, keeping the genre and tags the person chose (doc.userSet).
  async function resort() {
    setResorting(true); setMenuFor(null);
    let kept = 0, changed = 0;
    try {
      for (const d of docs) {
        // A long text isn't in the list: it is read here.
        const ai = classify({ title: d.title, text: (d.apart ? (await getDoc(d.id))?.text : d.text) || "" });
        const mine = d.userSet || {};
        const patch: Partial<Doc> = {};
        if (!mine.genre && ai.genre !== d.genre) patch.genre = ai.genre;
        if (!mine.tags && String(ai.tags) !== String(d.tags || [])) patch.tags = ai.tags;
        if (!d.summary && ai.summary) patch.summary = ai.summary;
        if (mine.genre || mine.tags) kept++;
        if (Object.keys(patch).length) { await updateDoc(d.id, patch); changed++; }
      }
      toast(`Re-sorted ${docs.length} item${docs.length === 1 ? "" : "s"}${kept ? `; kept your own choices on ${kept}` : ""}${changed ? "" : " (nothing changed)"}`);
    } catch (err) {
      toast(`Couldn’t finish re-sorting. ${messageFor(err)}`, true);
    } finally { setResorting(false); }
  }

  let list: ReactNode;
  if (loaded === NOT_READY) list = <p className="muted loading">Opening your library…</p>;
  else if (loaded instanceof Error) {
    list = <Empty title="Couldn’t open your library">This browser’s storage is blocked or unavailable, so your saved items can’t be shown. Allow site data for this page, then reload.</Empty>;
  } else if (!rows.length) {
    const addHref = hrefFor.add(undefined, folder?.id);
    if (looking) list = <p className="muted loading" role="status">Looking inside your books…</p>;
    else if (scoped.length || searching) list = <Empty title="Nothing matches">{activeFilters ? "Try other words or clear the filters." : "Try other words."}</Empty>;
    else if (folder) {
      const sub = (tree.children.get(folder.id) || []).length;
      list = (
        <Empty title={sub && !includeSub ? "No items directly in this folder" : "This folder is empty"}>
          {sub && !includeSub ? <>Open a folder above, or <button className="linkish" type="button" onClick={() => { setIncludeSub(true); prefs.set(KEYS.includeSub, "1"); }}>show items in its folders too</button>. </> : null}
          Move items here with “Move to folder” in any item’s ⋯ menu{" "}
          <span className="hide-sm">(or drag them onto a folder)</span>, or <a href={addHref}>add something new</a>.
        </Empty>
      );
    } else if (scope === UNFILED) list = <Empty title="Everything is in a folder">Nice and tidy.</Empty>;
    else list = null;
  } else {
    list = rows.slice(0, upTo).map(({ d, m }) => {
      const where = folderOfDoc(tree, d);
      return (
        <Item key={d.id} d={d} details={hrefFor.item(d.id, scope ? { folder: scope } : undefined)} snippet={m!.snippet} told={m!.summary} hl={counts.get(d.id)} fresh={fresh === d.id}
          folderLabel={where && where !== scope ? pathLabel(tree, where) : ""}
          selecting={selecting} picked={selected.has(d.id)} onPick={() => toggleSelect(d.id)}
          dragIds={() => (selected.has(d.id) ? [...selected] : [d.id])}
          menuOpen={menuFor === d.id}
          onMenu={() => { if (resorting) return toast("Re-sorting your library. Try again in a moment."); setMenuFor(menuFor === d.id ? null : d.id); }}
          onMove={() => { backToOpener(document.activeElement?.closest(".more")); setMenuFor(null); actions.open({ kind: "move-docs", ids: [d.id], from: folderOfDoc(tree, d) }); }}
          onGenre={(g) => changeGenre(d, g)} onRemove={() => remove(d)} />
      );
    });
  }

  const added = [...docs.map((d) => d.addedAt), ...notes.map((n) => n.created)].filter((t) => t > 0);
  const oldest = added.reduce((a, b) => Math.min(a, b), added[0] || 0);
  const blank = Array.isArray(loaded) && !docs.length && !notes.length && !scope;
  const hasFolders = tree.byId.size > 0;
  const title = folder ? folder.name : scope === UNFILED ? "Not in a folder" : "Library";
  const subCount = folder ? (tree.children.get(folder.id) || []).length : 0;

  const home = shown && !scope && !searching;
  const items = (!blank || searching) && (!home || docs.length > 0) && (
    <div id="library-list">
      <div className="filters">
        {home && !panelOpen ? <>
          <h2 className="sr">Saved readings</h2>
          <div className="inbox-tabs" role="group" aria-label="Reading status">
            {([["any", "All"], ["unread", "Unread"], ["reading", "Reading"], ["finished", "Finished"]] as const).map(([status, label]) =>
              <button key={status} type="button" aria-pressed={filters.status === status} onClick={() => set({ status })}>{label}</button>
            )}
          </div>
        </> : <h2>{searching ? "Search results" : "Saved readings"}</h2>}
        <span className="sp" />
        <button type="button" className="chip fbtn" aria-expanded={panelOpen} onClick={() => setShowFilters(!panelOpen)}>
          <Icon name="filter" />Filters{activeFilters > 0 && <span className="n">{activeFilters}</span>}<Icon name="chevron" />
        </button>
        {subCount > 0 && (
          <button type="button" className="chip" aria-pressed={includeSub || searching} disabled={searching}
            title={searching ? "Searches always look inside folders" : undefined}
            onClick={() => { const v = !includeSub; setIncludeSub(v); prefs.set(KEYS.includeSub, v ? "1" : "0"); }}>
            Include items in folders inside
          </button>
        )}
        {rows.length > 0 && (
          <button type="button" className="btn sm" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setSelected(new Set()); }}>
            <Icon name="select" />{selecting ? "Done" : "Select"}
          </button>
        )}
      </div>

      {panelOpen && (
        <div className="card fpanel">
          <div className="frow"><span className="flabel">Type</span>
            <div className="seg tabs" role="group" aria-label="Type">
              {([["all", "All"], ["article", "Articles"], ["book", "Books"], ["pdf", "PDFs"]] as const).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={filters.type === v} onClick={() => set({ type: v })}>{l}</button>
              ))}
            </div>
            <span className="sp" />
            <label className="field sort"><span className="sort-word">Sort</span>
              <select aria-label="Sort" value={filters.sort} onChange={(e) => { const v = e.target.value as Filters["sort"]; prefs.set(KEYS.sort, v); set({ sort: v }); }}>
                <option value="recent">Recently added</option>
                <option value="opened">Recently opened</option>
                <option value="title">Title</option>
                <option value="progress">Progress</option>
                <option value="length">Length</option>
              </select>
            </label>
          </div>
          <div className="frow"><span className="flabel">Status</span>
            <div className="seg" role="group" aria-label="Status">
              {([["any", "Any"], ["unread", "Unread"], ["reading", "Reading"], ["finished", "Finished"]] as const).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={filters.status === v} onClick={() => set({ status: v })}>{l}</button>
              ))}
            </div>
            <span className="sp" />
            {activeFilters > 0 && (
              <button className="btn sm ghost" type="button" onClick={() => set({ type: "all", status: "any", genre: "all" })}>Clear filters</button>
            )}
            {docs.length > 0 && (
              <button className="btn sm ghost" type="button" onClick={resort} disabled={resorting}
                title="Sorts everything into genres again. Genres and tags you chose yourself are kept.">
                <Icon name="sparkles" />{resorting ? "Re-sorting…" : "Re-sort library"}
              </button>
            )}
          </div>
          {genreCounts.length > 0 && (
          <div className="frow"><span className="flabel">Genre</span>
            <div className="genres" role="group" aria-label="Genre">
              <button type="button" className="chip" aria-pressed={filters.genre === "all"} onClick={() => set({ genre: "all" })}>
                All genres <span className="n">{scoped.length}</span>
              </button>
              {genreCounts.map(([g, n]) => (
                <button key={g} type="button" className="chip" aria-pressed={filters.genre === g} style={{ "--c": genreColor(g) } as CSSProperties}
                  onClick={() => set({ genre: g })}>
                  <span className="dot" />{g} <span className="n">{n}</span>
                </button>
              ))}
            </div>
          </div>
          )}
        </div>
      )}

      {searching && <p className="everywhere"><a href={hrefFor.explore({ q: filters.q.trim() })}><Icon name="search" /><span>Search everywhere for “{filters.q.trim()}”</span></a></p>}

      <div className={`list${rows.length ? " is-table" : ""}`}>
        {rows.length > 0 && <div className="lhead" aria-hidden="true"><span>Title</span><span>Genre</span><span>Length</span><span>Status</span></div>}
        {list}
      </div>
      {rows.length > upTo && <ShowMore left={rows.length - upTo} onMore={(all) => setGrown({ scope, filters, many: all ? rows.length : upTo * 2 })} />}
    </div>
  );

  return (
    <main className="wrap page library">
      <Crumbs tree={tree} current={scope} />
      <div className="hero">
        <div>
          <h1>{title}</h1>
          {scoped.length > 0 && <p className="count">{scoped.length} {scoped.length === 1 ? "item" : "items"}</p>}
        </div>
        <div className="hero-actions">
          <label className="search">
            <Icon name="search" />
            <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder={folder ? `Search in “${folder.name}”` : "Search your library"} aria-label="Search the library" />
          </label>
          {folder ? (
            <>
              <button className="btn" type="button" onClick={() => actions.open({ kind: "new", parentId: folder.id })}><Icon name="folder-plus" /><span>New folder</span></button>
              <FolderMenu folder={folder} onAction={actions.act} label="Folder" />
            </>
          ) : !scope && !blank ? (
            <button className="btn only-slim" type="button" onClick={() => actions.open({ kind: "new", parentId: NO_FOLDER })}><Icon name="folder-plus" /><span>New folder</span></button>
          ) : null}
          <PlayAll docs={rows.map((r) => r.d)} />
          {!scope && docs.length > 0 && <a className="btn primary library-add" href={hrefFor.add()}><Icon name="plus" />Add to library</a>}
          {scope && <a className="btn primary hide-sm" href={hrefFor.add(undefined, folder?.id)}><Icon name="plus" /><span>Add</span></a>}
        </div>
      </div>

      <div className={folder ? undefined : "only-slim"}>
        <FolderTiles tree={tree} counts={itemCounts} under={folder ? folder.id : NO_FOLDER} onAction={actions.act} onDropDocs={actions.drop}
          showUnfiled={scope === "" && hasFolders && (itemCounts.get(NO_FOLDER) || 0) > 0} />
      </div>

      {!folder && <div className="only-slim"><BackupReminder oldest={oldest} /></div>}

      {!selecting && <LaterBar docs={folder ? scoped : docs} folder={!!folder} />}
      {home && blank && <Welcome />}
      {home && !blank && <>
        {!docs.length && <LibraryActions />}
        {!selecting && !activeFilters && <PickUp docs={docs} notes={notes} />}
        {!docs.length && <p className="no-readings">Articles, books and PDFs you add will appear here.</p>}
      </>}
      {items}
      <p className="sr" role="status">{said}</p>

      {selecting && (
        <div className="bulk" role="region" aria-label="Selected items">
          <b>{selected.size} selected</b>
          <button className="btn sm ghost" type="button" onClick={() => setSelected(allPicked ? new Set() : new Set(visibleIds))}>{allPicked ? "Select none" : "Select all"}</button>
          <span className="sp" />
          {selected.size === 2 && <a className="btn sm ghost" href={hrefFor.explore({ compare: [...selected].join(",") })}>Compare</a>}
          <button className="btn sm primary" type="button" disabled={!selected.size}
            onClick={() => actions.open({ kind: "move-docs", ids: [...selected], from: folder ? folder.id : NO_FOLDER, done: () => { setSelected(new Set()); setSelecting(false); } })}>
            <Icon name="folder-move" />Move to folder
          </button>
          <button className="btn sm ghost" type="button" onClick={() => { setSelecting(false); setSelected(new Set()); }}>Cancel</button>
        </div>
      )}
      {actions.dialogs}
    </main>
  );
}

function Item(props: {
  d: Doc; details: string; snippet: Piece[]; told?: boolean; hl?: HlCount; fresh: boolean; menuOpen: boolean; folderLabel: string;
  selecting: boolean; picked: boolean; onPick: () => void; dragIds: () => string[];
  onMenu: () => void; onMove: () => void; onGenre: (g: string) => void; onRemove: () => void;
}) {
  const { d, hl } = props;
  const menu = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    if (!props.menuOpen) return setUp(false);
    const r = menu.current?.getBoundingClientRect();
    // 76px keeps clear of the phone's bottom bar
    if (r && r.bottom > window.innerHeight - 76 && r.top - r.height - 52 > 0) setUp(true);
  }, [props.menuOpen]);
  return (
    <div className={`item${props.fresh ? " fresh" : ""}${props.picked ? " picked" : ""}`} data-id={d.id} style={{ "--c": genreColor(d.genre) } as CSSProperties}
      draggable={CAN_DRAG} onDragStart={(e) => {
        const ids = props.dragIds();
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
        e.dataTransfer.effectAllowed = "move";
      }}>
      <div className="inbox-source">
        <span>{d.siteName || d.genre || kindLabel(d.kind)}</span>
        <time dateTime={new Date(d.addedAt).toISOString()}>{ago(d.addedAt)}</time>
        {statusOf(d) === "unread" && <i role="img" aria-label="Unread" />}
      </div>
      <Cover d={{ ...d, leadImage: imageFor(d) }} />
      <div className="body">
        <h3><a className="open" href={hrefFor.read(d.id)} draggable={false}
          lang={otherLang(d.lang)} onClick={props.selecting ? (e) => { e.preventDefault(); props.onPick(); } : undefined}>{d.title}</a></h3>
        {props.snippet.length ? <Snippet pieces={props.snippet} lang={otherLang(d.lang)} /> :
          <p className="snippet" lang={otherLang(d.lang)}>{d.text.slice(0, 220)}</p>}
        {props.told && <SummaryBy doc={d} />}
        <div className="meta">
          {d.author && <span>{d.author}</span>}
          <span>{kindLabel(d.kind)}</span>
          {props.folderLabel && <span className="infolder"><Icon name="folder" />{props.folderLabel}</span>}
          {hl && hl.highlights > 0 && (
            <span>{hl.highlights} highlight{hl.highlights === 1 ? "" : "s"}{hl.notes ? `, ${hl.notes} note${hl.notes === 1 ? "" : "s"}` : ""}</span>
          )}
        </div>

      </div>
      <div className="cells">
        <span className="cell">{d.genre && <span className="genre">{d.genre}</span>}</span>
        <span className="cell len">{lengthLabel(d)}</span>
        <span className="cell reading-status" style={{ "--progress": Math.round(d.progress * 100) + "%" } as CSSProperties}><StatusPill d={d} /></span>
      </div>
      <div className="right">
        {props.selecting && (
          <input className="pick" type="checkbox" checked={props.picked} onChange={props.onPick} aria-label={`Select “${d.title}”`} />
        )}
        <a className="btn ghost icon hide-sm" hidden={props.selecting} href={props.details} draggable={false} aria-label={`Details of “${d.title}”`} title="Details"><Icon name="info" /></a>
        <span className="more" hidden={props.selecting}>
          <button className="btn ghost icon" type="button" aria-label={`More actions for “${d.title}”`} aria-expanded={props.menuOpen} onClick={props.onMenu}>
            <Icon name="more" />
          </button>
          {props.menuOpen && (
            <div ref={menu} className={`menu${up ? " up" : ""}`}>
              <a href={hrefFor.read(d.id)}><Icon name="book" />Read</a>
              <a href={props.details}><Icon name="info" />Details</a>
              <a href={hrefFor.read(d.id, { do: "overview" })}><Icon name="bulb" />What is this about?</a>
              <button type="button" onClick={props.onMove}><Icon name="folder-move" />Move to folder…</button>
              <label htmlFor={`g-${d.id}`}>Genre</label>
              <select id={`g-${d.id}`} value={d.genre} onChange={(e) => props.onGenre(e.target.value)}>
                {[...new Set([...GENRES, d.genre].filter(Boolean))].map((g) => <option key={g}>{g}</option>)}
              </select>
              <button className="danger" type="button" onClick={props.onRemove}><Icon name="trash" />Remove from library</button>
            </div>
          )}
        </span>
      </div>
    </div>
  );
}
