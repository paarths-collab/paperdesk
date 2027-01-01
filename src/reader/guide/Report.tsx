import { useEffect, useRef, useState } from "react";
import { recordResult, removeExperiment, setExperimentDay, startExperiment, type Experiment } from "../../lib/experiments";
import { learningEvidence, learningReport } from "../../lib/learningReport";
import { dayKey, dayStart, daysLater, hideGap } from "../../lib/recall";
import type { Task } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { messageFor } from "../../ui/errors";
import { useNow } from "../../ui/home/useToday";
import { hrefFor } from "../../ui/router";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Seg } from "../sheet";
import { ReportRoi } from "./ReportRoi";
import "./report.css";

const date = (at: number) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const duration = (ms: number) => ms === 0 ? "No time saved" : ms < 60_000 ? "<1 min" : Math.round(ms / 60_000) + " min";
const valid = (s: string) => !!s.trim() && Number.isFinite(Number(s));
const choices = [["keep", "Keep"], ["adjust", "Adjust"], ["stop", "Stop"]] as const;

function useSave() {
  const [busy, setBusy] = useState(false), [error, fail] = useState("");
  async function save(work: () => Promise<unknown>) {
    if (busy) return;
    fail(""); setBusy(true);
    try { await work(); }
    catch (e) { fail(messageFor(e)); }
    finally { setBusy(false); }
  }
  return { busy, error, save };
}

function NewExperiment({ tasks, onStart }: { tasks: Task[]; onStart(id: string): void }) {
  const { doc, toast } = useReader();
  const [open, toggle] = useState(false), form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (open) {
      form.current?.focus({ preventScroll: true });
      form.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [open]);
  const [selected, pick] = useState(tasks[0].id), [measure, name] = useState(""), [before, baseline] = useState("");
  const [days, length] = useState<7 | 30>(7), [direction, prefer] = useState<Experiment["direction"]>("higher");
  const { busy, error, save } = useSave();
  const taskId = tasks.some((t) => t.id === selected) ? selected : "";
  const start = () => save(async () => {
    const made = await startExperiment({ docId: doc.id, taskId, measure, before: Number(before), days, direction });
    onStart(made.id);
    toast("Experiment started. Measure again on " + date(made.due) + ".");
    name(""); baseline(""); pick(""); toggle(false);
  });
  if (!open) return <button type="button" className="rx-btn lr-add" onClick={() => toggle(true)}><Icon name="plus" />New experiment</button>;
  return (
    <form className="lr-form" tabIndex={-1} aria-label="New experiment" ref={form} onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <fieldset disabled={busy}>
        <label>Action to try
          <select className="rx-field" value={taskId} required onChange={(e) => pick(e.target.value)}>
            {!taskId && <option value="">Choose an action</option>}
            {tasks.map((t) => <option key={t.id} value={t.id}>{t.text}</option>)}
          </select>
        </label>
        <div className="lr-period">
          <span>Try it for</span>
          <Seg name="Experiment length" value={days} options={[[7, "7 days"], [30, "30 days"]]} onPick={length} />
        </div>
        <label>What will you measure?
          <input className="rx-field" placeholder="Minutes of focus per day" maxLength={100} required value={measure} onChange={(e) => name(e.target.value)} />
        </label>
        <label>Starting value
          <input className="rx-field" type="number" step="any" required value={before} onChange={(e) => baseline(e.target.value)} />
        </label>
        <Seg name="Better result" value={direction} options={[["higher", "Higher is better"], ["lower", "Lower is better"]]} onPick={prefer} />
        <p className="lr-muted">Measure again on {date(daysLater(Date.now(), days))}. Your action’s schedule stays the same.</p>
        {error && <p role="alert" className="rx-error">{error}</p>}
        <div className="lr-row">
          <button type="button" className="rx-btn is-quiet" onClick={() => toggle(false)}>Cancel</button>
          <button type="submit" className="rx-btn is-main" disabled={!taskId || !measure.trim() || !valid(before)}>Start experiment</button>
        </div>
      </fieldset>
    </form>
  );
}

function Result({ e }: { e: Experiment }) {
  const after = e.after!, diff = after - e.before;
  const goal = diff === 0 ? "No change" : (diff > 0) === (e.direction === "higher") ? "Moved toward your goal" : "Moved away from your goal";
  const decision = choices.find(([key]) => key === e.decision)?.[1];
  return (
    <div className="lr-result">
      <b>{e.measure}</b>
      <div>{e.before} → {after}{diff !== 0 && Number.isFinite(diff) && <span> ({diff > 0 ? "+" : ""}{Number(diff.toPrecision(10))})</span>}</div>
      <p>{goal}{decision && " · " + decision}</p>
      <p className="rx-note">{e.log.length ? "You logged " + e.log.length + " of " + e.days + " days. Other factors can also affect the result."
        : "No days were logged. This result is excluded from the improvement count."}</p>
    </div>
  );
}

function Trial({ e, task, now, fresh }: { e: Experiment; task?: Task; now: number; fresh: boolean }) {
  const trial = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (fresh) {
      trial.current?.focus({ preventScroll: true });
      trial.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [fresh]);
  const [after, outcome] = useState(""), [decision, choose] = useState<NonNullable<Experiment["decision"]> | "">("");
  const [confirm, ask] = useState(false);
  const { busy, error, save } = useSave();
  const due = e.due <= now, done = e.after !== undefined, today = dayStart(now);
  const days = Array.from({ length: e.days }, (_, i) => daysLater(e.start, i));
  const earlier = days.filter((at) => at < today && at < e.due);
  const toggle = (at: number) => {
    const on = e.log.includes(dayKey(at));
    return <button type="button" key={at} aria-pressed={on} className="rx-btn" onClick={() => save(() => setExperimentDay(e, at, !on))}>
      {on && <Icon name="check" />}{today === at ? "Tried today" : date(at)}
    </button>;
  };
  return (
    <fieldset className="lr-trial" disabled={busy} ref={trial} tabIndex={-1} aria-label={task?.text || "Action unavailable"}>
      <div className="lr-row">
        <span className="lr-muted">{date(e.start)} – {date(e.due)} · {e.days} days</span>
        <button type="button" className="rx-btn is-quiet lr-remove" aria-label="Remove experiment" title="Remove experiment" aria-expanded={confirm} onClick={() => ask(!confirm)}>
          <Icon name="trash" />
        </button>
      </div>
      <h4>{task?.text || "Action unavailable"}</h4>
      {confirm && <div className="lr-confirm">
        <p>Erase this experiment and its log from this device? Your action will stay.</p>
        <div className="lr-row">
          <button type="button" className="rx-btn" onClick={() => ask(false)}>Cancel</button>
          <button type="button" className="rx-btn" onClick={() => save(() => removeExperiment(e))}>Erase experiment</button>
        </div>
      </div>}
      {done ? <Result e={e} /> : <>
        <p className="lr-muted">{e.measure} · Started at <b>{e.before}</b> · {e.direction === "higher" ? "Higher" : "Lower"} is better</p>
        {!task ? <p>Restore the original action to continue.</p> : <>
          <div className="lr-track" aria-hidden="true">
            {days.map((at) => <span key={at} className={e.log.includes(dayKey(at)) ? "is-tried" : at === today ? "is-today" : ""} />)}
          </div>
          <div className="lr-row lr-log">
            <span aria-live="polite"><b>{e.log.length} of {e.days}</b> days logged</span>
            {!due && toggle(today)}
          </div>
          {earlier.length > 0 && <details>
            <summary>Edit earlier days</summary>
            <div className="lr-days">{earlier.map(toggle)}</div>
          </details>}
          {due ? <form className="lr-form" onSubmit={(ev) => { ev.preventDefault(); if (decision && valid(after)) void save(() => recordResult(e, Number(after), decision)); }}>
            <label><b>Time to measure again</b>{e.measure}
              <input className="rx-field" required type="number" step="any" value={after} onChange={(ev) => outcome(ev.target.value)} />
            </label>
            <span>What will you do next?</span>
            <Seg name="Next step" value={decision} options={choices} onPick={choose} />
            <button type="submit" className="rx-btn is-main" disabled={!valid(after) || !decision}>Save result</button>
          </form> : <p className="lr-muted">Measure again on {date(e.due)}.</p>}
        </>}
      </>}
      {error && <p role="alert" className="rx-error">{error}</p>}
    </fieldset>
  );
}

export function Report() {
  const r = useReader(), { doc } = r, now = useNow();
  const [startedId, setStartedId] = useState("");
  const data = useLive(() => learningEvidence(doc.id).catch((e) => ({ error: messageFor(e) })), [doc.id], null);
  if (!data) return <p role="status">Loading your report…</p>;
  if ("error" in data) return <p role="alert" className="rx-error">{data.error}</p>;
  const { ms, listen, asked, right, latest, explanations, reviews, remembered, missed, due, cards, saved, tasks, applied, available, open, results, next, lastVisit } = learningReport(data, now);
  const empty = !ms && !asked && !reviews && !saved && !tasks.length && !explanations.length && !latest;
  const started = open.length > 0 || results.length > 0;
  const reminder = open.some((e) => e.due <= now && tasks.some((t) => t.id === e.taskId));
  const practice = (
    <section className="lr-next">
      <h4><Icon name="bulb" />{reminder ? "Practise this reading" : "Try next"}</h4>
      {!reminder && <p>{next}</p>}
      {missed.length > 0 && <ul>{missed.slice(0, 3).map((c) => <li key={c.id}>{hideGap(c.front)}</li>)}</ul>}
      <div className="lr-links">
        {cards > 0 && <div>
          {missed.length > 0 && <a href={hrefFor.practice({ ids: missed.slice(0, 40).map((c) => c.id).join(",") })}>Practise missed cards</a>}
          <a href={hrefFor.practice({ doc: doc.id })}>Practise this item{due > 0 && " · " + due + " due"}</a>
        </div>}
        {r.can("check") && <button type="button" className="rx-btn" onClick={() => r.run("check")}>Quick check</button>}
        {r.can("teach") && <button type="button" className="rx-btn" onClick={() => r.run("teach")}>Explain it back</button>}
        {!tasks.length && r.can("actions") && <button type="button" className="rx-btn" onClick={() => r.run("actions")}>Find an action</button>}
      </div>
    </section>
  );
  return (
    <div className="lr-report" key={doc.id}>
      <section>
        <h3 className="lr-title">Your progress</h3>
        {doc.goal && <p className="lr-goal"><Icon name="target" /><bdi>{doc.goal}</bdi></p>}
        {empty ? <p className="lr-empty">Read a section to start tracking your time. Your checks, card reviews and actions will appear here as you try them.</p> :
          <dl className="lr-stats" aria-label="Totals for this item">
            <div>
              <dt><Icon name="clock" />Reading time</dt>
              <dd>{ms ? duration(ms) : <span>No time saved</span>}
                {listen > 0 && <small>Includes {duration(listen)} listening</small>}
              </dd>
            </div>
            <div>
              <dt><Icon name="check" />Quick checks</dt>
              <dd>{asked ? <>{right} / {asked}<small>{asked - right} missed</small></> : <span>Not checked yet</span>}</dd>
            </div>
            <div>
              <dt><Icon name="cards" />Card reviews</dt>
              <dd>{reviews ? <>{remembered} / {reviews}<small>{reviews - remembered} missed · {saved} saved</small></> : <span>{saved ? "Not reviewed yet" : "No cards yet"}</span>}
                {!reviews && saved > 0 && <small>{saved} saved {saved === 1 ? "card" : "cards"}</small>}
              </dd>
            </div>
            <div>
              <dt><Icon name="task" />Actions tried</dt>
              <dd>{tasks.length ? <>{applied.length} / {tasks.length}<small>{tasks.length - applied.length ? (tasks.length - applied.length) + " left to try" : "All tried"}</small></> : <span>No actions yet</span>}</dd>
            </div>
          </dl>}
        {latest && <p className="lr-muted">Last understanding check · {latest}/5.</p>}
        {lastVisit && <p className="lr-muted">Last session · {date(lastVisit.start)} · {duration(lastVisit.ms)}{lastVisit.asked > 0 && <> · {lastVisit.right} of {lastVisit.asked} right</>}</p>}
        {results[0] && <p className="lr-summary">Latest result · <bdi>{results[0].measure}</bdi> · <b>{results[0].before} → {results[0].after}</b> over {results[0].days} days</p>}
        {explanations.length > 0 && <details>
          <summary>Recent takeaways in your own words</summary>
          {explanations.slice(0, 3).map((note, i) => <blockquote key={i} dir="auto">{note.section && <b>{note.section} · </b>}{note.text}</blockquote>)}
        </details>}
        {applied.length > 0 && <details><summary>What you put into practice</summary><ul>{applied.map((t) => <li key={t.id}>{t.text}</li>)}</ul></details>}
        <ReportRoi data={data} now={now} />
      </section>
      {!reminder && practice}
      <section className="lr-experiments">
        <div className="lr-row">
          <h4>{started ? "Experiments & results" : "Try an experiment"}</h4>
          {tasks.length > 0 && <a href={hrefFor.actions()}>Open actions<Icon name="arrow" /></a>}
        </div>
        {!started && <p>{tasks.length ? "Track an action for 7 or 30 days and compare your results." : "Save an action from the Plan tab to test its effect over 7 or 30 days."}</p>}
        {reminder && <p>{next}</p>}
        {[...open, ...results].map((e) => <Trial key={e.id} e={e} now={now} task={tasks.find((t) => t.id === e.taskId)} fresh={e.id === startedId} />)}
        {available.length > 0 && <NewExperiment tasks={available} onStart={setStartedId} />}
        {(tasks.length > 0 || started) && <p className="lr-muted">Logs and measurements stay on this device. If you opt in to sharing study summaries, Hermes can receive counts.</p>}
      </section>
      {reminder && practice}
    </div>
  );
}
