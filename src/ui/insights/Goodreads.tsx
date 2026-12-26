// What was read before and elsewhere, as Goodreads had it. Kept apart from what was measured here, and said so.
import { BOOK_KIND } from "../../lib/bring/lists/store";
import type { ReadBook } from "../../lib/bring/lists/types";
import { listKept } from "../../lib/study";
import { useLive } from "../../lib/useLive";
import { hrefFor } from "../router";
import { many } from "./words";

export function FromGoodreads({ now }: { now: number }) {
  const books = useLive<ReadBook[]>(async () => (await listKept("", BOOK_KIND)).map((k) => k.data as ReadBook).filter((b) => b.shelf === "read"), [], []);
  if (!books.length) return null;
  const year = String(new Date(now).getFullYear()), thisYear = books.filter((b) => b.dateRead.startsWith(year)).length;
  return (
    <section className="in-part" aria-labelledby="in-goodreads">
      <h2 id="in-goodreads">Books from Goodreads</h2>
      <p>{many(books.length, "book")} marked as read there{thisYear ? `, ${thisYear} of them in ${year}` : ""}. They are not counted in the figures above.</p>
      <p><a className="btn ghost" href={`${hrefFor.bring()}?page=lists`}>See the list</a></p>
    </section>
  );
}
