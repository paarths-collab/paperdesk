// Two devices can each bring in their own version of a file before they have synced. Sync joins what they remember,
// but takes an item's page whole from one of them: the page is then made again from all the marks, so that no
// highlight is left without its words.
import { wholeDoc } from "../content";
import type { ReaderDB } from "../db";
import { renderBook } from "./book";
import { PAGE_TABLES, rewritePage } from "./page";
import { BRING, importWrote, summaryOf, type Brought } from "./save";

export const words = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";

export async function mendPages(d: ReaderDB, docIds: string[]): Promise<void> {
  await d.transaction("rw", [...PAGE_TABLES(d), d.kept], async () => {
    for (const docId of docIds) {
      const row = await d.docs.get(docId);
      const kept = (await d.kept.where("docId").equals(docId).toArray()).find((k) => k.kind === BRING && !k.deleted);
      // One in Trash stays as it is: writing on its page would bring it back.
      if (!row || row.deleted || !kept) continue;
      const { marks, source, url } = kept.data as Brought;
      const was = await wholeDoc(d, row), page = renderBook(marks, source, url);
      if (words(was.html) === words(page.html)) continue;
      // The summary is brought up to date only while it is still one that an import wrote.
      await rewritePage(d, row, page.html, page.text, importWrote(row.summary, source) ? { summary: summaryOf(marks, source) } : {});
    }
  });
}
