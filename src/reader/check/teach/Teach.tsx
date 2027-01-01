// Explaining it back, on the screen: the step where someone tells it (by voice or in writing), and what the AI made
// of it. Without AI the main points follow instead (../Steps.tsx), with what they mentioned marked.
import { useAiHold } from "../../../lib/aiHold";
import { useId, useRef, useState, type ReactNode } from "react";
import { begin, join, starters, tongueOf } from "../../../lib/teach";
import { AiBy } from "../../../ui/AiTask";
import { useReader } from "../../reader";
import { Icon } from "../../shared";
import type { Ask } from "../asks";
import { useDictated } from "../dictated";
import type { Score } from "../save";
import { Foot, onDone, useTurn } from "../turn";
import type { Check } from "../useCheck";
import { saysNothing, scoreOf } from "./compare";
import "./teach.css";

/** An earlier explanation, folded away until it is wanted. */
export const Said = ({ name, text, lang, children }: { name: string; text: string; lang: string; children?: ReactNode }) => (
  <details className="tb-said">
    <summary>{name}</summary>
    <p lang={lang} dir="auto">{text}</p>
    {children}
  </details>
);
/** How this go compares with the one before, when both were counted, and in the same way. */
export function Progress({ c, score }: { c: Check; score: Score | undefined }) {
  const last = c.last;
  return score?.of && last?.of && last.by === score.by ? <p className="ck-lead">Last time you had {last.had} of {last.of} points. This time {score.had} of {score.of}.</p> : null;
}

/** “Keep my explanation”: into the item's notepad, in the person's own words and marked as theirs. */
export function KeepMine({ c }: { c: Check }) {
  return (
    <>
      <button type="button" className="ck-link" aria-disabled={c.noted} onClick={c.keepInNotepad}><Icon name={c.noted ? "check" : "notepad"} />{c.noted ? "It’s in your notepad" : "Keep my explanation in my notepad"}</button>
      <span className="sr" role="status">{c.noted && "It’s in your notepad"}</span>
    </>
  );
}

export function Explain({ c }: { c: Check }) {
  const { doc } = useReader(), id = useId(), { box } = useTurn(c.part?.kind ?? "", false), field = useRef<HTMLTextAreaElement>(null), [empty, setEmpty] = useState(false);
  const tongue = tongueOf(c.lang, c.part?.text ?? "");
  const say = useDictated(c, tongue, useAiHold(doc));
  const written = !!c.mine.trim();
  const go = () => {
    if (say.busy) return;
    if (!written) { setEmpty(true); field.current?.focus(); return; }
    void c.explain();
  };
  const start = (s: string) => {
    c.write((t) => begin(t, s));
    // After React has put the words in, so that the cursor goes to their end.
    requestAnimationFrame(() => { const el = field.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); });
  };
  return (
    <div className="ck-step tb-explain" ref={box}>
      <h2 id={id} data-ask tabIndex={-1}>Imagine a friend asks: what was that about?</h2>
      <p className="ck-lead" id={`${id}-more`}>Tell them in your own words. Say it or write it.</p>
      {c.last && <Said name="What you said last time" text={c.last.text} lang={c.lang} />}
      <textarea ref={field} className="rx-field ck-own" data-write rows={5} aria-label="Your explanation" aria-describedby={`${id}-more`} value={c.mine} lang={c.lang} dir="auto"
        onChange={(e) => c.write(e.target.value)} onKeyDown={onDone(go)} />
      {say.ui}
      {!say.busy && !say.asking && (
        <div className="tb-helps">
          <button type="button" className="tb-say" onClick={say.start}><Icon name="mic" />{written ? "Say more" : "Say it"}</button>
          <div role="group" aria-label="Stuck? Start with">
            {starters(c.mine, tongue).map((s) => <button key={s} type="button" className="tb-start" onClick={() => start(s)}>{s}…</button>)}
          </div>
        </div>
      )}
      <Foot>
        {empty && !written && <p className="tb-sends" role="alert">Say or write a sentence or two first.</p>}
        {c.sends && <p className="tb-sends">{c.sends}</p>}
        <button type="button" className="rx-btn is-main" data-main aria-disabled={say.busy} onClick={go}>{c.aiCompares && <Icon name="sparkles" />}How did I do?</button>
        {!written && !say.busy && <button type="button" className="rx-btn is-quiet" onClick={() => void c.points()}>Just show me the main points</button>}
      </Foot>
    </div>
  );
}

const See = ({ ask, onLook, about }: { ask: Ask; onLook(q: Ask): void; about: string }) => (
  <button type="button" className="ck-link" aria-label={`See it in the text: ${about}`} onClick={() => onLook(ask)}><Icon name="book" />See it in the text</button>
);

/** What they got, what is missing, what the text says differently, and one question to think further. */
export function Result({ c, onRead, onLook }: { c: Check; onRead(): void; onLook(q: Ask): void }) {
  const { got, missing, mistaken, unproved, question, by } = c.compared!, { box } = useTurn("compared", false), gaps = missing.length + mistaken.length;
  const nothing = saysNothing(c.compared!);
  return (
    <div className="ck-step tb-result" ref={box}>
      <h2 data-ask tabIndex={-1}>{got.length ? "Here’s what you got" : nothing ? "The AI couldn’t compare this." : "That’s a different take from the text."}</h2>
      {!!got.length && <ul className="tb-got">{got.map((g) => <li key={g}><Icon name="check" /><span dir="auto">{g}</span></li>)}</ul>}
      <Progress c={c} score={scoreOf(c.compared!)} />
      {!!missing.length && (
        <section>
          <h3>You didn’t mention</h3>
          <ul>{missing.map((m) => <li key={m.ask.card.id}><p dir="auto">{m.idea}</p><See ask={m.ask} onLook={onLook} about={m.idea} /></li>)}</ul>
        </section>
      )}
      {!!mistaken.length && (
        <section>
          <h3>The text says something else</h3>
          <ul>{mistaken.map((m) => (
            <li key={m.ask.card.id}>
              {m.said && <p className="tb-you" dir="auto"><b>You said:</b> {m.said}</p>}
              <p dir="auto"><b>The text says:</b> {m.instead}</p>
              <See ask={m.ask} onLook={onLook} about={m.instead} />
            </li>
          ))}</ul>
        </section>
      )}
      {c.compared!.lastOnly && !nothing && <p className="ck-lead">Only the last two pages of this part were compared.</p>}
      {!gaps && !!got.length && !unproved && !c.compared!.lastOnly && <p className="ck-lead">Nothing important is missing.</p>}
      {!!unproved && !nothing && <p className="ck-lead">Some of what the AI said couldn’t be matched to the text, so it is left out.</p>}
      {!!gaps && (c.brought === null
        ? <button type="button" className="ck-link" onClick={() => void c.bring()}><Icon name="cards" />Add what I missed to my flashcards</button>
        : <p className="ck-lead tb-brought" role="status">{c.brought.says}{!!c.brought.n && <> <button type="button" className="ck-undo" aria-label="Undo: don’t add them" onClick={() => void c.unbring()}>Undo</button></>}</p>)}
      {question && <section><h3>Something to think about</h3><p dir="auto">{question}</p></section>}
      {(!got.length || !!unproved) && <button type="button" className="ck-link" onClick={() => void c.points()}><Icon name="line" />Show me the main points</button>}
      <div>
        <Said name="What you said" text={c.mine.trim()} lang={c.lang}><KeepMine c={c} /></Said>
        {c.last && <Said name="What you said last time" text={c.last.text} lang={c.lang} />}
      </div>
      <AiBy by={by} />
      <Foot both>
        <button type="button" className="rx-btn" onClick={c.again}>Try again</button>
        <button type="button" className="rx-btn is-main" data-main onClick={onRead}>Go on reading</button>
      </Foot>
    </div>
  );
}
