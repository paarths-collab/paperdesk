// Moving a highlight between the list it came in and the book's own text. It is the same row all along, so it is
// there once, with its note, its tags and whatever was made from it.
import type { Table } from "dexie";
import type { ReaderDB } from "../db";
import { normalizeHighlight, queue, stamp } from "../repo";
import type { Card, Highlight, Task } from "../types";
import { renderBook } from "./book";
import type { Stored } from "./match";
import type { Source } from "./types";

export const MOVE_TABLES = (d: ReaderDB) => [d.docs, d.contents, d.highlights, d.cards, d.tasks, d.outbox];

export type Spot = Pick<Highlight, "start" | "end" | "text" | "prefix" | "suffix" | "section">;

export const spotAt = (text: string, start: number, end: number, section = ""): Spot =>
  ({ start, end, text: text.slice(start, end), prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32), section });

/** Where marks' words are in the list of highlights they came in. The page is worked out once, however many are asked for. */
export function spotsIn(text: string, marks: Stored[], source: Source): (id: string) => Spot {
  const at = new Map(renderBook(marks, source, "").anchors.map((a) => [a.mark.hl, a]));
  const known = new Map(marks.map((m) => [m.hl, m.text]));
  return (id) => {
    const a = at.get(id), words = a?.text ?? known.get(id) ?? "";
    const start = a && text.startsWith(words, a.start) ? a.start : text.indexOf(words);
    const from = start < 0 ? a?.start ?? 0 : start;
    return { ...spotAt(text, from, from + words.length, a?.section), text: words };
  };
}

/**
 * Moves highlights to another item, with the cards and actions made from them. All in one go: looking through every
 * card once for each highlight took half a minute. Call inside a transaction over MOVE_TABLES.
 */
export async function moveHighlights(d: ReaderDB, moves: [Highlight, Spot][], docId: string): Promise<Highlight[]> {
  const rows = moves.map(([h, spot]) => normalizeHighlight({ ...h, ...spot, docId, updatedAt: stamp(h.updatedAt) }));
  const from = new Map(moves.map(([h]) => [h.id, h.docId]));
  await d.highlights.bulkPut(rows);
  await Promise.all(rows.map((h) => queue(d, "highlights", h.id)));
  for (const name of ["cards", "tasks"] as const) {
    const table = d[name] as Table<Card | Task, string>;
    const made = (await table.where("highlightId").anyOf([...from.keys()]).toArray()).filter((x) => x.docId === from.get(x.highlightId));
    await table.bulkPut(made.map((x) => ({ ...x, docId, updatedAt: stamp(x.updatedAt) })));
    await Promise.all(made.map((x) => queue(d, name, x.id)));
  }
  return rows;
}
