// The one card for a finished item: what they marked and learned, in numbers they can check, one line about what they
// take from it, and where to go next. It lies in the page; nothing waits for it. Used in the reader and on the item's page.
import { useId, useState } from "react";
import { hrefFor } from "../router";
import { saidNumbers, type Numbers } from "./numbers";
import "./finish.css";

export interface FinishCardProps {
  docId: string;
  numbers: Numbers;
  /** What they wanted from it ("" = nothing said). */
  goal: string;
  next?: { id: string; title: string };
  /** What they had typed here before, and hadn't kept. */
  draft: string;
  /** Keeps what is being typed, at once: a turned phone or a reload takes the card down. */
  onDraft(said: string): void;
  /** Keeps their sentence. */
  onKeep(said: string): Promise<unknown>;
  onClose(): void;
}

export function FinishCard({ docId, numbers, goal, next, draft, onDraft, onKeep, onClose }: FinishCardProps) {
  const id = useId(), [said, setSaid] = useState(draft), [state, setState] = useState<"" | "busy" | "kept" | "failed">("");
  const counted = saidNumbers(numbers);
  const keep = () => {
    if (!said.trim() || state === "busy") return;
    setState("busy");
    onKeep(said.trim()).then(() => setState("kept"), () => setState("failed"));
  };
  return (
    <section className="fin" aria-labelledby={`${id}-h`}>
      <div className="fin-top">
        <h2 id={`${id}-h`}>You finished it.</h2>
        <button type="button" className="fin-x" aria-label="Close this card" onClick={onClose}>×</button>
      </div>
      {counted && <p>{counted} <a href={hrefFor.item(docId)}>See them</a></p>}
      {goal && <p>You wanted to know: <q>{goal}</q> Did you find it?</p>}
      {state === "kept" ? <p role="status">Kept in this item’s notepad.</p> : (
        <form onSubmit={(e) => { e.preventDefault(); keep(); }}>
          <label htmlFor={id}>What will you take from it? <small>One sentence is enough.</small></label>
          <div className="fin-row">
            <input id={id} value={said} maxLength={300} onChange={(e) => { setSaid(e.target.value); onDraft(e.target.value); }} />
            <button type="submit" className="fin-btn" disabled={!said.trim() || state === "busy"}>Keep</button>
          </div>
          {state === "failed" && <p className="fin-bad" role="alert">Couldn’t keep it. Try again.</p>}
        </form>
      )}
      {(numbers.cards > 0 || next) && (
        <p className="fin-next">
          {numbers.cards > 0 && <a className="fin-btn" href={hrefFor.practice({ doc: docId })}>Practise your flashcards</a>}
          {next && <a className="fin-link" href={hrefFor.read(next.id)}>Next: {next.title}</a>}
        </p>
      )}
    </section>
  );
}
