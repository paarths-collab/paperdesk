// "Put the highlights into the book's text": offered when the book itself is in the library too, or chosen by hand.
import { useEffect, useState } from "react";
import { booksFor, inBook, keptFromAi, ownBooks, putIntoBook, takeOutOfBook, type InBook, type Placed } from "../../lib/bring/inbook";
import { broughtOf } from "../../lib/bring/save";
import type { Doc } from "../../lib/types";
import { hrefFor } from "../router";
import "./bring.css";

/** `quiet`: only shown when a book that fits is there. */
export default function IntoBook({ docId, quiet }: { docId: string; quiet?: boolean }) {
  const [books, setBooks] = useState<{ fit: Doc[]; all: Doc[] } | null>(null);
  const [there, setThere] = useState<InBook | null>(null);
  const [choice, setChoice] = useState("");
  const [step, setStep] = useState("");
  const [out, setOut] = useState<(Placed & { book: Doc }) | null>(null);
  const [trouble, setTrouble] = useState("");
  const [byHand, setByHand] = useState(false);
  const [taking, setTaking] = useState(false);
  const [guarded, setGuarded] = useState(false);

  useEffect(() => {
    let off = false;
    void (async () => {
      if (!(await broughtOf(docId))?.marks.some((m) => m.hl)) return;
      const [fit, all, now, away] = [await booksFor(docId), await ownBooks(), await inBook(docId), await keptFromAi(docId)];
      if (!off) { setBooks({ fit, all }); setThere(now); setGuarded(away); setChoice(now?.book?.id ?? fit[0]?.id ?? ""); }
    })().catch(() => {});
    return () => { off = true; };
  }, [docId]);

  if (!books || (!there && (!books.all.length || (quiet && !books.fit.length)))) return null;
  const book = books.all.find((b) => b.id === choice);

  if (!books.fit.length && !byHand && !out && !there) return <p className="bring-hand"><button type="button" className="btn sm ghost" onClick={() => setByHand(true)}>Put these highlights into a book…</button></p>;

  const failed = (e: unknown) => setTrouble((e as Error).message || "That didn’t work. Please try again.");
  const put = async () => {
    if (!book) return;
    setTrouble(""); setStep("Looking for your highlights in the book");
    try {
      const placed = await putIntoBook(docId, book.id, (p) => setStep(`${p.text}: ${p.done + 1} of ${p.total}`));
      setOut({ ...placed, book });
      setThere(await inBook(docId));
    } catch (e) { failed(e); }
    setStep("");
  };
  const takeOut = () => {
    setTrouble(""); setTaking(true);
    void takeOutOfBook(docId).then(() => { setOut(null); setThere(null); }, failed).finally(() => setTaking(false));
  };

  const shown = out?.book ?? there?.book;
  const yours = (n: number) => `${n.toLocaleString("en-GB")} of your highlights`;
  const are = (n: number) => `${yours(n)} ${n === 1 ? "is" : "are"}`;
  const here = there ? there.n - there.away - there.elsewhere : 0;
  const movable = !there || there.rest + there.away > 0;
  const elsewhere = !!there?.elsewhere && <p role="status">{are(there.elsewhere)} in a book that isn’t on this device.</p>;
  const aiToo = guarded && book && !book.noAi && <p className="muted small">AI may then use them with the book.</p>;
  const takeButton = <button type="button" className="btn sm ghost" disabled={taking || !!step} onClick={takeOut}>Take them out again</button>;

  return (
    <section className="bring-into" aria-label="Put the highlights into the book’s text">
      {shown ? (
        <>
          <p role="status">{!out ? `${are(here)} in “${shown.title}”.`
            : out.of ? `${out.found} of ${out.of} found in “${shown.title}”.${out.of > out.found ? " The rest stay here." : ""}` : "They are in the book already."}</p>
          {elsewhere}
          {!out && movable && aiToo}
          <div className="bring-acts">
            <a className="btn sm" href={hrefFor.read(shown.id)}>Open the book</a>
            {there && takeButton}
            {!out && book && movable && <button type="button" className="btn sm ghost" disabled={!!step} onClick={() => void put()}>Look for the others</button>}
          </div>
        </>
      ) : (
        <>
          {!!there?.away && (
            <>
              <p role="status">{are(there.away)} in a book that is in Trash.</p>
              <div className="bring-acts">{takeButton}</div>
            </>
          )}
          {elsewhere}
          {movable && books.all.length > 0 && <>
          <p>{books.fit.length ? <>You have “{books.fit[0].title}” too.</> : "Which book are they from?"}</p>
          {aiToo}
          <div className="bring-acts">
            {(books.fit.length !== 1) && (
              <select aria-label="Which book" value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">Choose the book…</option>
                {books.all.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            )}
            <button type="button" className="btn sm" disabled={!book || !!step || taking} onClick={() => void put()}>Put the highlights into the book’s text</button>
          </div>
          </>}
        </>
      )}
      {(step || taking) && <p className="muted small" role="status">{step || "Taking them out of the book…"}</p>}
      {trouble && <p className="danger small" role="alert">{trouble}</p>}
    </section>
  );
}
