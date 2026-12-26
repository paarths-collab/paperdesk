// "Put the highlights into the book's text": offered when the book itself is in the library too, or chosen by hand.
import { useEffect, useState } from "react";
import { booksFor, ownBooks, putIntoBook, takeOutOfBook, type Placed } from "../../lib/bring/inbook";
import { broughtOf } from "../../lib/bring/save";
import type { Doc } from "../../lib/types";
import { hrefFor } from "../router";
import "./bring.css";

/** `quiet`: only shown when a book that fits is there. */
export default function IntoBook({ docId, quiet }: { docId: string; quiet?: boolean }) {
  const [books, setBooks] = useState<{ fit: Doc[]; all: Doc[] } | null>(null);
  const [choice, setChoice] = useState("");
  const [step, setStep] = useState("");
  const [out, setOut] = useState<(Placed & { book: Doc }) | null>(null);
  const [trouble, setTrouble] = useState("");
  const [byHand, setByHand] = useState(false);

  useEffect(() => {
    let off = false;
    void (async () => {
      if (!(await broughtOf(docId))?.marks.some((m) => m.hl)) return;
      const [fit, all] = [await booksFor(docId), await ownBooks()];
      if (!off) { setBooks({ fit, all }); setChoice(fit[0]?.id ?? ""); }
    })().catch(() => {});
    return () => { off = true; };
  }, [docId]);

  if (!books || !books.all.length || (quiet && !books.fit.length)) return null;
  const book = books.all.find((b) => b.id === choice);

  if (!books.fit.length && !byHand && !out) return <p className="bring-hand"><button type="button" className="btn sm ghost" onClick={() => setByHand(true)}>Put these highlights into a book…</button></p>;

  const put = async () => {
    if (!book) return;
    setTrouble(""); setStep("Looking for your highlights in the book");
    try {
      setOut({ ...(await putIntoBook(docId, book.id, (p) => setStep(`${p.text}: ${p.done + 1} of ${p.total}`))), book });
    } catch (e) { setTrouble((e as Error).message || "That didn’t work. Please try again."); }
    setStep("");
  };

  return (
    <section className="bring-into" aria-label="Put the highlights into the book’s text">
      {out ? (
        <>
          <p role="status">{out.of ? `${out.found} of ${out.of} found in “${out.book.title}”.` : "They are in the book already."}{out.of > out.found ? " The rest stay here." : ""}</p>
          <div className="bring-acts">
            <a className="btn sm" href={hrefFor.read(out.book.id)}>Open the book</a>
            {out.ids.length > 0 && <button type="button" className="btn sm ghost" onClick={() => void takeOutOfBook(docId, out.ids).then(() => setOut(null))}>Take them out again</button>}
          </div>
        </>
      ) : (
        <>
          <p>{books.fit.length ? <>You have “{books.fit[0].title}” too.</> : "Which book are they from?"}</p>
          <div className="bring-acts">
            {(books.fit.length !== 1) && (
              <select aria-label="Which book" value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">Choose the book…</option>
                {books.all.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            )}
            <button type="button" className="btn sm" disabled={!book || !!step} onClick={() => void put()}>Put the highlights into the book’s text</button>
          </div>
          {step && <p className="muted small" role="status">{step}</p>}
          {trouble && <p className="danger small" role="alert">{trouble}</p>}
        </>
      )}
    </section>
  );
}
