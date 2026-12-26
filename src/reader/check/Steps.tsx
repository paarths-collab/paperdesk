// What the window of a check shows, one thing at a time: a place for one's own words, a main point, a question, a
// flashcard, and how it went. They only show and report; what happens is in useCheck.ts.
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { hideGap, nextLabel } from "../../lib/recall";
import { AiBy, AiProblem, AiWait } from "../../ui/AiTask";
import { CardFace, GradeButtons } from "../../ui/practice/CardFace";
import { gapsOf, sentenceOf, suggested, verdictOf } from "../../ui/practice/grade";
import { ActionsHint } from "../actions/ActionsHint";
import { useReader } from "../reader";
import { Icon } from "../shared";
import type { Ask } from "./asks";
import { askNow, howItWent, missedIn, whatComesBack } from "./round";
import type { Check } from "./useCheck";

/** With a mouse and a keyboard the cursor can be put in the field; on a phone the keyboard would jump up and cover half the screen. */
export const hasKeyboard = () => !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
/** Where the last button was, another one may stand now: the second tap of a double tap is not meant for it. */
const DOUBLE_TAP_MS = 300;

/** The buttons of a step. The main one (Space) says data-main; others name their key in aria-keyshortcuts. */
const Foot = ({ children, both }: { children: ReactNode; both?: boolean }) => <div className={`ck-foot${both ? " is-both" : ""}`}>{children}</div>;
const Key = ({ children }: { children: ReactNode }) => <kbd aria-hidden="true">{children}</kbd>;

/** A new turn begins with its words: a screen reader reads them out, and the keys work without a click first. */
function useTurn(turn: string, shown: boolean) {
  const box = useRef<HTMLDivElement>(null), first = useRef(true), since = useRef(0);
  useLayoutEffect(() => {
    since.current = Date.now();
    const go = () => {
      // Choosing what it is about with the arrow keys goes on, one after the other.
      if (document.activeElement instanceof HTMLSelectElement) return;
      const find = (q: string) => box.current?.querySelector<HTMLElement>(q), to = shown ? find("[data-answer]") : (hasKeyboard() && find(".pc-gap, [data-write]")) || find("[data-ask]");
      to?.focus({ preventScroll: true });
      if (shown) to?.scrollIntoView?.({ block: "nearest" });
    };
    if (!shown) box.current?.closest(".ck-page")?.scrollTo?.(0, 0);
    // The window itself has to see first where the focus was, so that it can bring it back there.
    if (!first.current) return go();
    first.current = false;
    const t = setTimeout(go, 40);
    return () => clearTimeout(t);
  }, [turn, shown]);
  return { box, tooSoon: () => Date.now() - since.current < DOUBLE_TAP_MS };
}

/** How many words are missing: one, or more than one. Nobody should look for a second word that isn't there. */
export const missing = (front: string) => { const gaps = gapsOf(front); return gaps.length === 1 && !/\s/.test(gaps[0].trim()) ? "Which word is missing?" : "Which words are missing?"; };
/** Ctrl or ⌘ with Enter leaves a field for longer words; Enter alone begins a new line there. */
const onDone = (fn: () => unknown) => (e: KeyboardEvent) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void fn(); } };

/** What a check is about, and a way to change it. */
export function About({ c }: { c: Check }) {
  const { choices, part, round, step } = c, cards = round?.kind === "due" || step === "none-due";
  if (cards) return <p className="ck-about">Flashcards from this item</p>;
  if (!part || (step === "fresh" && choices.length < 2)) return null;
  if (choices.length < 2 || step === "writing" || (step === "round" && !c.over)) return <p className="ck-about">About <b>{part.name}</b></p>;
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
  const id = useId(), { box } = useTurn(c.part?.kind ?? "", false);
  return (
    <div className="ck-step" ref={box}>
      <h2 id={id} data-ask tabIndex={-1}>What do you remember?</h2>
      <p className="ck-lead" id={`${id}-more`}>A few words are enough. Try first, then look.</p>
      <textarea className="rx-field ck-own" data-write rows={5} aria-labelledby={id} aria-describedby={`${id}-more`} value={c.mine} lang={c.lang} dir="auto"
        onChange={(e) => c.write(e.target.value)} onKeyDown={onDone(c.points)} />
      <Foot>
        <button type="button" className="rx-btn is-main" data-main onClick={() => void c.points()}>Show me the main points</button>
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
          : <AiWait onStop={c.goOn}>{wanted === "quiz" ? "Writing questions about" : "Summing up"} {named(part?.name)}…</AiWait>}
      </div>
      {task.state === "failed" && <Foot><button type="button" className="rx-btn is-main" data-main onClick={wanted === "quiz" ? c.gaps : c.goOn}>Go on without AI</button></Foot>}
    </div>
  );
}

interface TurnProps { c: Check; onLook(q: Ask): void }
const See = ({ onClick }: { onClick(): void }) => <button type="button" className="ck-link" onClick={onClick}><Icon name="book" />See it in the text</button>;

/** A main point: did you remember it? */
export function Point({ c, onLook }: TurnProps) {
  const round = c.round!, q = askNow(round)!, { box, tooSoon } = useTurn(String(round.answers.length), false);
  const say = (right: boolean) => () => { if (!tooSoon()) void c.answer(right); };
  return (
    <div className="ck-step" ref={box}>
      <h2>Did you remember this?</h2>
      <div className="ck-point" data-ask tabIndex={-1} lang={c.lang} dir="auto">{q.lead && <span>{q.lead} </span>}{q.point}</div>
      {q.by !== undefined && <AiBy by={q.by} />}
      <See onClick={() => onLook(q)} />
      {c.mine.trim() && <p className="ck-wrote"><b>You wrote</b> <span lang={c.lang} dir="auto">{c.mine.trim()}</span></p>}
      {c.mayAsk && q.by === undefined && !round.answers.length && <button type="button" className="ck-link" onClick={() => void c.sumUp()}><Icon name="sparkles" />Let AI sum it up instead</button>}
      <Foot both>
        <button type="button" className="rx-btn" aria-keyshortcuts="1" onClick={say(false)}>Missed it<Key>1</Key></button>
        <button type="button" className="rx-btn" aria-keyshortcuts="2" onClick={say(true)}>Had it<Key>2</Key></button>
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
        <Foot><GradeButtons main={suggested(verdict)} when={(g) => nextLabel(card, g, Date.now(), settings.recall.plan)} onGrade={(g) => { if (!tooSoon()) void c.grade(g); }} /></Foot>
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
  const { panel, toast } = useReader(), round = c.round!, due = round.kind === "due", missed = missedIn(round), back = whatComesBack(round), { box } = useTurn("done", false);
  const [added, setAdded] = useState(false), wrote = c.mine.trim();
  const ask = useMemo(() => (round.kind !== "questions" ? "Ask me questions" : c.mayAsk ? "New questions" : c.others() ? "More questions" : "Ask me again"), [round.kind, c.mayAsk]); // eslint-disable-line react-hooks/exhaustive-deps
  // (In Markdown a single line break would only be a space.)
  const add = () => { if (!added) void panel.clip(`**What I remember of ${named(c.part?.name)}**\n\n${wrote.replace(/\n+/g, "\n\n")}`).then(() => setAdded(true), () => toast("Couldn’t add it to the notepad", true)); };
  return (
    <div className="ck-step" ref={box}>
      <h2 data-ask tabIndex={-1}>{howItWent(round)}</h2>
      <p className="ck-lead" role="status">{back.says}{back.undo && <> <button type="button" className="ck-undo" aria-label={back.undo} onClick={() => void c.dontBring()}>Undo</button></>}</p>
      <Foot>
        <button type="button" className="rx-btn is-main" data-main onClick={onRead}>Go on reading</button>
        {!!missed.length && <button type="button" className="rx-btn" onClick={() => (due ? c.askMissed() : onLook(missed))}>{due ? `Ask me the missed one${missed.length > 1 ? "s" : ""} again` : `Look at ${missed.length > 1 ? "them" : "it"} again`}</button>}
        {due ? c.more > 0 && <button type="button" className="rx-btn" onClick={() => void c.askCards()}>{c.more === 1 ? "One more is waiting" : `${c.more} more are waiting`}</button>
          : <button type="button" className="rx-btn" onClick={() => void c.questions(round.kind === "questions")}>{c.mayAsk && <Icon name="sparkles" />}{ask}</button>}
        {!due && wrote && <button type="button" className="rx-btn is-quiet" aria-disabled={added} onClick={add}>{added ? "It’s in your notepad" : "Add what you wrote to your notepad"}</button>}
        <span className="sr" role="status">{added && "It’s in your notepad"}</span>
        {!due && c.part && c.part.kind !== "marks" && <ActionsHint start={c.part.start} end={c.part.end} />}
      </Foot>
    </div>
  );
}
