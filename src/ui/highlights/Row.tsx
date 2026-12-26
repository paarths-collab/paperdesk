// One highlight in the list: the passage, its note, where it is from and what it is. Opening it in the text is one
// tap; everything else is behind ⋯. A passage that was confusing also offers to explain it, and "Got it".
import { NoteText } from "../map/NoteText";
import { passageWords } from "../../lib/highlightWords";
import { memo, useState, type CSSProperties } from "react";
import { quoteHref } from "../../lib/notesMarkdown";
import type { Highlight } from "../../lib/types";
import { otherLang } from "../common";
import { Icon } from "../icons";
import { cardColor } from "../quoteCard";
import { hrefFor } from "../router";
import { Menu } from "./Menu";
import type { HlRow, Kind } from "./model";

export type Act = "copy" | "edit" | "kind" | "card" | "action" | "picture" | "remove" | "gotIt";
/** A passage this long is shown in part until asked for. */
const LONG = 420;
export const explainHref = (h: Highlight) => `${hrefFor.highlight(h.docId, h.id)}&do=explain`;

export const Row = memo(function Row({ row, kind, picked, grouped, onPick, onAct }: {
  row: HlRow;
  kind: Kind;
  picked: boolean;
  /** Under a heading with the item's title, which then needn't be said again. */
  grouped: boolean;
  onPick(id: string): void;
  onAct(what: Act, row: HlRow): void;
}) {
  const { h, title, docGone } = row, [all, setAll] = useState(false), long = h.text.length > LONG;
  const clear = kind.does === "confusing";
  const item = (what: Act, label: string, icon: string, danger = false) => ({ label, icon: <Icon name={icon} />, danger, run: () => onAct(what, row) });
  return (
    <li className={`hl-row${picked ? " is-picked" : ""}`} style={{ "--q": cardColor(h.color) } as CSSProperties}>
      <label className="hl-pick">
        <input type="checkbox" checked={picked} onChange={() => onPick(h.id)} aria-label={`Select: ${passageWords(h).slice(0, 60)}`} />
      </label>
      <div className="hl-body">
        <blockquote dir="auto" lang={otherLang(row.lang)}>{long && !all ? `${passageWords(h).slice(0, LONG).replace(/\s+\S*$/, "")}…` : passageWords(h)}</blockquote>
        {long && <button type="button" className="hl-all" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show less" : "Show all of it"}</button>}
        {h.note.trim() ? <p className="hl-note" dir="auto"><Icon name="note" /><span className="sr">Note: </span><NoteText text={h.note} id={h.id} /></p> : null}
        <div className="hl-foot-row">
          <p className="hl-src">
            <span className="hl-what"><i aria-hidden="true" />{kind.label}</span>
            {!docGone ? (
              <a href={quoteHref(h.docId, h.id)} title="Show in the article">
                <span className="sr">Show in </span><span>{grouped ? h.section || "Open" : h.section && h.section !== "Introduction" ? `${title} · ${h.section}` : title}</span> ↗
              </a>
            ) : <span lang={otherLang(row.lang)}>{title}</span>}
            {h.tags?.map((t) => <span key={t} className="note-tag">{t}</span>)}
          </p>
          <Menu label={`More for “${passageWords(h).slice(0, 40)}”`} className="btn ghost sm hl-dots" items={[
            item("edit", h.note ? "Note and tags" : "Add a note or tags", "note"),
            item("kind", "Change what it is", "marker"),
            item("copy", "Copy", "copy"),
            item("picture", "Share as a picture", "share"),
            !docGone && item("card", "Make a flashcard", "cards"),
            !docGone && item("action", "Make an action", "task"),
            !docGone && !clear && { label: "Explain", icon: <Icon name="bulb" />, href: explainHref(h) },
            item("remove", "Remove", "trash", true),
          ]}><Icon name="more" /></Menu>
        </div>
        {clear && (
          <p className="hl-clear">
            {!docGone && <a className="btn sm" href={explainHref(h)}><Icon name="bulb" />Explain</a>}
            <button type="button" className="btn sm" onClick={() => onAct("gotIt", row)}><Icon name="check" />Got it</button>
          </p>
        )}
      </div>
    </li>
  );
});
