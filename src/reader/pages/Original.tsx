// "Page" beside "Text", for items that came from a PDF or from photos: the real pages, drawn as they come into view.
// Words can be selected and highlighted there, the highlights are the same ones as in the text, and going from one view
// to the other keeps the place. The same view shows what was read off a picture beside the picture, to set it right.
import { lazy, Suspense, useRef, useState } from "react";
import { useCommand, usePassageAction, useReader } from "../reader";
import { Full } from "../sheet";
import type { Ask } from "./Sheets";

const Sheets = lazy(() => import("./Sheets"));
/** Came from a PDF, or from photos of a book. */
export const hasPages = (extractor: string) => extractor === "photos" || extractor.startsWith("pdf");

export function Original() {
  const { doc } = useReader();
  return hasPages(doc.extractor) ? <Viewer /> : null;
}

function Viewer() {
  const r = useReader(), [ask, setAsk] = useState<Ask>({ offset: 0 });
  const open = (a: Partial<Ask>) => {
    const offset = a.offset ?? r.attention?.here() ?? r.attention?.steady() ?? 0;
    setAsk({ offset, end: a.end });
    r.setSheet("pages");
  };
  useCommand("pages", (a) => open(a ?? {}));
  usePassageAction({ id: "pages", label: "See on the page", icon: "external", more: true, run: ({ start, end }) => open({ offset: start, end }) }, 9);
  const close = useRef<() => void>(() => {});
  return (
    <Full id="pages" title="Original pages" className="pg-full" onClose={() => close.current()}>
      <Suspense fallback={null}><Sheets r={r} ask={ask} closing={close} /></Suspense>
    </Full>
  );
}

