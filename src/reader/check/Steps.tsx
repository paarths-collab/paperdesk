// What the window of a check shows, one thing at a time: a place for one's own words, a main point, a question, a
// flashcard, and how it went. They only show and report; what happens is in useCheck.ts.
import { useAiHold } from "../../lib/aiHold";
import { useId, useMemo, type ReactNode } from "react";
import { hideGap, nextLabel } from "../../lib/recall";
import { AiBy, AiProblem, AiWait } from "../../ui/AiTask";
import { CardFace, GradeButtons } from "../../ui/practice/CardFace";
import { gapsOf, sentenceOf, suggested, verdictOf, oneWayOn } from "../../ui/practice/grade";
import { join, mentions, tongueOf } from "../../lib/teach";
import { ActionsHint } from "../actions/ActionsHint";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { useSay } from "../voiceNote/useSay";
import type { Ask } from "./asks";
import { askNow, howItWent, missedIn, whatComesBack } from "./round";
import { Explain, KeepMine, Progress } from "./teach/Teach";
import { Foot, hasKeyboard, onDone, useTurn } from "./turn";
import type { Check } from "./useCheck";

const Key = ({ children }: { children: ReactNode }) => <kbd aria-hidden="true">{children}</kbd>;

/** How many words are missing: one, or more than one. Nobody should look for a second word that isn't there. */
export const missing = (front: string) => { const gaps = gapsOf(front); return gaps.length === 1 && !/\s/.test(gaps[0].trim()) ? "Which word is missing?" : "Which words are missing?"; };
/** What a check is about, and a way to change it. */
export function About({ c }: { c: Check }) {
  const { choices, part, round, step } = c, cards = round?.kind === "due" || step === "none-due";
  if (cards) return <p className="ck-about">Flashcards from this item</p>;
  if (!part || (step === "fresh" && choices.length < 2)) return null;
  if (choices.length < 2 || step === "writing" || step === "compared" || (step === "round" && !c.over)) return <p className="ck-about">About <b>{part.name}</b></p>;
  return (
    <label className="ck-about">
      <span>About</span>
      <span className="ck-pick">
        <select value={part.kind} onChange={(e) => c.choose(e.target.value as typeof part.kind)}>{choices.map((x) => <option key={x.kind} value={x.kind}>{x.name}</option>)}</select>
        <Icon name="down" />
      </span>
    </label>
  );
}

/** Something to say, and what can be done now. */
export function Say({ title, children, foot }: { title: string; children?: ReactNode; foot: ReactNode }) {
  const { box } = useTurn(title, false);
  return <div className="ck-step" ref={box}><h2 data-ask tabIndex={-1}>{title}</h2>{children}<Foot>{foot}</Foot></div>;
}

export function Words({ c }: { c: Check }) {
  return c.teaching ? <Explain c={c} /> : <Remember c={c} />;
}
function Remember({ c }: { c: Check }) {
  const { doc } = useReader(), id = useId(), { box } = useTurn(c.part?.kind ?? "", false);
  const say = useSay((words) => c.write((t) => join(t, words)), { lang: tongueOf(c.lang, c.part?.text ?? ""), hold: useAiHold(doc) });
  return (
    <div className="ck-step" ref={box}>
      <h2 id={id} data-ask tabIndex={-1}>What do you remember?</h2>
      <p className="ck-lead" id={`${id}-more`}>A few words are enough. Try first, then look.</p>
      <textarea className="rx-field ck-own" data-write rows={5} aria-labelledby={id} aria-describedby={`${id}-more`} value={c.mine} lang={c.lang} dir="auto"
        onChange={(e) => c.write(e.target.value)} onKeyDown={onDone(c.points)} />
      {say.ui}
      {!say.busy && !say.asking && <button type="button" className="ck-link ck-say" onClick={say.start}><Icon name="mic" />Say it</button>}
      <Foot>
        <button type="button" className="rx-btn is-main" data-main aria-disabled={say.busy} onClick={() => { if (!say.busy) void c.points(); }}>Show me the main points</button>
        <button type="button" className="rx-btn is-quiet" onClick={() => void c.questions()}>{c.mayAsk && <Icon name="sparkles" />}Ask me questions instead</button>
      </Foot>
    </div>
  );
}

/** A part's name in the middle of a sentence. */
const named = (name = "") => name.replace(/^\p{Lu}/u, (l) => l.toLowerCase());

/** The AI is at work, or it didn't work out. */
export function Writing({ c }: { c: Check }) {
  const { task, part, wanted } = c, { box } = useTurn(task.state, false);
  return (
    <div className="ck-step" ref={box}>
      <div data-ask tabIndex={-1}>
        {task.state === "failed" ? <AiProblem error={task.error} onRetry={() => void c.retry()} />
          : <AiWait onStop={c.goOn}>{wanted === "quiz" ? "Writing questions about" : wanted === "digest" ? "Summing up" : "Comparing what you said with"} {named(part?.name)}…</AiWait>}
      </div>
      {task.state === "failed" && <Foot><button type="button" className="rx-btn is-main" data-main onClick={wanted === "quiz" ? c.gaps : wanted === "digest" ? c.goOn : () => void c.points()}>{wanted === "teachback" ? "Compare it myself" : "Go on without AI"}</button></Foot>}
    </div>
  );
}

interface TurnProps { c: Check; onLook(q: Ask): void }
const See = ({ onClick }: { onClick(): void }) => <button type="button" className="ck-link" onClick={onClick}><Icon name="book" />See it in the text</button>;

/** A main point: did you remember it? */
export function Point({ c, onLook }: TurnProps) {
  const round = c.round!, q = askNow(round)!, { box, tooSoon } = useTurn(String(round.answers.length), false);
  const say = (right: boolean) => () => { if (!tooSoon()) void c.answer(right); };
  const wrote = c.mine.trim(), hit = !!wrote && [q.point!, q.card.context].some((p) => mentions(p, wrote, c.lang));
  return (
    <div className="ck-step" ref={box}>
      <h2>{c.teaching && wrote ? "Was this in what you said?" : "Did you remember this?"}</h2>
      <div className="ck-point" data-ask tabIndex={-1} lang={c.lang} dir="auto">{q.lead && <span>{q.lead} </span>}{q.point}</div>
      {q.by !== undefined && <AiBy by={q.by} />}
      {hit && <p className="tb-hit"><Icon name="check" />You mentioned this</p>}
      <See onClick={() => onLook(q)} />
      {wrote && <p className="ck-wrote"><b>You {c.teaching ? "said" : "wrote"}</b> <span lang={c.lang} dir="auto">{wrote}</span></p>}
      {c.mayAsk && q.by === undefined && !round.answers.length && <button type="button" className="ck-link" onClick={() => void c.sumUp()}><Icon name="sparkles" />Let AI sum it up instead</button>}
      <Foot both>
        <button type="button" className="rx-btn" aria-keyshortcuts="1" onClick={say(false)}>Missed it<Key>1</Key></button>
        <button type="button" className={`rx-btn${hit ? " is-main" : ""}`} data-main={hit || undefined} aria-keyshortcuts="2" onClick={say(true)}>Had it<Key>2</Key></button>
      </Foot>
    </div>
  );
}

/** A question, or one of this item's flashcards. */
export function Question({ c, onLook }: TurnProps) {
  const { settings } = useReader(), round = c.round!, q = askNow(round)!, { card } = q, due = round.kind === "due", open = !due && card.kind === "basic";
  const { box, tooSoon } = useTurn(`${card.id}:${round.answers.length}`, round.shown), wrote = open ? round.tried[0] ?? "" : "";
  const verdict = round.shown ? verdictOf(card, round.tried) : null, tried = card.kind === "cloze" && round.tried.some((t) => t.trim());
  const then = (fn: () => unknown) => () => { if (!tooSoon()) void fn(); };
  const next = (right: boolean) => <button type="button" className="rx-btn is-main" data-main onClick={then(() => c.answer(right))}>Next</button>;
  return (
    <div className="ck-step" ref={box}>
      {card.kind === "cloze" && !round.shown && <p className="ck-lead">{missing(card.front)}</p>}
      {q.lead && <p className="ck-before" lang={c.lang} dir="auto">{q.lead}</p>}
      <CardFace card={card} shown={round.shown} tried={round.tried} lang={c.lang} onTry={c.setTried} onShow={c.show} onAnswer={due ? (text) => void c.keepAnswer(text) : undefined} />
      {open && (round.shown ? wrote.trim() && <p className="ck-wrote"><b>You wrote</b> <span lang={c.lang} dir="auto">{wrote.trim()}</span></p>
        : <textarea className="rx-field ck-own" data-write rows={3} aria-label="Your answer, if you want to write it down" placeholder="A few words, if you like" value={wrote} lang={c.lang} dir="auto" onChange={(e) => c.setTried([e.target.value])} onKeyDown={onDone(() => c.show())} />)}
      {round.shown && (q.at || card.highlightId || sentenceOf(card)) && <See onClick={() => onLook(q)} />}
      <p className="sr" role="status">{card.kind === "cloze" && !round.shown ? hideGap(card.front).replace(/_____/g, "(missing words)") : ""}</p>
      {due && round.shown ? (
        <Foot><GradeButtons one={oneWayOn(card, settings.recall.plan, !!round.onceMore)} main={suggested(verdict)} when={(g) => nextLabel(card, g, Date.now(), settings.recall.plan)} onGrade={(g) => { if (!tooSoon()) void c.grade(g); }} /></Foot>
      ) : !round.shown ? (
        // Trying comes first: for a gap, and for a choice, the way to the answer is the quiet one until something was typed.
        <Foot><button type="button" className={`rx-btn${(card.kind === "cloze" ? tried : card.kind !== "quiz") ? " is-main" : ""}`} data-main onClick={then(() => c.show())}>{tried ? "Check it" : due || open ? "Show the answer" : "Show me"}{!open && <Key>{card.kind === "cloze" ? "Enter" : "Space"}</Key>}</button></Foot>
      ) : verdict ? (
        <Foot>
          {next(verdict === "right" || verdict === "typo")}
          {card.kind === "cloze" && (verdict === "wrong" || verdict === "nearly") && <button type="button" className="rx-btn is-quiet" onClick={then(() => c.answer(true))}>I had it</button>}
        </Foot>
      ) : (
        <Foot both>
          <button type="button" className="rx-btn" aria-keyshortcuts="1" onClick={then(() => c.answer(false))}>Missed it<Key>1</Key></button>
          <button type="button" className="rx-btn" aria-keyshortcuts="2" onClick={then(() => c.answer(true))}>Had it<Key>2</Key></button>
        </Foot>
      )}
    </div>
  );
}

/** How it went. The words are a fact, not a mark. */
export function Done({ c, onRead, onLook }: { c: Check; onRead(): void; onLook(list: Ask[]): void }) {
  const round = c.round!, due = round.kind === "due", missed = missedIn(round), back = whatComesBack(round), { box } = useTurn("done", false);
  const wrote = c.mine.trim(), teaching = c.teaching && round.kind === "points";
  const ask = useMemo(() => (round.kind !== "questions" ? "Ask me questions" : c.mayAsk ? "New questions" : c.others() ? "More questions" : "Ask me again"), [round.kind, c.mayAsk]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ck-step" ref={box}>
      <h2 data-ask tabIndex={-1}>{howItWent(round)}</h2>
      <p className="ck-lead" role="status">{back.says}{back.undo && <> <button type="button" className="ck-undo" aria-label={back.undo} onClick={() => void c.dontBring()}>Undo</button></>}</p>
      {teaching && <Progress c={c} had={round.asks.length - missed.length} of={round.asks.length} />}
      {!due && wrote && teaching && <KeepMine c={c} />}
      {!due && !teaching && <button type="button" className="ck-link" onClick={c.teach}><Icon name="person" />Explain it back in your own words</button>}
      <Foot>
        <button type="button" className="rx-btn is-main" data-main onClick={onRead}>Go on reading</button>
        {!!missed.length && <button type="button" className="rx-btn" onClick={() => (due ? c.askMissed() : onLook(missed))}>{due ? `Ask me the missed one${missed.length > 1 ? "s" : ""} again` : `Look at ${missed.length > 1 ? "them" : "it"} again`}</button>}
        {teaching ? <button type="button" className="rx-btn" onClick={c.again}>Try again</button>
          : due ? c.more > 0 && <button type="button" className="rx-btn" onClick={() => void c.askCards()}>{c.more === 1 ? "One more is waiting" : `${c.more} more are waiting`}</button>
          : <button type="button" className="rx-btn" onClick={() => void c.questions(round.kind === "questions")}>{c.mayAsk && <Icon name="sparkles" />}{ask}</button>}
        {!due && wrote && !teaching && <button type="button" className="rx-btn is-quiet" aria-disabled={c.noted} onClick={c.keepInNotepad}>{c.noted ? "It’s in your notepad" : "Add what you wrote to your notepad"}</button>}
        {!teaching && <span className="sr" role="status">{c.noted && "It’s in your notepad"}</span>}
        {!due && !teaching && c.part && c.part.kind !== "marks" && <ActionsHint start={c.part.start} end={c.part.end} />}
      </Foot>
    </div>
  );
}
