// The reading screen: loads one item, picks the Pocket or Studio look, and saves highlights, position,
// progress and "finished" through the repo. Changes from other tabs and devices arrive through useLive.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Doc, Highlight, Layouts, Position, Settings } from "../lib/types";
import { getDoc, getPosition, getSettings, listHighlights, listWords, putHighlight, quotedHighlightIds, removeHighlight, setPosition, setSettings, updateDoc } from "../lib/repo";
import { useLive } from "../lib/useLive";
import { sanitizeArticle } from "../lib/extract/index";
import { applyAppearance, mirrorAppearance, pickLook } from "./appearance";
import { esc, type HighlightOp, type KitApi, type MeaningAnswer, type MeaningAsk, type SavedSpot } from "./kit";
import { explainMeaning } from "./meaning";
import { PocketView } from "./PocketView";
import { StudioView } from "./StudioView";
import type { ViewProps } from "./shared";
import { layoutsOf, sizeFor } from "./layouts";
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

/** The highlight or saved word asked for in #/read/<id>?h=<its id>. */
function hashHighlight(): string | null {
  const h = location.hash, q = h.indexOf("?");
  return q >= 0 ? new URLSearchParams(h.slice(q + 1)).get("h") : null;
}

const LIBRARY = "#/inbox";

// The reading goal isn't a Doc field yet (it needs `goal?: string` on Doc, the repo and sync). Until it
// is, it's sent with updateDoc (kept once the repo keeps it) and also kept on this device.
const goalKey = (id: string) => `reader:goal:${id}`;
function readGoal(doc: Doc): string {
  const g = (doc as Doc & { goal?: unknown }).goal;
  if (typeof g === "string") return g;
  try { return localStorage.getItem(goalKey(doc.id)) || ""; } catch { return ""; }
}

/** Plain text (a PDF or pasted text with no HTML) as paragraphs. */
const textToHtml = (text: string) => text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function ReaderScreen({ docId }: { docId: string }) {
  const doc = useLive<Doc | "missing" | null>(async () => (await getDoc(docId)) ?? "missing", [docId], null);
  const highlights = useLive<Highlight[] | null>(() => listHighlights(docId), [docId], null);
  const words = useLive<Highlight[] | null>(() => listWords(docId), [docId], null);
  const liveSettings = useLive<Settings | null>(() => getSettings(), [], null);
  const [position, setPos] = useState<Position | null | undefined>(undefined);
  const positionRef = useRef<Position | null>(null);
  const apiRef = useRef<KitApi | null>(null);
  const lastProgress = useRef<number | null>(null);
  const viewport = useStableViewport();
  const width = viewport.width;
  const [goalHere, setGoalHere] = useState<string | null>(null);
  const quoted = useLive<Set<string>>(() => quotedHighlightIds(), [], NO_QUOTES);
  const [undo, setUndo] = useState<{ prev: Layouts; label: string; n: number } | null>(null);
  // #/read/<id>?h=<highlight or word>: jump there (on opening, and when a ↗ link to this article is followed).
  const firstJump = useRef(hashHighlight());
  const [jump, setJump] = useState<{ id: string; n: number } | null>(() => (firstJump.current ? { id: firstJump.current, n: 1 } : null));
  // The last jump that has run: a rebuilt view (a rotated tablet, say) doesn't get it again.
  const jumped = useRef(0);
  // Where you had read to before jumping. Until you reach it again, the saved place stays there.
  const readTo = useRef<number | null>(null);
  useEffect(() => {
    const onHash = () => {
      const id = hashHighlight();
      if (!id || !location.hash.startsWith(`#/read/${encodeURIComponent(docId)}`)) return;
      setJump((j) => ({ id, n: (j?.n ?? 0) + 1 }));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [docId]);
  // Once handled, the ?h= is dropped from the address, so the same link works again and a reload keeps your place.
  useEffect(() => {
    if (!jump) return;
    const t = setTimeout(() => {
      const h = location.hash, q = h.indexOf("?");
      if (q < 0) return;
      const params = new URLSearchParams(h.slice(q + 1));
      params.delete("h");
      const rest = params.toString();
      try { history.replaceState(history.state, "", location.pathname + location.search + h.slice(0, q) + (rest ? `?${rest}` : "")); } catch { /* keep it */ }
    }, 1500);
    return () => clearTimeout(t);
  }, [jump]);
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
      // Opening at a highlight (?h=) goes there instead of where you stopped.
      (p) => {
        if (!live) return;
        positionRef.current = firstJump.current ? null : p ?? null;
        readTo.current = firstJump.current ? p?.offset ?? null : null;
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
  const merged = useMemo(() => (liveSettings ? { ...liveSettings, ...pending } : null), [liveSettings, pending]);
  const size = sizeFor(width);
  const layouts = layoutsOf(merged);
  const layout = layouts[size];
  // This screen size's text width (when set) wins over the reading settings' width.
  const settings = useMemo(() => (merged && layout.textWidth ? { ...merged, width: layout.textWidth } : merged), [merged, layout.textWidth]);
  const look = settings ? (size !== "phone" && layout.look !== "auto" ? layout.look : pickLook(settings.look, width)) : null;

  useLayoutEffect(() => {
    if (!settings || !look) return;
    applyAppearance(settings, look);
    try { mirrorAppearance(settings); } catch { /* first-paint copy only */ }
  }, [settings, look]);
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
    lastProgress.current = loaded.progress;
    updateDoc(docId, { openedAt: Date.now() }).catch(() => {});
  }, [loaded, docId]);
  useEffect(() => { if (loaded) document.title = `${loaded.title || "Untitled"} · Paperdesk`; }, [loaded?.title]); // eslint-disable-line react-hooks/exhaustive-deps
  // Footnote and same-page links ("#rd-…") would change the app's hash route, so scroll to them instead.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
      const href = a?.getAttribute("href") || "";
      if (!a || href.startsWith("#/")) return;
      e.preventDefault();
      let id = href.slice(1);
      try { id = decodeURIComponent(id); } catch { /* keep as is */ }
      const target = id && document.getElementById(id);
      if (target) target.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  const rawHtml = loaded ? loaded.html : "";
  const rawText = loaded && !loaded.html ? loaded.text : "";
  const html = useMemo(() => (rawHtml ? sanitizeArticle(rawHtml) : rawText ? textToHtml(rawText) : ""), [rawHtml, rawText]);

  const warn = (e: unknown) => {
    const msg = e instanceof Error && e.message ? e.message : "Couldn't save on this device.";
    console.error("Paperdesk: save failed", e);
    apiRef.current?.toast(msg.startsWith("Couldn") ? msg : `Couldn't save: ${msg}`, true);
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
      const found = await explainMeaning({ text: anchor.text.replace(/\s+/g, " "), sentence, paragraph, title: loaded?.title ?? "" });
      if (!found.ok) return found;
      const now = Date.now();
      const word: Highlight = { ...anchor, id, docId, color: "yellow", note: "", created: now, updatedAt: now, deleted: false, lookup: { meaning: found.meaning, sentence } };
      try {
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

  if (doc === "missing") return <Missing />;
  if (!loaded || !highlights || !words || !settings || position === undefined || !look) {
    return <div className="rd rd-loading" aria-busy="true"><p>Opening…</p></div>;
  }

  const doc2: Doc = goalHere !== null ? ({ ...loaded, goal: goalHere } as Doc) : ({ ...loaded, goal: readGoal(loaded) } as Doc);
  const saveSettings = (patch: Partial<Settings>) => {
    setPending((p) => ({ ...p, ...patch }));
    setSettings(patch).catch((e) => {
      warn(e);
      setPending((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !(k in patch))));
    });
  };
  const props: ViewProps = {
    size,
    viewport,
    layouts,
    quoted,
    jump: jump && jump.n > jumped.current ? jump : null,
    onJumped: (n, found) => {
      jumped.current = n;
      // A second jump keeps the first one's place: the current spot is only where that jump went.
      if (found) readTo.current ??= positionRef.current?.offset ?? null;
    },
    onLayouts: (next, label) => {
      if (label) setUndo((u) => ({ prev: layouts, label, n: (u?.n ?? 0) + 1 }));
      saveSettings({ layouts: next });
    },
    doc: doc2,
    html,
    highlights,
    position: positionRef.current,
    settings,
    libraryHref: LIBRARY,
    onReady: (api) => { apiRef.current = api; },
    onSettings: saveSettings,
    onHighlightsChange: (_list: Highlight[], op: HighlightOp) => {
      const h = { ...op.highlight, docId };
      (op.type === "remove" ? removeHighlight(h.id) : putHighlight(h)).catch(warn);
    },
    words,
    onWordsChange: ({ type, highlight }) => {
      if (type === "remove") forgetLookup(highlight.id);
      (type === "remove" ? removeHighlight(highlight.id) : putHighlight(highlight)).catch(warn);
    },
    onMeaning,
    onPosition: (p: SavedSpot & { progress: number }) => {
      const pos: Position = { docId, offset: p.offset, snippet: p.snippet, updatedAt: Date.now() };
      positionRef.current = pos; // always, so a rebuilt view comes back to this spot
      if (readTo.current != null && pos.offset < readTo.current) return;
      readTo.current = null;
      setPosition(pos).catch(warn);
      const last = lastProgress.current;
      if (last == null || Math.abs(p.progress - last) >= 0.01 || (p.progress >= 0.98 && last < 0.98)) {
        lastProgress.current = p.progress;
        updateDoc(docId, { progress: p.progress }).catch(() => {}); // the item may have been removed meanwhile
      }
    },
    onDone: (done) => { updateDoc(docId, { done }).catch(warn); },
    onGoal: (goal) => {
      setGoalHere(goal);
      try { localStorage.setItem(goalKey(docId), goal); } catch { /* private mode */ }
      updateDoc(docId, { goal } as Partial<Doc>).catch(() => {});
    },
  };
  const View = look === "pocket" ? PocketView : StudioView;
  return (
    <>
      <View key={look} {...props} />
      {undo && (
        <div className="rd-undo" role="status" key={undo.n}>
          <span>{undo.label}.</span>
          <button type="button" onClick={() => { saveSettings({ layouts: undo.prev }); setUndo(null); }}>Undo</button>
          <button type="button" aria-label="Dismiss" onClick={() => setUndo(null)}>×</button>
        </div>
      )}
    </>
  );
}

function Missing() {
  return (
    <div className="rd rd-missing">
      <main>
        <h1>This isn’t in your library</h1>
        <p>It may have been removed, or the link is wrong. Its highlights are kept, and come back if you add it again.</p>
        <a className="rd-btn" href={LIBRARY}>Back to the library</a>
      </main>
    </div>
  );
}
