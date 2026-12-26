// The reader's part of "Open beside": Shift-click on any link to an item or a note opens it beside, and the pane or
// the chooser comes when there is something to show. On a narrow window there is a way back instead.
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Doc } from "../../lib/types";
import { hrefFor, navigate } from "../../ui/router";
import type { Offer } from "../dock";
import type { KitApi } from "../kit";
import { backTo, closeBeside, forgetBack, openBeside, setChoosing, setHere, targetOfLink, useChoosing, useTarget, useWide } from "./open";

const Pane = lazy(() => import("./Pane").then((m) => ({ default: m.Pane })));
const Chooser = lazy(() => import("./Chooser").then((m) => ({ default: m.Chooser })));

export function Beside({ doc, engine }: { doc: Doc; engine: KitApi | null }) {
  const target = useTarget(), wide = useWide(), choosing = useChoosing();
  useEffect(() => {
    setHere(engine ? {
      goTo: (t) => {
        if (engine.isDestroyed()) return;
        if (t.h) { engine.leave(); engine.scrollTo(t.h); } else if (t.at !== undefined) engine.goTo(t.at);
      },
      notepad: () => { engine.run("note"); },
    } : null);
    return () => setHere(null);
  }, [engine]);
  useEffect(() => () => setChoosing(false), [doc.id]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.button !== 0 || !wide) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      const to = a && targetOfLink(a.getAttribute("href") || "");
      if (!to) return;
      e.preventDefault();
      e.stopPropagation();
      openBeside(to);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [wide]);
  return (
    <Suspense fallback={null}>
      {target && wide && <Pane key={`${target.kind}:${target.id}`} doc={doc} engine={engine} target={target} />}
      {choosing && <Chooser doc={doc} engine={engine} />}
    </Suspense>
  );
}

/** For a narrow window: the way back to what was being read, or to what the address says was open beside it. */
export function useBesideNotice(docId: string): Offer | null {
  const target = useTarget(), wide = useWide();
  const [, again] = useState(0);
  const back = backTo(docId);
  const closed = () => { forgetBack(); again((n) => n + 1); };
  const open = !wide && target && !(target.kind === "item" && target.id === docId) ? target : null;
  return useMemo((): Offer | null => {
    if (back) return {
      id: "beside-back", priority: 3, no: "Stay here", text: "Opened from your reading.",
      actions: [{ label: `Back to ${back.title.length > 24 ? `${back.title.slice(0, 23).trimEnd()}…` : back.title || "it"}`, run: () => { closed(); navigate(hrefFor.read(back.id)); } }],
      onDismiss: closed,
    };
    if (open) return {
      id: "beside-narrow", priority: 2, no: "Dismiss", text: "Something else was open beside this.",
      actions: [{ label: "Open it", run: () => openBeside(open) }],
      onDismiss: closeBeside,
    };
    return null;
  }, [back?.id, back?.title, open?.kind, open?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}
