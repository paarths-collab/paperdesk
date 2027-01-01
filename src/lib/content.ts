// Long texts are kept apart from the item's row. The library list, sorting and progress all work on rows; with
// the text of a whole book in each of them, showing the library would load every book in full. Short items
// keep their text in the row. Only the helpers here know the difference: getDoc gives whole items, and
// listDocs gives rows, where a long item has just the start of its text (and `apart: true`).
import type { ReaderDB } from "./db";
import type { Doc } from "./types";

/** Characters of HTML and text together from which they are stored apart. */
export const APART_FROM = 200_000;
/** How much of a long text stays in the row, for the lines shown in lists. */
export const EXCERPT = 600;

/** The row of an item whose long text is kept apart: just the start of the text. */
export const lightDoc = (doc: Doc): Doc => (doc.apart ? doc : { ...doc, html: "", text: doc.text.slice(0, EXCERPT), apart: true });

/**
 * Writes an item (inside a transaction that includes d.docs and d.contents). A whole item's long text goes
 * to its own row. A row that came from the table with its text apart is written as it is, and the text stays.
 */
export async function putDoc(d: ReaderDB, doc: Doc): Promise<void> {
  if (doc.apart) { await d.docs.put(doc); return; }
  if (doc.html.length + doc.text.length < APART_FROM) {
    await d.docs.put(doc);
    await d.contents.delete(doc.id);
    return;
  }
  await d.contents.put({ docId: doc.id, html: doc.html, text: doc.text });
  await d.docs.put(lightDoc(doc));
}

/** The whole item behind a row (reads d.contents when its text is kept apart). */
export async function wholeDoc(d: ReaderDB, row: Doc): Promise<Doc> {
  if (!row.apart) return row;
  const { apart: _, ...doc } = row;
  const c = await d.contents.get(row.id);
  return { ...doc, html: c?.html ?? "", text: c?.text ?? row.text };
}

const TIDIED = "long-texts-moved";
/** Tabs still running the version from before this know only rows with their text inside: give them time to close. */
const WAIT = 3_600_000;
/**
 * Moves the long texts of a library made by an older version out of their rows, once, so its lists get as light
 * as those of a new one. Nothing about an item changes, not even its time, and nothing is queued to sync.
 * Stopped halfway, it goes on the next time.
 */
export async function moveLongTexts(d: ReaderDB, now = Date.now()): Promise<number> {
  const seen = (await d.meta.get(TIDIED))?.value;
  if (seen === "done") return 0;
  if (typeof seen !== "number") { await d.meta.put({ key: TIDIED, value: now }); return 0; }
  if (now - seen < WAIT) return 0;
  let moved = 0;
  for (const id of await d.docs.toCollection().primaryKeys()) {
    const long = await d.transaction("rw", [d.docs, d.contents], async () => {
      const row = await d.docs.get(id);
      if (!row || row.apart || (row.html?.length ?? 0) + (row.text?.length ?? 0) < APART_FROM) return false;
      await putDoc(d, row);
      return true;
    });
    if (long) { moved++; await new Promise((r) => setTimeout(r, 50)); } // let the page breathe between two books
  }
  await d.meta.put({ key: TIDIED, value: "done" });
  return moved;
}
