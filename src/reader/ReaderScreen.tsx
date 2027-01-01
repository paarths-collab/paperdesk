// The reading screen: loads one item, picks the Pocket or Studio look, and saves highlights, position,
// progress and "finished" through the repo. Changes from other tabs and devices arrive through useLive.
import { savedGoal } from "../lib/readingGoal";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Doc, Highlight, Layouts, Position, Settings } from "../lib/types";
import { deviceName, dropOtherPlace, getDoc, getPosition, getSettings, listHighlights, listWords, markOpened, putHighlight, quotedHighlightIds, removeHighlight, setPosition, setSettings, updateDoc } from "../lib/repo";
import { useLive } from "../lib/useLive";
import { isLater } from "../lib/bring/lists/mark";
import { NotYet } from "../ui/later/NotYet";
import { readFurther } from "../lib/joinRows";
import { applyAppearance, mirrorAppearance, pickLook, POCKET_BELOW } from "./appearance";
import { type HighlightOp, type KitApi, type MeaningAnswer, type MeaningAsk, type SavedSpot } from "./kit";
import { Notices, type Offer } from "./dock";
import { askMeaning } from "./meaning";
import { passageWords } from "../lib/highlightWords";
import { PocketView } from "./PocketView";
import { StudioView } from "./StudioView";
import { forgetAsk } from "./ask/talk";
import type { Jump, ViewProps } from "./shared";
import type { Start } from "./reader";
import { followLink } from "./nav/links";
import { isCommand } from "../lib/commands";
import { wayBack } from "../ui/router";
import type { Visit } from "../lib/presets";
import { deviceWidth, layoutsOf, sizeFor } from "./layouts";
import { usePictures } from "./assets";
import { dropHighlight, saveHighlight } from "./highlightSaves";
import { GONE } from "../lib/gone";
import { looseDoc } from "../lib/feeds/loose";
import { useLooseItem } from "./loose";
import { errorCode } from "../ui/errors";
import { BringBack, useInTrash } from "../ui/BringBack";
import { Beside, useBesideNotice } from "./beside/Beside";
import { itemHtml } from "./beside/text";
import "./reader.css";

/** iPadOS briefly reports wrong sizes while switching apps: the layout follows a new size only after it has held this long. */
export const STABLE_MS = 1000;
/** How long "Reset" can be undone. */
export const UNDO_MS = 10_000;
const NO_QUOTES = new Set<string>();

/** Meanings being looked up, by item and place in the text. Kept outside the screen, so asking again joins
 *  the same lookup even after the view was rebuilt or the book was closed and opened again. */
const lookups = new Map<string, { id: string; docId: string; saved: boolean; answer: Promise<MeaningAnswer> }>();
const forgetLookup = (id: string) => { for (const [k, l] of lookups) if (l.id === id) lookups.delete(k); };

/** The window size, updated only once it has stayed the same for STABLE_MS. */
function useStableViewport() {
  const [vp, setVp] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      clearTimeout(t);
      t = setTimeout(() => setVp((v) => (v.width === window.innerWidth && v.height === window.innerHeight ? v : { width: window.innerWidth, height: window.innerHeight })), STABLE_MS);
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => { clearTimeout(t); window.removeEventListener("resize", onResize); window.visualViewport?.removeEventListener("resize", onResize); };
  }, []);
  return vp;
}

/** What the address asks for: a highlight (?h=<id>), a passage (?at=<offset>&x=<its first words>), and how to
 *  begin (?preset=tired, ?do=listen). */
const ASKED = ["h", "at", "x", "preset", "do"];
function asked(): { jump: Omit<Jump, "n"> | null; start: Omit<Start, "n"> | null } {
  const h = location.hash, q = h.indexOf("?"), p = new URLSearchParams(q >= 0 ? h.slice(q + 1) : "");
  const id = p.get("h"), at = Number(p.get("at") ?? NaN), cmd = p.get("do"), preset = p.get("preset") || undefined;
  return {
    jump: id ? { id } : Number.isFinite(at) ? { place: { offset: Math.max(0, at), snippet: (p.get("x") || "").slice(0, 80) } } : null,
    start: preset || isCommand(cmd) ? { preset, do: isCommand(cmd) ? cmd : undefined, h: id ?? undefined } : null,
  };
}

/** Is something open or half written that building the other look would throw away? */
function busy(api: KitApi | null): boolean {
  if (api && !api.isDestroyed() && api.narrator.state().active) return true;
  if (document.querySelector(".rx-sheet, .fw, .kit-pop, .rd [role=dialog]:not([inert])")) return true;
  const at = document.activeElement, field = at?.matches("textarea, input") ? (at as HTMLInputElement) : document.querySelector<HTMLTextAreaElement>("#rp-ask-input");
  return !!field?.value.trim();
}

/** The width the look goes by. It doesn't cross from one look to the other while something is in the way. */
function useLookWidth(width: number, api: React.RefObject<KitApi | null>): number {
  const [held, setHeld] = useState(width);
  const crosses = (width < POCKET_BELOW) !== (held < POCKET_BELOW);
  useEffect(() => {
    if (!crosses) { setHeld(width); return; }
    let t: ReturnType<typeof setTimeout> | undefined;
    const move = () => { if (busy(api.current)) t = setTimeout(move, STABLE_MS); else setHeld(width); };
    move();
    return () => clearTimeout(t);
  }, [width, crosses, api]);
  return crosses ? held : width;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function ReaderScreen({ docId }: { docId: string }) {
  const doc = useLive<Doc | "missing" | null>(async () => (await getDoc(docId)) ?? (await looseDoc(docId)) ?? "missing", [docId], null);
  const highlights = useLive<Highlight[] | null>(() => listHighlights(docId), [docId], null);
  const words = useLive<Highlight[] | null>(() => listWords(docId), [docId], null);
  const liveSettings = useLive<Settings | null>(() => getSettings(), [], null);
  const [position, setPos] = useState<Position | null | undefined>(undefined);
  const positionRef = useRef<Position | null>(null);
  // Taken when the item is opened: the address moves on while it is being read.
  const [from] = useState(wayBack);
  const apiRef = useRef<KitApi | null>(null);
  const [engine, setEngine] = useState<KitApi | null>(null);
  const viewport = useStableViewport();
  const width = useLookWidth(deviceWidth(viewport.width), apiRef);
  const quoted = useLive<Set<string>>(() => quotedHighlightIds(), [], NO_QUOTES);
  const [undo, setUndo] = useState<{ prev: Layouts; label: string; n: number } | null>(null);
  // A link to a place in this item: go there (on opening, and when a ↗ link to this article is followed).
  const first = useRef(asked());
  const [jump, setJump] = useState<Jump | null>(() => (first.current.jump ? { ...first.current.jump, n: 1 } : null));
  const [start, setStart] = useState<Start | null>(() => (first.current.start ? { ...first.current.start, n: 1 } : null));
  // Settings a preset or mood put on for this visit only. The ref is what saving goes by: "Keep" ends the visit and
  // saves in one go, before this screen is drawn again.
  const [visit, showVisit] = useState<Visit | null>(null);
  const visitNow = useRef<Visit | null>(null);
  const setVisit = (v: Visit | null) => { visitNow.current = v; showVisit(v); };
  // Where you had read to before going to a highlight or a saved word. Until you reach it again, or say that you
  // stay where you are, the saved place stays there: but only while the way back, or that place itself, is in front
  // of you (see onPosition).
  const readTo = useRef<number | null>(null);
  useEffect(() => {
    const onHash = () => {
      if (!location.hash.startsWith(`#/read/${encodeURIComponent(docId)}`)) return;
      const a = asked();
      if (a.jump) setJump((j) => ({ ...a.jump, n: (j?.n ?? 0) + 1 }));
      if (a.start) setStart((s) => ({ ...a.start, n: (s?.n ?? 0) + 1 }));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [docId]);
  // Once handled, that is dropped from the address, so the same link works again and a reload keeps your place.
  useEffect(() => {
    if (!jump && !start) return;
    const t = setTimeout(() => {
      const h = location.hash, q = h.indexOf("?");
      if (q < 0) return;
      const params = new URLSearchParams(h.slice(q + 1));
      ASKED.forEach((k) => params.delete(k));
      const rest = params.toString();
      try { history.replaceState(history.state, "", location.pathname + location.search + h.slice(0, q) + (rest ? `?${rest}` : "")); } catch { /* keep it */ }
    }, 1500);
    return () => clearTimeout(t);
  }, [jump, start]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [undo]);

  // Where you stopped: read once on opening (a position saved in another tab while you read here
  // doesn't move the page under you).
  useEffect(() => {
    let live = true;
    setPos(undefined);
    getPosition(docId).then(
      // (Also with a link to a highlight or a passage: the page opens at the place, goes on to the passage, and
      // has a way back.)
      (p) => {
        if (!live) return;
        positionRef.current = p ?? null;
        readTo.current = new URLSearchParams(location.hash.split("?")[1] ?? "").has("h") && p && !p.restart ? p.offset : null;
        setPos(p ?? null);
      },
      () => { if (live) setPos(null); },
    );
    return () => { live = false; };
  }, [docId]);

  // Settings changed here show at once; the saved copy takes over once it says the same.
  const [pending, setPending] = useState<Partial<Settings>>({});
  useEffect(() => {
    if (!liveSettings) return;
    setPending((p) => {
      const left = Object.fromEntries(Object.entries(p).filter(([k, v]) => !same(liveSettings[k as keyof Settings], v)));
      return Object.keys(left).length === Object.keys(p).length ? p : left;
    });
  }, [liveSettings]);
  const merged = useMemo(() => (liveSettings ? { ...liveSettings, ...pending, ...visit?.patch } : null), [liveSettings, pending, visit]);
  const size = sizeFor(width);
  const layouts = layoutsOf(merged);
  const layout = layouts[size];
  // This screen size's text width (when set) wins over the reading settings' width.
  const settings = useMemo(() => (merged && layout.textWidth ? { ...merged, width: layout.textWidth } : merged), [merged, layout.textWidth]);
  const look = settings ? (size !== "phone" && layout.look !== "auto" ? layout.look : pickLook(settings.look, width)) : null;

  const placed = useRef("");
  useEffect(() => () => {
    const h = document.documentElement;
    delete h.dataset.look;
    delete h.dataset.font;
  }, []);

  // Opening counts as reading it now (once per item).
  const opened = useRef<string | null>(null);
  const loaded = doc && doc !== "missing" ? doc : null;
  useEffect(() => {
    if (!loaded || opened.current === docId) return;
    opened.current = docId;
    markOpened(docId).catch(() => {});
  }, [loaded, docId]);
  useEffect(() => { if (loaded) document.title = `${loaded.title || "Untitled"} · Paperdesk`; }, [loaded?.title]); // eslint-disable-line react-hooks/exhaustive-deps
  // Footnote and same-page links ("#rd-…") would change the app's hash route, so go to the place in the text instead.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
      const href = a?.getAttribute("href") || "";
      if (!a || href.startsWith("#/")) return;
      e.preventDefault();
      let id = href.slice(1);
      try { id = decodeURIComponent(id); } catch { /* keep as is */ }
      followLink(apiRef.current, id);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // What was asked about an item goes when the item is left.
  useEffect(() => () => forgetAsk(docId), [docId]);

  const rawHtml = loaded ? loaded.html : "";
  const rawText = loaded && !loaded.html ? loaded.text : "";
  const html = useMemo(() => itemHtml({ html: rawHtml, text: rawText }), [rawHtml, rawText]);
  const elsewhere = useElsewhere(docId, engine, positionRef);
  usePictures(engine, loaded);
  const loose = useLooseItem(docId, (e) => warn(e));
  const beside = useBesideNotice(docId);
  // What this screen has to say goes into the reader's column of bars, so that it lies on none of them.
  const saveNow = useRef<(change: Partial<Settings>) => void>(() => {});
  const notices = useMemo(() => [
    ...(undo ? [{
      id: "layout-undo", text: `${undo.label}.`, priority: 10, no: "Dismiss", onDismiss: () => setUndo(null),
      actions: [{ label: "Undo", run: () => { saveNow.current({ layouts: undo.prev }); setUndo(null); } }],
    }] : []),
    ...(elsewhere.offer ? [elsewhere.offer] : []),
    ...(loose.offer ? [loose.offer] : []),
    ...(beside ? [beside] : []),
  ] satisfies Offer[], [undo, elsewhere.offer, loose.offer, beside]);

  const warn = (e: unknown) => {
    const msg = e instanceof Error && e.message ? e.message : "Couldn't save on this device.";
    console.error("Paperdesk: save failed", e);
    apiRef.current?.toast(msg === GONE ? `${GONE}.` : msg.startsWith("Couldn") ? msg : `Couldn't save: ${msg}`, true);
  };
  // A highlight or a word that was deleted for good elsewhere, and put back here (Undo): it leaves the page again.
  const refused = (id: string) => (e: unknown) => {
    if (e instanceof Error && e.message === GONE) apiRef.current?.forget(id);
    warn(e);
  };

  // A finished lookup stays until its word is in `words`, so nothing is saved twice. One saved before this
  // screen opened isn't needed: `words` is read after it, and the word may have been removed since.
  useEffect(() => { for (const l of [...lookups.values()]) if (l.docId === docId && l.saved) forgetLookup(l.id); }, [docId]);
  useEffect(() => { words?.forEach((w) => forgetLookup(w.id)); }, [words]);
  const onMeaning = ({ anchor, sentence, paragraph }: MeaningAsk): Promise<MeaningAnswer> => {
    const key = `${docId}:${anchor.start}:${anchor.end}`;
    const running = lookups.get(key);
    if (running) return running.answer;
    const id = crypto.randomUUID();
    const find = async (): Promise<MeaningAnswer> => {
      const found = await askMeaning(docId, { text: passageWords(anchor).replace(/\s+/g, " "), sentence, paragraph, section: anchor.section });
      if (!found.ok) return found;
      const now = Date.now();
      const word: Highlight = { ...anchor, id, docId, color: "yellow", note: "", created: now, updatedAt: now, deleted: false, lookup: { meaning: found.meaning, sentence } };
      try {
        // Something made of an item that isn't in the library yet keeps it.
        await loose.keep();
        // Another tab or device may have saved these words meanwhile: keep that one.
        const there = (await listWords(docId)).find((w) => w.start === anchor.start && w.end === anchor.end);
        if (there?.lookup) return { ok: true, meaning: there.lookup.meaning, word: there };
        await putHighlight(word);
      } catch (e) { warn(e); return { ...found, word: null }; }
      return { ...found, word };
    };
    const lookup = { id, docId, saved: false, answer: find().then((a) => {
      if (a.ok && a.word?.id === id) lookup.saved = true; else forgetLookup(id);
      return a;
    }) };
    lookups.set(key, lookup);
    return lookup.answer;
  };

  if (doc === "missing") return <Missing docId={docId} />;
  if (doc && isLater(doc)) return <NotYet doc={doc} />;
  // Before the view in the tree, so that its effect comes first: the engine measures the page the way it is going to look.
  const appearance = settings && look ? <Appearance settings={settings} look={look} visit={visit} api={apiRef} /> : null;
  if (!loaded || !highlights || !words || !settings || position === undefined || !look) {
    return <>{appearance}<div className="rd rd-loading" aria-busy="true"><p>Opening…</p></div></>;
  }

  const doc2: Doc = { ...loaded, goal: savedGoal(loaded) };
  const saveSettings = (change: Partial<Settings>) => {
    // What a preset set for this visit is changed for this visit; everything else is saved.
    const visit = visitNow.current;
    const now = Object.fromEntries(Object.entries(change).filter(([k]) => visit && k in visit.patch));
    const patch = Object.fromEntries(Object.entries(change).filter(([k]) => !(k in now))) as Partial<Settings>;
    if (visit && Object.keys(now).length) setVisit({ ...visit, patch: { ...visit.patch, ...now } });
    if (!Object.keys(patch).length) return;
    setPending((p) => ({ ...p, ...patch }));
    setSettings(patch).catch((e) => {
      warn(e);
      setPending((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !(k in patch))));
    });
  };
  saveNow.current = saveSettings;
  const props: ViewProps = {
    size,
    viewport,
    layouts,
    quoted,
    jump,
    onLayouts: (next, label) => {
      if (label) setUndo((u) => ({ prev: layouts, label, n: (u?.n ?? 0) + 1 }));
      saveSettings({ layouts: next });
    },
    doc: doc2,
    html,
    highlights,
    position: positionRef.current,
    settings,
    libraryHref: from.library,
    back: from,
    // Another look (a window made narrow) is a new page at the same place. That needs no words, and neither does
    // a link that goes on to a passage.
    positionNote: placed.current === docId || first.current.jump ? "" : undefined,
    onReady: (api) => { apiRef.current = api; setEngine(api); if (api) placed.current = docId; },
    onSettings: saveSettings,
    visit,
    onVisit: setVisit,
    start,
    // A second jump keeps the first one's place: the current spot is only where that jump went.
    onJumped: () => { readTo.current ??= positionRef.current?.offset ?? null; },
    onStay: () => { readTo.current = null; },
    // Only while they are short of it: someone already past it reads on as usual (nav/WayBack.tsx).
    placeHeld: () => readTo.current != null && (apiRef.current?.position().offset ?? 0) < readTo.current,
    onHighlightsChange: (_list: Highlight[], op: HighlightOp) => {
      const h = { ...op.highlight, docId };
      if (op.type === "remove") dropHighlight(h.id).catch(warn);
      else (loose.on ? loose.keep().then(() => saveHighlight(h)) : saveHighlight(h)).catch((e) => {
        if (errorCode(e) !== "quota") refused(h.id)(e);
        else apiRef.current?.toast("This highlight isn’t saved yet: the storage is full. Paperdesk keeps trying while it is open.", true);
      });
    },
    words,
    onWordsChange: ({ type, highlight }) => {
      if (type === "remove") forgetLookup(highlight.id);
      (type === "remove" ? removeHighlight(highlight.id) : putHighlight(highlight)).catch(refused(highlight.id));
    },
    onMeaning,
    onPosition: (p: SavedSpot & { progress: number }) => {
      const pos: Position = { docId, offset: p.offset, snippet: p.snippet, progress: p.progress, updatedAt: Date.now() };
      // Still offered and not answered, and further on than here: it goes along, so this doesn't write over it.
      const aside = elsewhere.unanswered.current;
      if (aside && readFurther({ ...pos, by: deviceName() }, { ...aside, docId })) pos.other = { offset: aside.offset, snippet: aside.snippet, progress: aside.progress, by: aside.by, updatedAt: aside.updatedAt };
      positionRef.current = pos; // always, so a rebuilt view comes back to this spot
      // The place is never held with nothing on screen to say so: once the button has gone (used, or never there
      // after a short jump) and the held words are out of sight, where they are reading is their place.
      if (readTo.current != null && pos.offset < readTo.current && (document.querySelector(".nv-back") || !outOfSight(apiRef.current, readTo.current))) return;
      readTo.current = null;
      setPosition(pos).then(() => loose.moved(pos.offset)).catch(warn);
    },
    onDone: (done) => { loose.keep().then(() => updateDoc(docId, { done })).catch(warn); },
    onGoal: (goal) => {
      void loose.keep().then(() => updateDoc(docId, { goal })).catch(warn);
    },
  };
  const View = look === "pocket" ? PocketView : StudioView;
  return (
    <>
      {appearance}
      <Notices.Provider value={notices}>
        <View key={look} {...props} />
        <Beside doc={loaded} engine={engine} />
      </Notices.Provider>
    </>
  );
}

/** Puts the look on <html>. */
function Appearance({ settings, look, visit, api }: { settings: Settings; look: "pocket" | "studio"; visit: Visit | null; api: React.RefObject<KitApi | null> }) {
  // Saving hands the same settings back as new objects. A long book isn't laid out again for that.
  const applied = useRef(""), copied = useRef("");
  useLayoutEffect(() => {
    const now = JSON.stringify([look, { ...settings, updatedAt: 0 }]);
    // The copy for the next start's first moment is of the usual settings, not of this visit's.
    if (!visit && copied.current !== now) {
      copied.current = now;
      try { mirrorAppearance(settings); } catch { /* first-paint copy only */ }
    }
    if (applied.current === now) return;
    applied.current = now;
    // The page changes shape: the line being read stays where it is.
    const back = api.current?.holdPlace();
    applyAppearance(settings, look);
    back?.();
  }, [settings, look, visit, api]);
  return null;
}

/** Is this place in the window right now? */
function onScreen(api: KitApi, offset: number): boolean {
  const y = api.root.clientHeight ? api.yOf(offset) : null;
  return y !== null && y >= window.scrollY && y < window.scrollY + window.innerHeight;
}

/** Can it be told that this place is not in the window? (Not before the page has a shape.) */
const outOfSight = (api: KitApi | null, offset: number): boolean => !!api && api.root.clientHeight > 0 && !onScreen(api, offset);

/** After this long, or once the page was touched, a place from another device is offered instead of gone to. */
const FRESH_MS = 8000;
/**
 * You read on somewhere else: when a newer place arrives from another device while this item is open. Just after
 * opening (or coming back to) the page it goes there by itself, with a way back; later it asks. A place further on
 * that was set aside (Position.other) is offered too. `unanswered` is what is offered and not yet answered: a place
 * saved here meanwhile takes it along, so that it isn't lost.
 */
function useElsewhere(docId: string, api: KitApi | null, saved: React.RefObject<Position | null>) {
  const live = useLive<Position | null>(async () => (await getPosition(docId)) ?? null, [docId], null);
  const [offer, setOffer] = useState<Position["other"] | null>(null);
  const unanswered = useRef<Position["other"] | null>(null);
  unanswered.current = offer;
  const answered = useRef(new Set<number>());
  const fresh = useRef({ since: Date.now(), touched: false });
  useEffect(() => {
    const touch = () => { fresh.current.touched = true; };
    const back = () => { if (!document.hidden) fresh.current = { since: Date.now(), touched: false }; };
    const kinds = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    kinds.forEach((k) => window.addEventListener(k, touch, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", back);
    return () => { kinds.forEach((k) => window.removeEventListener(k, touch, { capture: true })); document.removeEventListener("visibilitychange", back); };
  }, []);
  useEffect(() => {
    if (!live || !api || api.isDestroyed()) return;
    const me = deviceName(), news = !!live.by && live.by !== me && live.updatedAt > (saved.current?.updatedAt ?? 0);
    // (Set aside from this device: its own place was further on. Nothing moves by itself then.)
    const mine = live.other?.by === me;
    const far = (p: NonNullable<Position["other"]>) => { const to = api.findSpot(p); return Math.abs(to - api.position().offset) >= 400 && !onScreen(api, to); };
    if (news) {
      saved.current = live;
      if (far(live)) {
        if (!mine && !fresh.current.touched && Date.now() - fresh.current.since < FRESH_MS) {
          api.leave();
          api.goTo(api.findSpot(live), { remember: false });
          api.toast("Moved to where you stopped on your other device", false, { label: "Go back", run: () => { api.back(); } });
        } else { setOffer(live); return; }
      }
    }
    const aside = live.other;
    if (aside && !answered.current.has(aside.updatedAt) && far(aside)) setOffer(aside);
    else if (unanswered.current && !far(unanswered.current)) setOffer(null); // they got there by themselves
  }, [live, api, saved]);
  const notice = useMemo((): Offer | null => {
    if (!offer) return null;
    const done = () => { answered.current.add(offer.updatedAt); setOffer(null); };
    const percent = offer.progress !== undefined ? `${Math.round(offer.progress * 100)}%` : "";
    return {
      // Below what answers a press or ends a session (5), or it would hold them back until it is answered.
      id: "elsewhere", priority: 4, no: "Stay here",
      text: offer.by === deviceName() ? (percent ? `You’d read to ${percent} here before.` : "You’d read further here before.")
        : percent ? `You’re at ${percent} on your other device.` : "You read on with your other device.",
      actions: [{ label: "Go there", run: () => { if (api && !api.isDestroyed()) { api.leave(); api.goTo(api.findSpot(offer), { remember: false }); } done(); } }],
      onDismiss: () => { done(); dropOtherPlace(docId).catch(() => {}); },
    };
  }, [offer, api, docId]);
  return { unanswered, offer: notice };
}

function Missing({ docId }: { docId: string }) {
  const removed = useInTrash(docId);
  return (
    <div className="rd rd-missing">
      <main>
        <h1>This isn’t in your library</h1>
        {removed ? <>
          <p>It is in Trash, with its highlights, flashcards and actions.</p>
          <p><BringBack docId={docId} className="rd-btn" /></p>
        </> : <p>It may have been removed, or the link is wrong. Its highlights are kept, and come back if you add it again. If you’ve just saved it on another device, it opens here as soon as it has arrived.</p>}
        <a className={removed ? "rd-btn is-quiet" : "rd-btn"} href={wayBack().library}>Back to the library</a>
      </main>
    </div>
  );
}
