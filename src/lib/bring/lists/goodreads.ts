// Goodreads's library export: books, not links. They become a list of what was read, never items with made-up text.
import { tagList } from "./fields";
import { emptyList, skip, type ListRead } from "./types";

export const isGoodreads = (head: string[]) => ["book id", "title", "exclusive shelf"].every((n) => head.includes(n));

/** A review is written with some HTML; spoilers stay marked as such. */
function plainReview(review: string): string {
  // A review is shown up to 4000 characters; what is looked through is cut too.
  const s = review.slice(0, 20_000);
  if (!s.trim()) return "";
  const page = new DOMParser().parseFromString(s.replace(/<br\s*\/?>/gi, "\n").replace(/<spoiler>[\s\S]*?<\/spoiler>/gi, "(spoiler left out)"), "text/html");
  return page.body.textContent!.trim().slice(0, 4000);
}

export function readGoodreads(rows: Record<string, string>[]): ListRead {
  const out = emptyList("goodreads");
  for (const r of rows) {
    const title = r.title?.replace(/\s+/g, " ").trim();
    if (!title) { skip(out, "no title"); continue; }
    const date = /^(\d{4})[/-](\d\d)[/-](\d\d)$/.exec(r["date read"]?.trim() ?? "");
    out.books.push({
      title, author: r.author?.replace(/\s+/g, " ").trim() ?? "", rating: Math.max(0, Math.min(5, Number(r["my rating"]) || 0)), review: plainReview(r["my review"] ?? ""),
      dateRead: date ? `${date[1]}-${date[2]}-${date[3]}` : "", shelf: r["exclusive shelf"]?.trim() || "read", shelves: tagList(r.bookshelves),
    });
  }
  return out;
}
