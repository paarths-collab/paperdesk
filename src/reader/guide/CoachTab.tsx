import { longTermFormat } from "../../lib/hermesMemory";
import { limits } from "../../lib/hermesGrants";
import { Seg, Toggle } from "../sheet";
import { hrefFor } from "../../ui/router";
import { sourceRange } from "../hermes/save";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Source } from "./Focus";
import { type Coaching } from "./useCoach";

export type Pick = "card" | "action";
export function CoachTab({ coach, edit }: { coach: Coaching; edit(kind: Pick): void }) {
  const r = useReader(), { active, used, busy, lessons, index, select, memory, message } = coach;
  if (!coach.allowed) return (
    <div className="lg-box">
      <h3>Read with Hermes</h3>
      {coach.hold ? <p>This item is kept away from AI or is waiting for its privacy check. The local guide still works.</p>
        : !r.settings.ai.enabled || !memory.enabled ? <p>Turn on AI and set up your private Hermes server in <a href={hrefFor.settings("learning")}>Learning settings</a>. Choose your coaching permissions here after setup.</p>
        : <p>With <a href={hrefFor.settings("privacy")}>My selection</a>, Hermes only reads words you select. Select a passage, then choose Hermes from the ⋯ menu.</p>}
    </div>
  );
  const lesson = lessons[index], brief = lesson?.brief;
  const [start, end] = brief ? sourceRange(lesson.passage, brief.quote) : [0, 0];
  const { details, patterns, limit, grant, remember } = coach;
  const learned = longTermFormat(memory);
  const first = memory.preference === "auto" && !memory.shareLearning && learned !== "auto" ? learned : details.preferred;
  const order: Pick[] = first === "action" ? ["action", "card"] : ["card", "action"];
  const exhausted = used >= limit;
  const scope = grant || remember ? "day" : "visit";
  const notice = <p>At section breaks or after sustained reading, Hermes and its model provider get up to 4,000 characters you just read, your goal, profile, preferences and rating summary{memory.shareLearning && ", plus your study patterns"}. They may retain this data.</p>;
  return (
    <>
      <section className={active || brief ? "lg-session" : "lg-box lg-consent"}>
        <div className="lg-row">
          <h3>{active ? grant ? "Hermes is on for this item" : "Hermes is on for this visit" :
            exhausted ? grant ? "Daily limit reached" : "Visit limit reached" : grant ? "Coaching paused" : "Coach me as I read"}</h3>
          <span className="lg-usage">{used} / {limit} Quick</span>
        </div>
        {!active && !grant && !exhausted && <>
          <p>Get a question, an exercise and drafts to review. You choose what to save.</p>
          {notice}
          <div className="lg-permission">
            <Toggle name="Remember for this item" on={remember} onChange={coach.rememberChoice}
              about={remember ? "Resume on future visits in this browser until you stop coaching." : "Off by default. Permission ends when you leave."} />
            <b>Request limit per {scope}</b>
            <Seg name="Request limit" value={limit} options={limits.map(n => [n, String(n)] as const)} onPick={coach.setLimit} />
            <p className="rx-note">Each attempt can use one Quick request. Your server’s daily limit still applies.</p>
          </div>
        </>}
        {grant && <p className="rx-note">Resumes on future visits to this item. The daily allowance resets at 4 am. Stop coaching to revoke permission.</p>}
        {!exhausted && <details>
          <summary>What’s shared with the text</summary>
          {(active || grant) && notice}
          <p className="lg-text">{[(r.doc.goal || "").slice(0, 300), details.memory].filter(Boolean).join("\n") || "No goal, profile or ratings yet."}</p>
          <p className="rx-note">Preferred format · {details.preferred === "auto" ? "Automatic" : details.preferred === "card" ? "Flashcard" : "Action"}. The summary changes as you learn.</p>
        </details>}
        {active || grant ? <div className="lg-row">
          <button type="button" className="rx-btn" onClick={coach.stop}>Stop coaching</button>
          {active ? <button type="button" className="rx-btn is-main" onClick={coach.here} disabled={busy}>Coach this paragraph</button>
            : !exhausted && <button type="button" className="rx-btn is-main" onClick={coach.start}>Resume coaching</button>}
        </div> : !exhausted &&
          <button type="button" disabled={busy} className="rx-btn is-main lg-wide" onClick={coach.start}>
            {remember ? "Allow automatic coaching for this item" : "Allow automatic coaching this visit"}
          </button>}
        {(busy || message) && <p className="rx-note" role="status">{busy ? "Working…" : message}</p>}
      </section>
      <details className="lg-adapt">
        <summary><Icon name="sparkles" />{memory.learn ? "How Hermes adapts to you" : "Personalize Hermes"}</summary>
        {learned !== "auto" && <p>You’ve rated {learned === "card" ? "flashcards" : "actions"} helpful more often over time.</p>}
        {patterns && <><p>{patterns.reason} {patterns.guidance}</p>
          <ul>{patterns.evidence.map(line => <li key={line}>{line}</li>)}</ul></>}
        <Toggle name="Learn from study history" on={memory.learn} onChange={learn => coach.adjust({ learn })}
          about="Use 90 days of study activity and keep helpfulness totals on this device. Turning this off clears those totals." />
        {memory.learn && <>
          <p className="rx-note">{patterns?.summary || "Study patterns will appear here as you practise."}</p>
          <Toggle name="Share study patterns" on={memory.shareLearning} onChange={shareLearning => coach.adjust({ shareLearning })}
            about="Include the changing summary and learned format preference on personal requests. Changing this ends automatic permissions for all items." />
        </>}
        <a href={hrefFor.settings("learning")}>Manage memory and permissions</a>
      </details>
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
          <div className="lg-level">
            <h3>For next time</h3>
            <Seg name="Coaching difficulty" value={memory.difficulty} options={[["simpler","Simpler"],["auto","Adapt"],["deeper","Go deeper"]]} onPick={difficulty => coach.adjust({ difficulty })} />
            <p className="rx-note">Saved on this device for future personal requests.</p>
          </div>
          <p className="rx-note">Check the AI suggestions against the quote. Unsaved suggestions go away when you leave.</p>
        </section>
      </>}
      {!brief && <p className="rx-note">{active ? "Read on for a suggestion after a longer section, or coach the current paragraph now." :
        <>Prefer to choose the text yourself? <button type="button" className="lg-link" onClick={() => r.run("hermes")}>Preview a single request</button>.</>}</p>}
    </>
  );
}
