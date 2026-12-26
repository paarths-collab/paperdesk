// What was worked out about the item on screen and kept with it: the digests of its parts, and a contents list made
// for a text without headings, which is given to the engine so every part of the reader knows the headings.
import { useMemo } from "react";
import { CONTENTS, DIGEST, digestsOf, readContents, type ContentsPart, type Digest } from "../../lib/digest";
import { getKept, listKept } from "../../lib/study";
import type { Kept } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { useReader } from "../reader";

const NONE: Kept[] = [], NOTHING: ContentsPart[] = [];

export function useDigests(): Digest[] {
  const { doc } = useReader(), rows = useLive(() => listKept(doc.id, DIGEST).catch(() => NONE), [doc.id], NONE);
  return useMemo(() => digestsOf(rows), [rows]);
}

/** The made contents list, if there is one. The engine hears of it as soon as it is read. */
export function useContents(): { parts: ContentsPart[]; by: string } {
  const { doc, api } = useReader(), row = useLive(() => getKept(doc.id, CONTENTS).catch(() => undefined), [doc.id], undefined);
  const parts = useMemo(() => (api && row ? readContents(row.data, api.text()) : NOTHING), [api, row]);
  // (Given while drawing, so the list on screen is never a step behind. It does nothing when nothing changed.)
  api?.setSections(parts.map((p) => ({ title: p.title, start: p.at })));
  return { parts, by: row?.by ?? "" };
}
