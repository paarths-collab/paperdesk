import { useState } from "react";
import type { HermesSuggestion } from "../../lib/hermesContract";
import { recordHermesFeedback } from "../../lib/hermesMemory";
import { messageFor } from "../../ui/errors";
import { useReader } from "../reader";
import { Group, Seg, Sheet, Toggle } from "../sheet";
import type { Passage } from "./HermesCoach";
import { accept, sourceRange } from "./save";

export function Suggestion({ result, passage, back, handled }: {
  result: HermesSuggestion; passage: Passage; back(kind?: "card" | "action"): void;
  handled?(status: "saved" | "skipped"): void;
}) {
  const r = useReader(), card = result.kind === "card";
  const [title, setTitle] = useState(result.title), [answer, setAnswer] = useState(result.answer);
  const [when, setWhen] = useState<"today" | "tomorrow">("tomorrow"), [helpful, rate] = useState(false);
  const [busy, setBusy] = useState(false), [error, fail] = useState("");
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const undo = await accept(r.doc.id, passage, { ...result, title, answer }, when === "tomorrow", helpful);
      if (handled) handled("saved"); else r.setSheet(null);
      r.toast(card ? "Flashcard saved for tomorrow" : "Added to your actions", false, {
        label: "Undo", run: () => void undo().catch((e) => r.toast(messageFor(e), true)),
      });
    } catch (e) { fail(messageFor(e)); setBusy(false); }
  };
  const feedback = async (rating: "skip" | "too-long" | "unhelpful") => {
    setBusy(true);
    try {
      await recordHermesFeedback(card ? "card" : "action", rating);
      if (rating === "too-long") { back(card ? "card" : "action"); r.toast("Saved. Include your ratings for a shorter suggestion."); }
      else { if (handled) handled("skipped"); else r.setSheet(null); r.toast("Skipped. Hermes will use your feedback."); }
    } catch (e) { fail(messageFor(e)); setBusy(false); }
  };
  const show = () => { r.setSheet(null); r.api?.revealRange(...sourceRange(passage, result.quote)); };
  return (
    <Sheet id={handled ? "learning" : "hermes"} title={card ? "A flashcard from Hermes" : "An action from Hermes"} className="hc"
      lead="AI suggestion · Check the source and edit before saving." mayClose={() => !busy}
      footer={<>
        <button type="button" className="rx-btn is-quiet" disabled={busy} onClick={() => feedback("skip")}>Skip</button>
        <button type="button" className="rx-btn is-main" disabled={busy || !title.trim() || (card && !answer.trim())} onClick={save}>
          {card ? "Save flashcard" : "Save action"}
        </button>
      </>}>
      <p className="hc-why"><b>Why this matters</b> {result.why}</p>
      <label className="hc-label">{card ? "Question" : "What will you do?"}
        <textarea className="rx-field" rows={2} maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      {card ? <>
        <label className="hc-label">Answer
          <textarea className="rx-field" rows={3} maxLength={800} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </label>
        <Toggle name="Rate this flashcard helpful" about="Use this rating for future suggestions." on={helpful} onChange={rate} />
      </> : <>
        {result.answer && <p className="rx-note">{result.answer}</p>}
        <Group title="When">
          <Seg name="When" value={when} options={[["today", "Today"], ["tomorrow", "Tomorrow"]]} onPick={setWhen} />
        </Group>
      </>}
      <blockquote dir="auto">{result.quote}</blockquote>
      <div className="hc-more">
        <button type="button" className="rx-btn is-quiet" onClick={show} disabled={busy}>Show in text</button>
        <button type="button" className="rx-btn is-quiet" onClick={() => feedback("unhelpful")} disabled={busy}>Not useful</button>
        <button type="button" className="rx-btn is-quiet" onClick={() => feedback("too-long")} disabled={busy}>Too long</button>
        <button type="button" className="rx-btn is-quiet" onClick={() => back()} disabled={busy}>{handled ? "Back to guide" : "Change focus"}</button>
      </div>
      {error && <p className="rx-error" role="alert">{error}</p>}
    </Sheet>
  );
}
