// One flashcard: what it asks, the place to try, and the answer; and the four buttons to say how it went. They know
// nothing about the screen around them (no saving, no row of cards, no keys), because cards are asked on the Practice
// screen and in the reader. Everything they look like is in card.css.
import { useId, useMemo, useState, type ReactNode } from "react";
import { hasGap } from "../../lib/recall";
import { fold } from "../../lib/search";
import type { Card, Grade } from "../../lib/types";
import { AiBy } from "../AiTask";
import { Icon } from "../icons";
import { ANSWERS, gapPieces, gapsOf, optionsOf, quizOf, same, SAYS, verdictOf, wordIn, type Quiz } from "./grade";
import "./card.css";

export interface FaceProps {
  card: Card;
  /** The answer is showing. */
  shown: boolean;
  /** What was typed into the gaps, or the option that was picked. */
  tried: readonly string[];
  onTry(tried: string[]): void;
  /** Show the answer: Enter in a gap, or an option was picked (which comes along). */
  onShow(tried?: string[]): void;
  /** Says a looked-up word aloud. Left out when the device has no voice. */
  onHear?(): void;
  /** Keeps the answer the person writes on a card that has none (a word looked up without its meaning). */
  onAnswer?(text: string): void;
  /** The language of the card's own words, when it is known. */
  lang?: string;
}

/** Few words are set large, many smaller. */
const size = (s: string) => (s.length <= 42 ? "short" : s.length <= 170 ? "mid" : "long");

/** The screen can move the focus to [data-ask] for a new card and to [data-answer] once the answer shows. */
export function CardFace(props: FaceProps) {
  const { card: c, shown, tried, lang } = props;
  const quiz = useMemo(() => (c.kind === "quiz" ? quizOf(c) : null), [c]);
  const gap = c.kind === "cloze" && hasGap(c.front), word = c.kind === "word";
  const own = { lang, dir: "auto" as const }; // the card's own words, in their own language
  const verdict = shown ? verdictOf(c, tried) : null;
  const wrote = tried.map((t) => t.trim()).filter(Boolean).join(", ");
  // The words of a gap card stand in their sentence again; its back only says more when someone wrote more.
  const answer = quiz ? quiz.why : gap && same(c.back, gapsOf(c.front).join(" ")) ? "" : c.back;
  const source = !word && !gap && c.context && !fold(`${c.front}\n${c.back}`).includes(fold(c.context)) ? c.context : "";
  return (
    <div className="pc" data-kind={quiz ? "quiz" : gap ? "gap" : word ? "word" : "plain"}>
      {word && <p className="pc-hint">{c.context ? "What does it mean here?" : "What does it mean?"}</p>}
      <div className="pc-ask" data-size={size(quiz ? quiz.question : c.front)} data-ask tabIndex={-1} {...own}>
        {gap ? <Gaps {...props} /> : quiz ? quiz.question : c.front}
        {word && props.onHear && <button type="button" className="pc-hear" lang="en" aria-label={`Hear “${c.front}”`} title="Hear it" onClick={props.onHear}><Icon name="headphones" /></button>}
      </div>
      {word && c.context && <p className="pc-context" {...own}><Marked text={c.context} at={wordIn(c.context, c.front)} /></p>}
      {quiz && <Options {...props} quiz={quiz} />}
      {shown && (
        <div className="pc-answer" data-answer tabIndex={-1}>
          {verdict && (
            <p className="pc-said" data-verdict={verdict}>
              <Icon name={verdict === "right" || verdict === "typo" ? "check" : "bulb"} />
              <span>{SAYS[verdict]}{gap && verdict !== "right" && <> You wrote “<span {...own}>{wrote}</span>”.</>}</span>
            </p>
          )}
          {gap && <p className="sr">The missing words: <span {...own}>{gapsOf(c.front).join(", ")}</span></p>}
          {quiz && verdict !== "right" && <p className="sr">The right one: <span {...own}>{quiz.right}</span></p>}
          {answer && <p className="pc-back" data-size={size(answer)} {...own}>{answer}</p>}
          {!answer && !gap && !quiz && (props.onAnswer ? <Missing word={word} onAnswer={props.onAnswer} /> : <p className="pc-hint">No answer is written on this flashcard yet.</p>)}
          {source && <p className="pc-context" {...own}>{source}</p>}
        </div>
      )}
      {/* A question of the AI's says so before it is answered. A word is the person's own; only its meaning isn't. */}
      {c.source === "ai" && (shown || !word) && <AiBy by="" />}
    </div>
  );
}

function Marked({ text, at }: { text: string; at: [number, number] | null }) {
  return at ? <>{text.slice(0, at[0])}<mark>{text.slice(...at)}</mark>{text.slice(at[1])}</> : <>{text}</>;
}

/** The sentence with its gaps: blanks to type in, then the words themselves. */
function Gaps({ card, shown, tried, onTry, onShow, lang }: FaceProps) {
  let n = -1;
  const pieces = gapPieces(card.front), many = pieces.filter((p) => "gap" in p).length > 1;
  return (
    <>
      {pieces.map((p, k): ReactNode => {
        if ("text" in p) return p.text;
        const i = ++n, typed = tried[i] ?? "";
        if (shown) return <mark key={k}>{p.gap}</mark>;
        return (
          <input key={k} className="pc-gap" type="text" value={typed} aria-label={many ? `Missing words ${i + 1}` : "Missing words"} style={{ width: `${Math.max(5, typed.length * 0.95 + 1)}ch` }}
            autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" lang={lang} dir="auto"
            onChange={(e) => { const next = [...tried]; for (let j = next.length; j < i; j++) next[j] = ""; next[i] = e.target.value; onTry(next); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onShow(); } }} />
        );
      })}
    </>
  );
}

function Options({ card, quiz, shown, tried, onShow, lang }: FaceProps & { quiz: Quiz }) {
  const list = optionsOf(card, quiz);
  return (
    <ul className="pc-options" aria-label="Pick one">
      {list.map((o, i) => {
        const right = shown && o === quiz.right, picked = shown && o === tried[0];
        return (
          <li key={i}>
            <button type="button" className={right ? "is-right" : picked ? "is-picked" : undefined} disabled={shown} onClick={() => onShow([o])}>
              <i aria-hidden="true">{right ? <Icon name="check" /> : picked ? <Icon name="x" /> : i + 1}</i>
              <span lang={lang} dir="auto">{o}</span>
              {(right || picked) && <small>{right ? (picked ? "Your answer, and it’s right" : "The right one") : "Your answer"}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** For a card without an answer: the person's own words are the best ones to remember. */
function Missing({ word, onAnswer }: { word: boolean; onAnswer(text: string): void }) {
  const [text, setText] = useState(""), id = useId();
  return (
    <form className="pc-missing" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAnswer(text.trim()); }}>
      <label htmlFor={id}>{word ? "No meaning is written down yet. What does it mean, in your own words?" : "No answer is written on this flashcard yet. What would you say?"}</label>
      <textarea id={id} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="submit" disabled={!text.trim()}>Keep it</button>
    </form>
  );
}

/** Again, Hard, Good, Easy, each with when it brings the card back. The one put forward is the main one. `one`: the
 *  last three would do the same (oneWayOn), so they are one button, "Got it", kept as Good. */
export function GradeButtons({ when, main = "good", one, onGrade, disabled }: { when(g: Grade): string; main?: Grade; one?: boolean; onGrade(g: Grade): void; disabled?: boolean }) {
  const answers: readonly (readonly [Grade, string])[] = one ? [ANSWERS[0], ["good", "Got it"]] : ANSWERS, put = one && main !== "again" ? "good" : main;
  return (
    <div className="pc-grades" role="group" aria-label="How well did you know it?">
      {answers.map(([g, name], i) => (
        <button key={g} type="button" className={g === put ? "is-main" : undefined} aria-keyshortcuts={one && i ? "2 3 4" : String(i + 1)} disabled={disabled} onClick={() => onGrade(g)}>
          <b>{name}</b><small>{when(g)}</small><kbd aria-hidden="true">{i + 1}</kbd>
        </button>
      ))}
    </div>
  );
}
