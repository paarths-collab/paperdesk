// A flashcard, made or changed: the sentence with words left out, or a question and its answer. It opens with one
// already filled in from the passage, so most of the time Save is all there is to do.
import { useId, useState } from "react";
import type { DataOf } from "../../lib/aiTasks";
import { askOnce, textKey } from "../../lib/once";
import { findQuote } from "../../lib/quotes";
import { fillGap } from "../../lib/recall";
import { addCard, removeCard, updateCard } from "../../lib/study";
import type { Card } from "../../lib/types";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { useAiHelp } from "../aiHelp";
import { useReader } from "../reader";
import { useTyped } from "../typed";
import { Icon } from "../shared";
import { Seg, Sheet } from "../sheet";
import { mayLose, useAsksToLeave } from "../../ui/leave";
import { parseHash } from "../../ui/router";
import { GapMaker } from "./GapMaker";
import { gapReady, hiddenWords } from "./gap";
import { cardFor, contextOf, gapFor, questionFor, sentenceOf, textAround, wordCardFor } from "./make";
import type { Subject } from "./subject";

type Sides = Pick<Card, "front" | "back">;
/** Most of a passage that goes along when the AI is asked for ideas. */
const PASSAGE_MAX = 20_000;

/** Up to three questions about a passage, each resting on words that are really there. */
function useIdeas({ p }: Subject) {
  const r = useReader(), ai = useAiHelp(), task = useAiTask<Sides[]>();
  const ask = (fresh?: boolean) => task.run(async (signal) => {
    const passage = p.text.slice(0, PASSAGE_MAX), near = r.api && p.about ? textAround(r.api, p, ai.readTo(p.start + p.text.length)) : "";
    const out = await askOnce("cards", { docId: r.doc.id, kind: "card-ideas", key: `${p.start}-${textKey(passage)}` }, {
      prompt: "Make 3 flashcards about the selected passage only, each about a different idea in it. The rest of the text is there to understand the passage.",
      context: ai.context({ text: near, at: near.length / 2, passage: { text: passage, section: p.section } }), signal,
    }, fresh);
    return { by: out.by, data: out.data.cards.filter((c) => c.front.trim() && c.back.trim() && findQuote(`${passage}\n${near}`, c.quote)).slice(0, 3) };
  });
  return { ...task, ask, ready: ai.ready };
}

export function CardSheet({ about, onLookUp }: { about: Subject; onLookUp(): void }) {
  const r = useReader(), { p, h, card } = about, title = r.doc.title, field = useId(), ideas = useIdeas(about);
  // Each side keeps what was typed while the other one is looked at.
  const [first] = useState(() => card ?? cardFor(p, title));
  // What it opened with: only what was changed from that is asked about, and kept.
  const [was] = useState(() => {
    const { front, back } = first.kind === "cloze" ? questionFor(p, title) : first;
    return { kind: first.kind, front, back, gap: first.kind === "cloze" ? first.front : gapFor(p)?.front ?? sentenceOf(p),
      /** Written by the AI: the idea that was picked, or the card as it was. */
      byAi: (card?.source === "ai" ? { front: card.front, back: card.back } : null) as Sides | null };
  });
  const [made, setMade, forget] = useTyped(`${r.doc.id}:card:${card?.id || h?.id || p.start}`, was);
  const { kind, gap, byAi } = made, asked: Sides = made;
  const setKind = (kind: Card["kind"]) => setMade((m) => ({ ...m, kind }));
  const setGap = (gap: string) => setMade((m) => ({ ...m, gap }));
  const setAsked = ({ front, back }: Sides) => setMade((m) => ({ ...m, front, back }));
  const setByAi = (byAi: Sides) => setMade((m) => ({ ...m, byAi }));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const typed = () => asked.front !== was.front || asked.back !== was.back || gap !== was.gap;
  const mayClose = () => { const yes = mayLose(typed()); if (yes) forget(); return yes; };
  useAsksToLeave(typed, (hash) => { const to = parseHash(hash); return to.name === "read" && to.id === r.doc.id; }, forget);

  const word = kind === "word", hiding = kind === "cloze";
  const ready = !busy && (hiding ? gapReady(gap, p.lang) : asked.front.trim() !== "" && (word || asked.back.trim() !== ""));
  const save = async () => {
    const { front, back } = hiding ? { front: gap.trim(), back: hiddenWords(gap) } : { front: asked.front.trim(), back: asked.back.trim() };
    // Shown with the answer: the sentence it comes from, unless the card says that already.
    const around = card?.context || (hiding ? gapFor(p)?.context ?? "" : word ? wordCardFor(p).context : contextOf(p));
    const row = { kind, front, back, context: around === back || (hiding && around === fillGap(gap)) ? "" : around, source: byAi && (byAi.front === front || byAi.back === back) ? "ai" as const : "me" as const };
    setBusy(true); setError("");
    try {
      if (card) await updateCard(card.id, row); else await addCard({ ...row, docId: r.doc.id, highlightId: h?.id ?? "" });
      forget();
      r.setSheet(null);
      r.toast(card ? "Flashcard saved" : "Flashcard made");
    } catch (e) { setError(`That couldn’t be saved. ${(e as Error).message}`); setBusy(false); }
  };
  const remove = async () => {
    try {
      await removeCard(card!.id);
      forget();
      r.setSheet(null);
      r.toast("Flashcard removed", false, { label: "Undo", run: () => { void updateCard(card!.id, {}).then(() => r.toast("The flashcard is back"), () => {}); } });
    } catch (e) { setError(`That couldn’t be removed. ${(e as Error).message}`); }
  };

  return (
    <Sheet
      id="card" mayClose={mayClose} title={word ? "Word to learn" : "Flashcard"} lead={card ? undefined : "You’ll be asked tomorrow, then less and less often."}
      footer={<>
        {card && <button type="button" className="rx-btn is-quiet" onClick={remove}>Remove</button>}
        <button type="button" className="rx-btn is-main" disabled={!ready} onClick={save}>Save</button>
      </>}
    >
      {(first.kind === "basic" || first.kind === "cloze") && <Seg name="Kind of flashcard" value={hiding ? "cloze" : "basic"} options={[["cloze", "Hide a word"], ["basic", "Question"]]} onPick={setKind} />}
      {hiding ? (
        <>
          <GapMaker front={gap} lang={p.lang} onChange={setGap} />
          <p className="rx-note" role="status">{gapReady(gap, p.lang) ? "Tap a word to hide it, or to show it again." : gap.includes("{{") ? "Leave a few words to go by." : "Tap the word you want to be asked for."}</p>
        </>
      ) : (
        <div className="af-fields" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready) void save(); }}>
          <label htmlFor={`${field}q`}>{word ? "Word" : "Question"}</label>
          <textarea id={`${field}q`} className="rx-field" rows={word ? 1 : 2} value={asked.front} onChange={(e) => setAsked({ ...asked, front: e.target.value })} />
          <label htmlFor={`${field}a`}>{word ? "What it means" : "Answer"}</label>
          <textarea id={`${field}a`} className="rx-field" rows={word ? 2 : 3} value={asked.back} data-first={!asked.back || undefined} onChange={(e) => setAsked({ ...asked, back: e.target.value })} />
        </div>
      )}
      {word ? <button type="button" className="rx-btn is-quiet af-extra" onClick={() => { if (mayClose()) onLookUp(); }}><Icon name="search" />Look it up</button>
        : ideas.ready && (ideas.state === "idle" || ideas.state === "failed") && <button type="button" className="rx-btn is-quiet af-extra" onClick={() => void ideas.ask()}><Icon name="sparkles" />Suggest with AI</button>}
      {ideas.state === "asking" && <AiWait onStop={ideas.stop}>Thinking of questions about this passage…</AiWait>}
      {ideas.state === "failed" && <AiProblem error={ideas.error} />}
      {ideas.state === "done" && (ideas.data.length ? (
        <div className="af-ideas">
          <h3>Pick one, then change what you like</h3>
          {ideas.data.map((c) => (
            <button key={c.front} type="button" className="rx-tile" aria-pressed={byAi?.front === c.front && byAi.back === c.back} onClick={() => { setByAi(c); setAsked({ front: c.front, back: c.back }); setKind("basic"); }}>
              <span className="rx-words"><b>{c.front}</b><small>{c.back}</small></span>
            </button>
          ))}
          <AiBy by={ideas.by} />
        </div>
      ) : <p className="rx-note">The suggestions didn’t fit the text, so they’re left out. <button type="button" className="af-link" onClick={() => void ideas.ask(true)}>Ask again</button></p>)}
      {error && <p className="rx-error" role="alert">{error}</p>}
    </Sheet>
  );
}
