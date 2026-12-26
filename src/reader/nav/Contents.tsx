// The contents of an item: what is behind you, where you are and what is still to come, with the bookmarks on top.
// The same list in both looks: a sheet in Pocket, a drawer (or a pane that stays) in Studio.
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { inMinutes } from "../../lib/reading";
import { useCommand, useKitEvent, useReader, type Reader } from "../reader";
import { Sheet } from "../sheet";
import { Icon } from "../shared";
import { bookmarkAt, bookmarkTitle, goToBookmark, nameBookmark, placeToMark, takeAway, toggleBookmark, useBookmarks, type Placed } from "./bookmarks";
import { countIn, hasHeadings, indexAt, LONG, minutesIn, outlineOf, toShow, type Entry } from "./outline";
import { calm, goToSection, placeNow } from "./place";
import "./nav.css";

/** "About 12 minutes left". */
function timeLeft({ api, progress: { pct, left } }: Pick<Reader, "api" | "progress">): string {
  if (pct > 0.98) return "You’ve reached the end";
  const n = pct ? left : api?.totalMinutes ?? left;
  return n <= 1 ? "About a minute left" : n < 60 ? `About ${n} minutes left` : `About ${inMinutes(n)} left`;
}

/** Calls `fn` a moment after the page moved, however long it goes on moving, and about once a second while someone reads (a guide or a voice can go on without it moving). Never on every step of a scroll: a long book has to move freely. */
const AFTER_MOVE_MS = 150;
function useFollow(fn: () => void): void {
  const { attention } = useReader(), latest = useRef(fn), wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  latest.current = fn;
  useKitEvent("move", () => { wait.current ??= setTimeout(() => { wait.current = undefined; latest.current(); }, AFTER_MOVE_MS); });
  useEffect(() => attention?.on(() => latest.current()), [attention]);
  useEffect(() => () => clearTimeout(wait.current), []);
}

interface Here { i: number; left: number }
/** Which entry someone is in, and the minutes left in it. Followed only while the list is on screen. */
function useHere(entries: Entry[]): Here {
  const r = useReader();
  const look = (): Here => {
    const at = placeNow(r), i = indexAt(entries, at), e = entries[i], length = r.api?.text().length ?? 0;
    if (!e || !length) return { i, left: 0 };
    return { i, left: Math.max(1, Math.round(((e.end - Math.max(at, e.start)) / length) * (r.api?.totalMinutes ?? 1))) };
  };
  const [here, set] = useState(look);
  useFollow(() => set((old) => { const now = look(); return now.i === old.i && now.left === old.left ? old : now; }));
  return here;
}

/** The part of the page the list scrolls in: the sheet's or the drawer's. */
const scrollerOf = (el: Element) => el.closest<HTMLElement>(".rx-body, .nv-scroll");
/** Moves the list, never the page, so the entry you are in can be seen. */
function showCurrent(box: HTMLElement | null, smooth = false): void {
  const el = box?.querySelector<HTMLElement>("[aria-current]"), scroller = box && scrollerOf(box);
  if (!el || !scroller) return;
  const view = scroller.getBoundingClientRect(), it = el.getBoundingClientRect(), from = box.querySelector(".nv-tools")?.getBoundingClientRect().height ?? 0;
  if (it.top >= view.top + from && it.bottom <= view.bottom - 24) return;
  scroller.scrollTo?.({ top: scroller.scrollTop + it.top - view.top - Math.max(from + 8, view.height * 0.35), behavior: smooth && !calm() ? "smooth" : "auto" });
}

/** The arrow keys go from entry to entry, Home and End to the first and last. */
function moveFocus(e: KeyboardEvent<HTMLElement>): void {
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(".nv-go")], i = all.indexOf(e.target as HTMLElement);
  const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
  if (i < 0 || to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  e.stopPropagation();
  all[Math.min(all.length - 1, Math.max(0, to))].focus();
}

/** The place a bookmark would mark, and whether there is one on it already. What the list is in covers the words, so the place is looked up before it opens, and again only when the page has moved. */
function useMarkPlace(marks: Placed[], docked: boolean) {
  const r = useReader(), [began] = useState(() => ({ y: window.scrollY, place: placeToMark(r) }));
  const place = () => (docked || Math.abs(window.scrollY - began.y) > 1 ? placeToMark(r) : began.place);
  const [marked, set] = useState(false), look = () => set(marks.length > 0 && !!bookmarkAt(r, marks, place()));
  useLayoutEffect(look, [marks]); // eslint-disable-line react-hooks/exhaustive-deps
  useFollow(look);
  return { place, marked };
}

/** The list with everything around it. `done` closes what it is in; one that stays open (`docked`) follows the reading. */
function ContentsList({ done, docked = false }: { done(): void; docked?: boolean }) {
  const r = useReader(), { api, list } = r, box = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  const entries = api ? outlineOf(api) : [], here = useHere(entries), marks = useBookmarks(), { place, marked } = useMarkPlace(marks, docked);
  const [query, setQuery] = useState("");
  const show = useMemo(() => toShow(entries, here.i, query), [entries, here.i, query]);
  const counts = useMemo(() => countIn(entries, (api?.highlights ?? []).flatMap((h) => (h._pos ? [h._pos[0]] : [])).sort((a, b) => a - b)), [api, entries, list]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => showCurrent(box.current), []);
  // A pane that stays open keeps up with the reading, unless someone is busy in it.
  useEffect(() => {
    const el = box.current;
    if (docked && el && !el.matches(":hover") && !el.contains(document.activeElement)) showCurrent(el, true);
  }, [docked, here.i]);
  // Closed first: where someone was reading is looked up on the page, which must not be covered then.
  const leave = (go: () => void) => { flushSync(done); go(); };
  const goTo = useRef((_i: number) => {});
  goTo.current = (i) => leave(() => goToSection(r, entries[i]));
  const onGo = useCallback((i: number) => goTo.current(i), []);
  if (!api) return null;
  const found = query.trim(), long = entries.length > LONG, listed = hasHeadings(entries);
  return (
    <div className="nv" ref={box}>
      <div className="nv-tools">
        <div className="nv-line">
          <button type="button" className="rx-btn nv-mark" data-on={marked} data-first={!listed || undefined} onClick={() => toggleBookmark(r, place())}>
            <Icon name="bookmark" />{marked ? "Remove bookmark" : "Bookmark this place"}
          </button>
          {long && !!marks.length && !found && <button type="button" className="nv-link" onClick={() => showMarks(box.current)}>{marks.length === 1 ? "1 bookmark" : `${marks.length} bookmarks`}</button>}
        </div>
        {long && (
          <div className="nv-finder">
            <input
              ref={field} className="rx-field nv-find" type="search" value={query} placeholder="Find a section" aria-label="Find a section" autoComplete="off" spellCheck={false} enterKeyHint="go"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && found && show.length) onGo(show[0]);
                if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); setQuery(""); }
              }}
            />
            {query && <button type="button" className="nv-icon" aria-label="Clear" title="Clear" onClick={() => { setQuery(""); field.current?.focus(); }}><Icon name="x" /></button>}
          </div>
        )}
        <p className="nv-hidden" role="status">{found && `${show.length} found`}</p>
      </div>
      {!found && <Bookmarks marks={marks} leave={leave} />}
      {!found && listed && !!marks.length && <h3 className="nv-h">Sections</h3>}
      {listed && (
        <ol className="nv-list" onKeyDown={moveFocus}>
          {show.map((i) => <Row key={i} i={i} entry={entries[i]} state={stateOf(entries, i, here.i)} minutes={minutesIn(entries[i], api.text().length, api.totalMinutes)} left={i === here.i ? here.left : 0} marked={counts[i]} onGo={onGo} />)}
        </ol>
      )}
      {/* A text without headings has no list, but there is still a way through it. */}
      {!listed && <p className="nv-note">This text has no headings, so there is no list of sections. A bookmark can keep a place for you instead.</p>}
      {!listed && <div className="nv-bar" aria-hidden="true"><span style={{ width: `${Math.round(r.progress.pct * 100)}%` }} /></div>}
      {found && !show.length && <p className="nv-note">No section has “{found}” in its title.</p>}
      {(!listed || (found && !show.length)) && <button type="button" className="rx-btn is-quiet nv-search" onClick={() => leave(() => r.run("search"))}><Icon name="search" />Search the text</button>}
    </div>
  );
}

/** In a long list the bookmarks are far above the entry you are in. */
function showMarks(box: HTMLElement | null): void {
  if (box) scrollerOf(box)?.scrollTo?.({ top: 0 });
  box?.querySelector<HTMLElement>(".nv-marks .nv-go")?.focus({ preventScroll: true });
}

type State = "behind" | "in" | "here" | "ahead";
/** "in" is the chapter around the part you are in. */
const stateOf = (entries: Entry[], i: number, here: number): State => (i === here ? "here" : i > here ? "ahead" : entries[i].end > entries[here].start ? "in" : "behind");

/** `left`: minutes left in it, when it is the one someone is in. Drawn again only when something about it changes. */
const Row = memo(function Row({ i, entry, state, minutes, left, marked, onGo }: { i: number; entry: Entry; state: State; minutes: number; left: number; marked: number; onGo(i: number): void }) {
  const here = state === "here", more = left > 0 && left < minutes ? `${inMinutes(left)} left` : "", lights = marked ? `${marked} highlight${marked === 1 ? "" : "s"}` : "";
  const line = [here && "You’re here", more, lights].filter(Boolean).join(" · ");
  return (
    <li>
      <button
        type="button" className="nv-go" data-level={entry.level} data-state={state} aria-current={here ? "location" : undefined} data-first={here || undefined}
        onClick={() => onGo(i)}
      >
        {/* (The spaces between them are for screen readers and for voice control.) */}
        <span className="nv-name"><b>{entry.title}</b>{line && <> <small>{line}</small></>}</span>{" "}
        {!!minutes && <span className="nv-min">{inMinutes(minutes)}</span>}
      </button>
    </li>
  );
});

/** The first few are enough to see at a glance; the rest are one press away. */
const FEW = 3;
function Bookmarks({ marks, leave }: { marks: Placed[]; leave(go: () => void): void }) {
  const r = useReader(), name = useId(), box = useRef<HTMLElement>(null);
  const [all, setAll] = useState(false), [editing, setEditing] = useState("");
  // After changing one, the keyboard goes on from the same bookmark, or from the button above when it is gone.
  const close = () => {
    flushSync(() => setEditing(""));
    (box.current?.querySelector<HTMLElement>(`[data-edit="${editing}"]`) ?? box.current?.parentElement?.querySelector<HTMLElement>(".nv-mark"))?.focus({ preventScroll: true });
  };
  if (!marks.length) return null;
  const some = all || marks.length <= FEW + 1 ? marks : marks.slice(0, FEW);
  return (
    <section className="nv-marks" ref={box} aria-labelledby={name}>
      <h3 className="nv-h" id={name}>Bookmarks</h3>
      <ul onKeyDown={moveFocus}>
        {some.map((b) => {
          const title = bookmarkTitle(b), about = [b.note && b.snippet && `“${bookmarkTitle({ ...b, note: "" }).replace(/[\s.,;:!?…]+$/, "")}…”`, b.section !== title && b.section].filter(Boolean).join(" · ");
          return (
            <li key={b.id}>
              {editing === b.id ? <EditMark mark={b} close={close} /> : (
                <>
                  <button type="button" className="nv-go nv-is-mark" onClick={() => leave(() => goToBookmark(r, b))}>
                    <Icon name="bookmark" /><span className="nv-name"><b>{title}</b>{about && <small>{about}</small>}</span>
                  </button>
                  <button type="button" className="nv-icon" data-edit={b.id} aria-label={`Name or remove the bookmark “${title}”`} title="Name it or remove it" onClick={() => setEditing(b.id)}><Icon name="pencil" /></button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {some.length < marks.length && <button type="button" className="nv-link" onClick={() => setAll(true)}>Show all {marks.length} bookmarks</button>}
    </section>
  );
}

function EditMark({ mark, close }: { mark: Placed; close(): void }) {
  const r = useReader(), [note, setNote] = useState(mark.note), field = useRef<HTMLInputElement>(null), id = useId();
  useEffect(() => { field.current?.focus(); }, []);
  return (
    <form
      className="nv-form" onSubmit={(e) => { e.preventDefault(); if (note.trim() !== mark.note) void nameBookmark(r, mark.id, note); close(); }}
      // Esc leaves the name as it was; the sheet stays open.
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }}
    >
      <label htmlFor={id}>A name or a short note</label>
      <input ref={field} id={id} className="rx-field" value={note} maxLength={140} placeholder={bookmarkTitle({ ...mark, note: "" })} onChange={(e) => setNote(e.target.value)} />
      <div className="nv-line">
        <button type="submit" className="rx-btn is-main">Save</button>
        <button type="button" className="rx-btn is-quiet" onClick={() => { close(); void takeAway(r, mark.id); }}><Icon name="trash" />Remove</button>
      </div>
    </form>
  );
}

/** The list comes in a sheet in Pocket, and in focus mode, where Studio's drawer is out of the way. */
export const inSheet = (r: Pick<Reader, "look">): boolean => r.look === "pocket" || document.documentElement.dataset.focus === "on";
export function ContentsSheet() {
  const r = useReader();
  return <Sheet id="contents" title="Contents" lead={timeLeft(r)}><ContentsList done={() => r.setSheet(null)} /></Sheet>;
}

/** Studio: a drawer beside the rail or, when the layout says so and there is room, a pane that is always there. */
export function ContentsDrawer({ open, docked, onOpen }: { open: boolean; docked: boolean; onOpen(open: boolean): void }) {
  const r = useReader(), box = useRef<HTMLElement>(null), shown = open || docked;
  const enter = useCallback(() => { (box.current?.querySelector<HTMLElement>("[aria-current]") ?? box.current?.querySelector<HTMLElement>("[data-first]"))?.focus({ preventScroll: true }); }, []);
  useCommand("contents", () => {
    if (inSheet(r)) return false;
    // A pane that is always there: the key goes into the list.
    if (docked) enter(); else onOpen(!open);
  });
  // The list is there while the drawer is, and for the moment it takes to slide away.
  const [kept, setKept] = useState(shown);
  useEffect(() => {
    if (shown) { setKept(true); return; }
    const t = setTimeout(() => setKept(false), 300);
    return () => clearTimeout(t);
  }, [shown]);
  useFocusIn(box, open && !docked, enter);
  return (
    <aside
      ref={box} className={`toc${shown ? " is-open" : ""}`} aria-label="Contents" inert={!shown}
      onKeyDown={(e) => { if (e.key === "Escape" && !docked) { e.stopPropagation(); onOpen(false); } }}
    >
      <header className="nv-head">
        <div><h2>Contents</h2><p>{timeLeft(r)}</p></div>
        {!docked && <button type="button" className="nv-icon" aria-label="Close" onClick={() => onOpen(false)}><Icon name="x" /></button>}
      </header>
      <div className="nv-scroll">{(shown || kept) && <ContentsList docked={docked} done={() => { if (!docked) onOpen(false); }} />}</div>
    </aside>
  );
}

/** Focus goes into the drawer when it opens and back to where it was when it closes. */
function useFocusIn(box: RefObject<HTMLElement | null>, open: boolean, enter: () => void): void {
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null, el = box.current, t = setTimeout(enter, 30);
    return () => {
      clearTimeout(t);
      const at = document.activeElement;
      if (before?.isConnected && (!at || at === document.body || el?.contains(at))) before.focus({ preventScroll: true });
    };
  }, [box, open, enter]);
}
