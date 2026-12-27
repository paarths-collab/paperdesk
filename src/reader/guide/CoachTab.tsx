import { hermesContext, hermesPreference } from "../../lib/hermesMemory";
import { hrefFor } from "../../ui/router";
import { sourceRange } from "../hermes/save";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Source } from "./Focus";
import { MAX_REQUESTS, type Coaching } from "./useCoach";

export type Pick = "card" | "action";
export function CoachTab({ coach, edit }: { coach: Coaching; edit(kind: Pick): void }) {
  const r = useReader(), { active, used, busy, lessons, index, select, memory, message } = coach;
  if (!coach.allowed) return (
    <div className="lg-box">
      <h3>Read with Hermes</h3>
      {coach.hold ? <p>This item is kept away from AI or is waiting for its privacy check. The local guide still works.</p>
        : !r.settings.ai.enabled || !memory.enabled ? <p>Turn on AI and set up your private Hermes server in <a href={hrefFor.settings("learning")}>Learning settings</a>. Automatic coaching needs separate permission each visit.</p>
        : <p>With <a href={hrefFor.settings("privacy")}>My selection</a>, Hermes only reads words you select. Select a passage, then choose Hermes from the ⋯ menu.</p>}
    </div>
  );
  const lesson = lessons[index], brief = lesson?.brief;
  const [start, end] = brief ? sourceRange(lesson.passage, brief.quote) : [0, 0];
  const order: Pick[] = hermesPreference(memory) === "action" ? ["action", "card"] : ["card", "action"];
  const notice = <p>After a longer section, Hermes and its model provider receive up to the last 4,000 characters you read, your goal, profile, preferred format and a summary of your ratings. They may retain this information.</p>;
  return (
    <>
      <section className={active || brief ? "lg-session" : "lg-box lg-consent"}>
        <div className="lg-row">
          <h3>{active ? "Hermes is on for this visit" : used >= MAX_REQUESTS ? "Visit limit reached" : "Coach me as I read"}</h3>
          <span className="lg-usage" title="Quick requests used this visit">{used} / {MAX_REQUESTS} Quick</span>
        </div>
        {used < MAX_REQUESTS && <>
          {!active && <><p>Get an insight, a question and an exercise. Review any flashcards or actions before saving them.</p>
            {notice}
            <p className="rx-note">Up to three requests this visit. Each uses one Quick request. Stop at any time.</p></>}
          <details>
            <summary>What’s shared with the text</summary>
            {active && notice}
            <p className="lg-text">{[(r.doc.goal || "").slice(0, 300), hermesContext(memory)].filter(Boolean).join("\n") || "No goal, profile or ratings yet."}</p>
            <p className="rx-note">Your format preference can adapt as you rate suggestions. Permission ends when you leave the reader.</p>
          </details>
        </>}
        {active ? <div className="lg-row">
          <button type="button" className="rx-btn" onClick={coach.stop}>Stop coaching</button>
          <button type="button" className="rx-btn is-main" onClick={coach.here} disabled={busy}>Coach this paragraph</button>
        </div> : used < MAX_REQUESTS &&
          <button type="button" className="rx-btn is-main lg-wide" onClick={coach.start}>Allow automatic coaching this visit</button>}
        {(busy || message) && <p className="rx-note" role="status">{busy ? "Reviewing the passage…" : message}</p>}
      </section>
      {brief && <>
        {lessons.length > 1 && <div className="lg-row">
          <button className="rx-btn" type="button" disabled={index === lessons.length - 1} onClick={() => select(index + 1)}>Earlier</button>
          <small>{lessons.length - index} / {lessons.length}</small>
          <button className="rx-btn" type="button" disabled={!index} onClick={() => select(index - 1)}>Later</button>
        </div>}
        <section key={lesson.passage.at} className="lg-lesson">
          <span className="lg-kicker"><Icon name="sparkles" />Hermes{lesson.title && " · " + lesson.title}</span>
          <h3>Why it matters</h3><p>{brief.insight}</p>
          <Source source={{ start, end, text: brief.quote, matches: [] }} />
          <h3>Question the argument</h3><p>{brief.challenge}</p>
          <h3>Try it yourself</h3><p>{brief.exercise}</p>
          {order.map((kind) => {
            const result = brief[kind];
            return result && <div className="lg-box lg-draft" key={kind}>
              <span className="lg-kicker"><Icon name={kind === "card" ? "cards" : "task"} />{kind === "card" ? "Flashcard" : "Action"}</span>
              <p><b>{result.title}</b></p>
              {kind === "card" && <details><summary>Reveal answer</summary><p>{result.answer}</p></details>}
              <button type="button" className="rx-btn" onClick={() => edit(kind)}>{lesson[kind] ?
                `Review ${lesson[kind]} ${kind}` : kind === "card" ? "Review flashcard" : "Review action"}</button>
            </div>;
          })}
          <p className="rx-note">Check the AI suggestions against the quote. Unsaved suggestions go away when you leave.</p>
        </section>
      </>}
      {!brief && <p className="rx-note">{active ? "Read on for a suggestion after a longer section, or coach the current paragraph now." :
        <>Prefer to choose the text yourself? <button type="button" className="lg-link" onClick={() => r.run("hermes")}>Preview a single request</button>.</>}</p>}
    </>
  );
}
