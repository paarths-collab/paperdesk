// Moving a highlight between the list it came in and the book's own text. It is the same row all along, so it is
// there once, with its note, its tags and whatever was made from it.
import type { ReaderDB } from "../db";
import { normalizeHighlight, queue, stamp } from "../repo";
import type { Highlight } from "../types";
import { renderBook } from "./book";
import type { Stored } from "./match";
import type { Source } from "./types";

export const MOVE_TABLES = (d: ReaderDB) => [d.docs, d.contents, d.highlights, d.cards, d.tasks, d.outbox];

export type Spot = Pick<Highlight, "start" | "end" | "text" | "prefix" | "suffix" | "section">;

export const spotAt = (text: string, start: number, end: number, section = ""): Spot =>
  ({ start, end, text: text.slice(start, end), prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32), section });

/** Where a mark's words are in the list of highlights they came in. */
export function spotIn(text: string, marks: Stored[], source: Source, id: string): Spot {
  const a = renderBook(marks, source, "").anchors.find((x) => x.mark.hl === id);
  const words = a?.text ?? marks.find((m) => m.hl === id)?.text ?? "";
  const found = text.indexOf(words);
  const at = found < 0 ? a?.start ?? 0 : found;
  return { ...spotAt(text, at, at + words.length, a?.section), text: words };
}

/** Call inside a transaction over MOVE_TABLES. */
export async function moveHighlight(d: ReaderDB, h: Highlight, docId: string, spot: Spot): Promise<Highlight> {
  const row = normalizeHighlight({ ...h, ...spot, docId, updatedAt: stamp(h.updatedAt) });
  await d.highlights.put(row);
  await queue(d, "highlights", h.id);
  for (const table of ["cards", "tasks"] as const) {
    const made = await d[table].filter((x) => x.highlightId === h.id && x.docId === h.docId).toArray();
    for (const x of made) {
      await d[table].update(x.id, { docId, updatedAt: stamp(x.updatedAt) });
      await queue(d, table, x.id);
    }
  }
  return row;
}
