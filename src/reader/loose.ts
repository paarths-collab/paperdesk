// An item from a followed source that is being read but isn't in the library yet (lib/feeds/loose.ts): the reader
// keeps it once something is made of it or reading goes past the start, and offers to save it.
import { useEffect, useMemo, useState } from "react";
import { hasTraces, isLooseId, keepLoose, looseDoc } from "../lib/feeds/loose";
import { useLive } from "../lib/useLive";
import type { Offer } from "./dock";

/** Read this far into the text, having scrolled, is past the start. */
const PAST = 600;

export function useLooseItem(docId: string, warn: (e: unknown) => void) {
  const loose = useLive(async () => isLooseId(docId) && !!(await looseDoc(docId)), [docId], false);
  const traces = useLive(async () => loose && (await hasTraces(docId)), [docId, loose], false);
  const [closed, setClosed] = useState(false);
  const keep = () => keepLoose(docId).catch(warn);
  useEffect(() => { if (traces) void keep(); }, [traces]); // eslint-disable-line react-hooks/exhaustive-deps
  const offer = useMemo((): Offer | null => (loose && !closed ? {
    id: "not-saved", priority: 2, no: "Close", onDismiss: () => setClosed(true),
    text: "Not in your library yet. It is saved once you highlight something or read on.",
    actions: [{ label: "Save", run: () => void keep() }],
  } : null), [loose, closed, docId]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    offer,
    /** Is this an item that isn't in the library yet? */
    on: loose,
    /** Keeps it now; safe to call for any item. */
    keep: () => (loose ? keep() : Promise.resolve()),
    /** The place moved: far enough to count as reading it? */
    moved: (offset: number) => { if (loose && offset > PAST && window.scrollY > 200) void keep(); },
  };
}
