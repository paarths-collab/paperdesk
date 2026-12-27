import { useMemo, useState } from "react";
import { allExperiments } from "../../lib/experiments";
import { libraryGoalOutcomes } from "../../lib/goalOutcome";
import { followUp, readingRoi, timeLabel, timeSpent, type Period, type ReadingRoi } from "../../lib/readingRoi";
import { useLive } from "../../lib/useLive";
import { hrefFor } from "../router";
import { RoiEvidence, RoiPeriod } from "./RoiEvidence";
import type { Data } from "./useData";

const reportLink = (id: string) => hrefFor.read(id, { do: "report" });
const ordering = { time: "Time spent", actions: "Actions tried", results: "Results improved" } as const;
type Order = keyof typeof ordering;

function LibraryResults({ report }: { report: ReadingRoi }) {
  const [order, sort] = useState<Order>("time"), [limit, show] = useState(5);
  const rows = [...report.items].sort((a, b) => order === "actions" ? b.applied - a.applied : order === "results" ? b.improved - a.improved : 0);
  if (!rows.length) return null;
  const max = timeSpent(report.items[0]);
  return (
    <div className="roi-items">
      <div className="roi-row">
        <h3>By item</h3>
        {rows.length > 1 && <label>Sort by <select value={order} onChange={(e) => { sort(e.target.value as Order); show(5); }}>
          {Object.entries(ordering).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
        </select></label>}
      </div>
      <ul>{rows.slice(0, limit).map((item) => {
        const time = timeSpent(item), result = item.result;
        return <li key={item.id}>
          <a href={reportLink(item.id)}>
            <div className="roi-item-title"><bdi>{item.title || "Untitled"}</bdi><b>{timeLabel(time)}</b></div>
            {max > 0 && <span className="roi-time" aria-hidden="true"><i style={{ width: (time / max * 100) + "%" }} /></span>}
            <span className="roi-item-counts">
              {item.reviewed > 0 && <span>{item.recalled}/{item.reviewed} later recall</span>}
              {item.checked > 0 && <span>{item.correct}/{item.checked} checks right</span>}
              <span>{item.applied} {item.applied === 1 ? "action" : "actions"} tried</span>
              {item.assessed > 0 && <span>{item.answer === "yes" ? "Goal met" : item.answer === "partly" ? "Goal partly met" : "Goal still open"}</span>}
              {item.measured > 0 && <span>{item.improved}/{item.measured} improved</span>}
            </span>
            {result && <span className="roi-measure">Latest · {result.measure} · {result.before} → {result.after}</span>}
          </a>
        </li>;
      })}</ul>
      {limit < rows.length && <button className="btn" type="button" onClick={() => show(limit + 10)}>Show more ({rows.length - limit})</button>}
    </div>
  );
}

export function ReadingReturns({ data }: { data: Pick<Data, "docs" | "sessions" | "cards" | "tasks" | "now"> }) {
  const [period, choose] = useState<Period>(30);
  // Keep private feedback out of the shared Insights cache, notes and CSV downloads.
  const local = useLive(() => Promise.all([allExperiments(), libraryGoalOutcomes(data.docs)]).catch(() => "error" as const), [data.docs], null);
  const report = useMemo(() => local && local !== "error" && readingRoi({ ...data, experiments: local[0], assessments: local[1] }, data.now, period), [data, local, period]);
  if (local === "error") return <p role="alert">Your local results couldn’t be opened. Reopen Insights to try again.</p>;
  if (!report || !data.docs.length) return null;
  const next = followUp(report);
  return (
    <section className="in-part roi-library" aria-labelledby="roi-heading">
      <div className="roi-row">
        <h2 id="roi-heading">Return on reading time</h2>
        <RoiPeriod period={period} choose={choose} />
      </div>
      <div className="roi-panels">
        <RoiEvidence report={report} />
        <div>
          {next && <div className="roi-follow">
            <h3>Try next</h3>
            <p><bdi>{next.item.title}</bdi></p>
            <p>{next.reason}</p>
            <a href={next.cards ? hrefFor.practice({ ids: next.cards.join(",") }) : next.guide ? hrefFor.read(next.item.id, { do: "learning" }) : reportLink(next.item.id)}>{next.action} →</a>
          </div>}
          <LibraryResults report={report} key={period} />
        </div>
      </div>
    </section>
  );
}
