// The four questions. Each can be answered with one tap.
import { aidName, aidsFor, looksFor, NEED_LIST, withAnswers, type Answers, type LookId } from "../../lib/profile";
import type { ReadingNeed, Settings } from "../../lib/types";
import { Icon } from "../icons";
import { Preview } from "./Preview";
import { sampleStyle } from "./sample";

export interface StepProps {
  /** The settings when the questions began. */
  now: Settings;
  answers: Answers;
  change(answers: Partial<Answers>): void;
  next(): void;
}

const Next = ({ children = "Next", onClick }: { children?: string; onClick(): void }) => <div className="setup-foot"><button type="button" className="btn primary" onClick={onClick}>{children}</button></div>;

export function Needs({ answers: { needs }, change, next }: StepProps) {
  const toggle = (id: ReadingNeed) => change({ needs: needs.includes(id) ? needs.filter((n) => n !== id) : [...needs, id] });
  return (
    <>
      <p className="setup-lead">Pick any that fit. You can change everything later.</p>
      <div className="setup-picks">
        {NEED_LIST.map((n) => (
          <button key={n.id} type="button" className="setup-pick" aria-pressed={needs.includes(n.id)} onClick={() => toggle(n.id)}><span>{n.label}</span><Icon name="check" /></button>
        ))}
      </div>
      <Next onClick={next}>{needs.length ? "Next" : "Nothing, I just want to read"}</Next>
    </>
  );
}

export function Looks({ now, answers, change, next }: StepProps) {
  const pick = (look: LookId) => { change({ look }); next(); };
  return (
    <>
      <p className="setup-lead">Go with your first feeling.</p>
      <div className="setup-looks">
        {looksFor(now, answers.needs).map((l) => (
          <button key={l.id} type="button" className="setup-sample" aria-pressed={answers.look === l.id} onClick={() => pick(l.id)} style={sampleStyle({ ...now, ...l.change })}>
            <b>{l.name}<Icon name="check" /></b><span className="sr">: </span>
            The kettle clicked off. She poured the tea and opened her book.
          </button>
        ))}
      </div>
      {answers.look && <Next onClick={next} />}
    </>
  );
}

export function TryIt({ now, answers, change, next }: StepProps) {
  return (
    <>
      <p className="setup-lead">This is how a page will look. Switch off what you don’t like.</p>
      <div className="setup-aids">
        {aidsFor(answers.needs, now).map((a) => {
          const on = answers.aids[a.id] ?? a.on;
          return <button key={a.id} type="button" aria-pressed={on} onClick={() => change({ aids: { ...answers.aids, [a.id]: !on } })}><span>{aidName(a.id, answers.needs, now)}</span><i className="switch" /></button>;
        })}
      </div>
      {/* Under the switches: on a small phone the sample would push them behind the Next button. */}
      <Preview settings={withAnswers(now, answers)} />
      <Next onClick={next} />
    </>
  );
}

const MINUTES = [5, 10, 20];
export function Time({ now, answers, pick }: StepProps & { pick(minutes: number): void }) {
  // Someone with a goal of their own finds it among the choices.
  const own = now.setupAt > 0 || now.goal.minutes !== 15 ? now.goal.minutes : null;
  const choices = [...new Set([...MINUTES, ...(own ? [own] : [])])].sort((a, b) => a - b);
  return (
    <>
      <p className="setup-lead">For reading, on an ordinary day. A day without reading never counts against you.</p>
      <div className="setup-picks">
        {[...choices, 0].map((m) => (
          <button key={m} type="button" className="setup-pick" aria-pressed={(answers.minutes ?? own) === m} onClick={() => pick(m)}><span>{m ? `${m} minutes a day` : "No goal"}</span><Icon name="check" /></button>
        ))}
      </div>
    </>
  );
}
