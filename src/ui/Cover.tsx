import { useEffect, useState } from "react";
import type { Doc } from "../lib/types";
import { otherLang } from "./common";
import { kindLabel, statusOf } from "./library-logic";

/** An item's picture, or a plain cover in its genre's colour with the title on it. The size comes from CSS. */
export function Cover({ d }: { d: Pick<Doc, "kind" | "title" | "author" | "leadImage" | "lang"> }) {
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => setImgOk(true), [d.leadImage]);
  return (
    <span className="thumb" aria-hidden="true">
      {d.leadImage && imgOk && <img src={d.leadImage} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={() => setImgOk(false)} />}
      <span className="tk">{kindLabel(d.kind)}</span>
      <span className="tt" lang={otherLang(d.lang)}>{d.title}</span>
      {d.author && <span className="ta">{d.author}</span>}
    </span>
  );
}

/** "Finished", "42% read" or "Not started", as a coloured pill. */
export function StatusPill({ d }: { d: Pick<Doc, "done" | "progress"> & Partial<Pick<Doc, "extractor">> }) {
  const st = statusOf(d);
  return <span className={`pill is-${st}`}>{st === "finished" ? "Finished" : st === "reading" ? `${Math.round((d.progress || 0) * 100)}% read` : st === "later" ? "Not fetched yet" : "Not started"}</span>;
}
