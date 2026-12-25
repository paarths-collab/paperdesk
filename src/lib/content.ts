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
