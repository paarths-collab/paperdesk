// Small pieces that the results, the ways to look around and the quick switch share.
import { otherLang } from "../common";
import type { CSSProperties, ReactNode } from "react";
import { genreColor } from "../../lib/palette";
import type { Doc } from "../../lib/types";
import type { Piece } from "../../lib/find";
import { Cover } from "../Cover";
import { imageFor } from "../editions";
import { kindLabel, lengthLabel, statusOf } from "../library-logic";

/** Text with the words that were looked for marked in it. */
export function Marked({ pieces }: { pieces: Piece[] }) {
  return <>{pieces.map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : p.text))}</>;
}

/** The small cover of an item. */
export const Thumb = ({ d }: { d: Doc }) =>
  <span className="xp-thumb" style={{ "--c": genreColor(d.genre) } as CSSProperties}><Cover d={{ ...d, leadImage: imageFor(d) }} /></span>;

/** "4 min · 20% read" */
export function facts(d: Pick<Doc, "kind" | "words" | "done" | "progress">): string {
  const status = statusOf(d);
  return [d.kind === "article" ? "" : kindLabel(d.kind), lengthLabel(d), status === "finished" ? "Finished" : status === "reading" ? `${Math.round(d.progress * 100)}% read` : ""].filter(Boolean).join(" · ");
}
/** What an item is called in a sentence: "12 more in this book". */
export const noun = (kind: Doc["kind"]) => ({ book: "book", pdf: "PDF", article: "article", "web-summary": "summary" })[kind];

/** An item as one line: cover, title, and what is worth knowing about it. */
export function ItemLine({ d, title, about }: { d: Doc; title?: ReactNode; about?: ReactNode }) {
  return <>
    <Thumb d={d} />
    <span className="xp-body">
      <b dir="auto" lang={otherLang(d.lang)}>{title ?? (d.title || "Untitled")}</b>
      <small>{about ?? facts(d)}</small>
    </span>
  </>;
}
