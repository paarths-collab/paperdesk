// Search in everything: one field, and below it what was found, grouped by what it is. Without words: ways to look around.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { holdSearch } from "../../lib/find";
import { isQuestion } from "../../lib/libraryAsk";
import AskScreen from "../ask/AskScreen";
import { Icon } from "../icons";
import { hrefFor, navigate, type Route } from "../router";
import { asks, isScoped, linkTo, LONGEST, viewOf } from "./address";
import { Browse } from "./Browse";
import { Kinds, Where } from "./Filters";
import { Nothing } from "./Nothing";
import { addRecent } from "./recent";
import { Results } from "./Results";
import { countOf, totalOf, useResults } from "./useResults";
import "./explore.css";

/** Typing settles for a moment before the search goes on (ms). */
const SETTLE = 130;
/** A search that was looked at for this long is worth remembering, even when nothing was opened (ms). */
const LOOKED = 3000;
/** On a phone the keyboard would cover half of the screen: there the field waits for a tap. */
const touch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Where you were on this page when you left it by one of its links. Kept with the entry in the browser's history, so
 *  Back finds it and a new visit doesn't. */
interface Place { address: string; top: number; link: string }
const placeHere = (address: string): Place | null => { const p = (history.state as { explore?: Place } | null)?.explore; return p?.address === address ? p : null; };
const keepPlace = (explore: Place) => history.replaceState({ ...history.state, explore }, "");

/** Explore is the search, and the place to ask the library or to set two items side by side. */
export default function Explore({ route }: { route: Route }) {
  const asking = route.params.has("ask") || route.params.has("compare");
  return asking ? <AskScreen key={route.params.toString()} route={route} /> : <Search route={route} />;
}

function Search({ route }: { route: Route }) {
  const view = useMemo(() => viewOf(route.params), [route]), here = linkTo(view);
  const { found, looking, failed, more, again } = useResults(view, here);
  const [text, setText] = useState(view.q);
  const box = useRef<HTMLElement>(null), field = useRef<HTMLInputElement>(null), now = useRef(view), arrived = useRef("");
  /** The words and the address that typing led to last, and the search that waits for the typing to settle. */
  const typed = useRef({ q: view.q, address: here, timer: 0 });

  /** Back to the field, when what had the focus is gone. */
  const toField = () => { if (!touch()) field.current?.focus({ preventScroll: true }); };

  useEffect(() => holdSearch(), []);
  // An older link ("#/?search=1&q=…") shows the address that this search has now.
  useEffect(() => { if (!location.hash.startsWith("#/explore")) navigate(here, { replace: true }); }, [here]);

  // ── Typing: the address follows, and the search follows the address ──
  const go = (words: string) => {
    clearTimeout(typed.current.timer);
    const next = { ...now.current, q: words.trim() };
    if (!asks(next)) next.kind = "all"; // nothing is left of the last search
    typed.current = { q: next.q, address: linkTo(next), timer: 0 };
    if (typed.current.address !== linkTo(now.current)) navigate(typed.current.address, { replace: true });
  };
  const type = (words: string) => {
    setText(words);
    clearTimeout(typed.current.timer);
    typed.current.timer = window.setTimeout(() => go(words), words.trim() ? SETTLE : 0);
  };
  useEffect(() => () => clearTimeout(typed.current.timer), []);
  useLayoutEffect(() => {
    now.current = view;
    if (view.q === typed.current.q) return;
    clearTimeout(typed.current.timer); // Back, or a link: the field follows
    typed.current.q = view.q;
    setText(view.q);
  }, [view]);

  // ── Coming here, and coming back ──
  const shown = !!found || !asks(view);
  useLayoutEffect(() => {
    if (arrived.current === here || (!shown && placeHere(here))) return;
    const first = !arrived.current, place = placeHere(here);
    arrived.current = here;
    if (!first && typed.current.address === here && !place) return; // it was typed: nothing moves
    typed.current.address = "";
    document.documentElement.scrollTop = place?.top ?? 0;
    const link = place && [...box.current!.querySelectorAll<HTMLElement>("[data-hit]")].find((a) => a.getAttribute("href") === place.link);
    if (link) link.focus({ preventScroll: true });
    else if (first) toField();
    else if (!first && (!document.activeElement || document.activeElement === document.body)) box.current?.querySelector<HTMLElement>("h2[tabindex]")?.focus({ preventScroll: true });
  });

  // ── Recent searches ──
  const total = found ? totalOf(found, view) : 0;
  useEffect(() => {
    if (!view.q || looking || !total) return;
    const t = setTimeout(() => addRecent(view.q), LOOKED);
    return () => clearTimeout(t);
  }, [view.q, looking, total]);
  const pressed = (e: MouseEvent) => {
    const link = (e.target as Element).closest<HTMLElement>("a[data-hit]");
    if (!link) return;
    addRecent(view.q);
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) keepPlace({ address: here, top: window.scrollY, link: link.getAttribute("href") || "" });
  };

  // ── Keys: down into the results and between them, up and Escape back to the field, "/" from anywhere ──
  const hits = () => [...box.current!.querySelectorAll<HTMLElement>("[data-hit]")];
  const move = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.nativeEvent.isComposing) return;
    const inField = e.target === field.current, list = hits(), at = list.indexOf(e.target as HTMLElement);
    if (inField && e.key === "Enter") { go(text); addRecent(text); if (touch()) field.current!.blur(); return; }
    if (!inField && at < 0) return;
    const to = e.key === "ArrowDown" ? list[at + 1] : e.key === "ArrowUp" ? (inField ? null : list[at - 1] ?? field.current)
      : !inField && e.key === "Home" ? list[0] : !inField && e.key === "End" ? list.at(-1) : !inField && e.key === "Escape" ? field.current : null;
    if (!to) return;
    e.preventDefault();
    to.focus();
    if (to === field.current) field.current!.select();
  };
  useEffect(() => {
    const slash = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || (e.target as Element).closest?.("input, textarea, select, [contenteditable], dialog, [role=dialog]")) return;
      e.preventDefault();
      field.current?.focus();
      field.current?.select();
    };
    document.addEventListener("keydown", slash);
    return () => document.removeEventListener("keydown", slash);
  }, []);

  const done = !!found && found.done && !looking, none = done && !total, shownKind = !found ? 0 : view.kind === "all" ? total : countOf(found, view.kind, view);
  const state = !asks(view) || none ? "" : found && !found.done && found.of > 0 ? `Looking inside your books… ${found.looked} of ${found.of}` : done ? `${shownKind} ${shownKind === 1 ? "result" : "results"}` : "";
  return (
    <main className="wrap page xp" ref={box} onKeyDown={move} onClickCapture={pressed}>
      <h1>Explore</h1>
      <form className="xp-field" role="search" onSubmit={(e) => e.preventDefault()}>
        <Icon name="search" />
        <input ref={field} type="search" value={text} onChange={(e) => type(e.target.value)} placeholder="Search everything you saved" aria-label="Search everything"
          maxLength={LONGEST} enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false} />
        {text && <button type="button" aria-label="Clear the search" onClick={() => { type(""); field.current?.focus(); }}><Icon name="x" /></button>}
      </form>
      {!asks(view) ? <Browse onGone={toField} /> : <>
        {!none && <Kinds view={view} found={found} />}
        <div className="xp-state"><p aria-hidden="true">{state}</p><Where view={view} found={found} /></div>
        <p className="sr" role="status">{none ? `Nothing found${view.q && ` for “${view.q}”`}.` : done ? `${state}${view.q && ` for “${view.q}”`}.` : ""}</p>
        {failed && <p className="xp-wait" role="alert">The search stopped before it was done. <button type="button" className="linkish" onClick={() => { again(); toField(); }}>Try again</button></p>}
        <div className="xp-results">
          {isQuestion(view.q) && <a className="xp-row xp-ask" data-hit href={hrefFor.explore({ ask: view.q })}>
            <span className="xp-icon"><Icon name="sparkles" /></span><span className="xp-body"><b dir="auto">Ask your library: {view.q}</b></span>
          </a>}
          {found && <Results view={view} found={found} looking={looking} onMore={more} />}
          {none ? <Nothing view={view} address={here} empty={!found.of && !isScoped(view.scope)} /> : done && view.kind !== "all" && !countOf(found, view.kind, view) && (
            <div className="xp-nothing"><h2 tabIndex={-1}>Nothing of this kind</h2><p><a data-hit href={linkTo({ ...view, kind: "all" })}>Show everything found</a></p></div>
          )}
        </div>
      </>}
    </main>
  );
}
