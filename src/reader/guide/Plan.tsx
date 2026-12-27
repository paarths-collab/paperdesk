import { useState } from "react";
import { keepLoose } from "../../lib/feeds/loose";
import { dayStart, daysLater } from "../../lib/recall";
import { write } from "../../lib/repo";
import { addTask, listTasks } from "../../lib/study";
import { dayMark } from "../../lib/tasks";
import { keepPlace } from "../../ui/actions/places";
import { messageFor } from "../../ui/errors";
import { hrefFor } from "../../ui/router";
import { useReader } from "../reader";
import { Seg } from "../sheet";
import type { Chapter } from "./outline";
import { matches } from "./outline";

interface Step { chapter: Chapter; text: string; picked: boolean }
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const key = (text: string) => clean(text).toLowerCase();

export async function savePlan(docId: string, steps: Step[], start: number, interval: number) {
  await keepLoose(docId);
  return write((d) => d.transaction("rw", [d.tasks, d.docs, d.kept, d.outbox], async () => {
    const doc = await d.docs.get(docId);
    if (!doc || doc.deleted) throw new Error("This item is no longer in your library.");
    const existing = new Set((await listTasks(docId)).map((t) => key(t.text)));
    let saved = 0;
    for (const [i, { chapter, text }] of steps.filter((s) => s.picked).entries()) {
      if (!clean(text) || existing.has(key(text))) continue;
      const task = await addTask({ text: clean(text), docId, due: dayMark(daysLater(start, interval * i)) });
      await keepPlace(docId, task.id, { offset: chapter.source.start, snippet: chapter.source.text });
      existing.add(key(text));
      saved++;
    }
    return saved;
  }));
}

const PAGE = 6;
export function Plan({ chapters, onReport }: { chapters: Chapter[]; onReport(): void }) {
  const r = useReader();
  const [steps, setSteps] = useState(() => {
    const best = matches(chapters);
    const picks = new Set((best.length ? best : chapters).slice(0, 3));
    return chapters.map((chapter) => ({ chapter, text: chapter.step, picked: picks.has(chapter) }));
  });
  const [page, show] = useState(0), [start, begin] = useState(0), [interval, pace] = useState(1);
  const [busy, setBusy] = useState(false), [error, fail] = useState(""), [saved, finish] = useState<number | null>(null);
  const [today] = useState(() => dayStart(Date.now()));
  const selected = steps.filter((s) => s.picked);
  const change = (target: Step, patch: Partial<Step>) => setSteps((list) => list.map((s) => s === target ? { ...s, ...patch } : s));
  const date = (n: number) => new Date(daysLater(today, start + interval * n)).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const save = async () => {
    if (busy) return;
    setBusy(true); fail("");
    try { finish(await savePlan(r.doc.id, selected, daysLater(today, start), interval)); }
    catch (e) { fail(messageFor(e)); }
    finally { setBusy(false); }
  };
  if (saved !== null) return (
    <div className="lg-box">
      <h3 role="status">{saved ? `${saved} action${saved === 1 ? "" : "s"} scheduled` : "Already in your actions"}</h3>
      <p>{saved < selected.length && "Duplicates were skipped. "}Open Actions to change the timing or check off a step. In your report, you can test whether a step helped.</p>
      <div className="lg-row"><a href={hrefFor.actions()}>Open actions</a><button type="button" className="rx-btn" onClick={onReport}>Measure results</button></div>
    </div>
  );
  return (
    <>
      <h3>Put this {r.doc.kind === "book" ? "book" : "reading"} into practice</h3>
      <p className="rx-note">Choose a step for each section. Edit it before scheduling. Each action links back to the source.</p>
      <fieldset disabled={busy}>
        <div className="lg-pace"><b>Start</b><Seg name="Start" value={start} onPick={begin} options={[[0, "Today"], [1, "Tomorrow"]]} /></div>
        <div className="lg-pace"><b>Pace</b><Seg name="Pace" value={interval} onPick={pace} options={[[1, "Daily"], [3, "Every 3 days"], [7, "Weekly"]]} /></div>
        <div className="lg-row"><b>{selected.length} of {steps.length} steps</b>
          <button type="button" className="rx-btn is-quiet" onClick={() => setSteps(steps.map((s) => ({ ...s, picked: selected.length !== steps.length })))}>
            {steps.length === selected.length ? "Clear all" : "Select all"}
          </button>
        </div>
        {steps.slice(page * PAGE, (page + 1) * PAGE).map((step, i) => {
          const { chapter, text, picked } = step;
          return (
            <div key={chapter.start} className="lg-box lg-step">
              <label className="lg-choice"><input type="checkbox" checked={picked} onChange={(e) => change(step, { picked: e.target.checked })} />
                <b>{page * PAGE + i + 1}. {chapter.title}</b>
                {picked && <small>{date(selected.indexOf(step))}</small>}
              </label>
              <textarea className="rx-field" rows={2} maxLength={300} value={text} aria-label={`Action for ${chapter.title}`} onChange={(e) => change(step, { text: e.target.value, picked: true })} />
              <details><summary>{chapter.instruction ? "Advice from the text" : "Source for this exercise"}</summary>
                <blockquote dir="auto">{chapter.source.text}</blockquote>
              </details>
            </div>
          );
        })}
        {steps.length > PAGE && <div className="lg-row">
          <button type="button" className="rx-btn" disabled={!page} onClick={() => show(page - 1)}>Previous</button>
          <span>{page + 1} / {Math.ceil(steps.length / PAGE)}</span>
          <button type="button" className="rx-btn" disabled={(page + 1) * PAGE >= steps.length} onClick={() => show(page + 1)}>Next</button>
        </div>}
        {error && <p role="alert" className="rx-error">{error}</p>}
        <button type="button" className="rx-btn is-main lg-wide lg-schedule" disabled={!selected.length || selected.some((s) => !s.text.trim())} onClick={save}>
          {busy ? "Scheduling…" : `Schedule ${selected.length} action${selected.length === 1 ? "" : "s"}`}
        </button>
      </fieldset>
    </>
  );
}
