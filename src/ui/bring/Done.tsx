// After saving: one calm line about what came, and the few things that may be wanted next.
import { useState } from "react";
import { cardsFromHighlights } from "../../lib/bring/cards";
import type { Saved } from "../../lib/bring/save";
import type { Doc } from "../../lib/types";
import { hrefFor } from "../router";
import IntoBook from "./IntoBook";

const many = (n: number, one: string) => `${n.toLocaleString("en-GB")} ${one}${n === 1 ? "" : "s"}`;

export function Done(props: { saved: Saved & { words: number; files: number }; docs: Doc[]; onUndo: () => void; onMore: () => void; busy: boolean }) {
  const { saved, docs } = props;
  const [cards, setCards] = useState<number | "making" | null>(null);
  const parts = [docs.length && many(docs.length, "book"), saved.highlights && many(saved.highlights, "highlight"), saved.words && many(saved.words, "word card")].filter(Boolean);

  const make = async () => {
    setCards("making");
    setCards(await cardsFromHighlights(saved.docIds, docs[0]?.lang).catch(() => 0));
  };

  return (
    <>
      <p role="status">{parts.length ? `Saved: ${parts.join(", ")}.` : saved.files ? "" : "There was nothing new."}{saved.files ? ` ${many(saved.files, "book file")} being added to your library.` : ""}</p>
      {saved.warning && <p className="danger small" role="alert">{saved.warning}</p>}
      <div className="bring-foot">
        {docs.length === 1 && <a className="btn primary" href={hrefFor.read(docs[0].id)}>Read your highlights</a>}
        {docs.length > 1 && <a className="btn primary" href={hrefFor.library()}>Open the Library</a>}
        {!docs.length && saved.files > 0 && <a className="btn primary" href={hrefFor.add("file")}>See the files</a>}
        {!docs.length && saved.words > 0 && <a className="btn primary" href={hrefFor.practice()}>Practise the words</a>}
      </div>
      {saved.highlights > 0 && (
        <div className="bring-offer">
          {cards === null ? <><p>Make flashcards from these?</p><button type="button" className="btn sm" onClick={() => void make()}>Make flashcards</button></>
            : <p role="status">{cards === "making" ? "Making flashcards…" : cards ? <>{many(cards, "flashcard")} made. <a href={hrefFor.practice()}>Practise</a></> : "No sentence here was right for a flashcard."}</p>}
        </div>
      )}
      {docs.slice(0, 20).map((d) => <IntoBook key={d.id} docId={d.id} quiet={docs.length > 1} />)}
      <div className="bring-foot">
        {(docs.length > 0 || saved.words > 0) && <button type="button" className="btn ghost" disabled={props.busy} onClick={props.onUndo}>Undo this import</button>}
        <button type="button" className="btn ghost" onClick={props.onMore}>Bring in more</button>
      </div>
    </>
  );
}
