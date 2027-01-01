import { useId } from "react";
import { hasEvidence, timeLabel, timePerAction, timeSpent, type Period, type ReadingRoi, type Returns } from "../../lib/readingRoi";
import "./roi.css";

export function RoiPeriod({ period, choose }: { period: Period; choose(p: Period): void }) {
  return <div className="roi-period" role="group" aria-label="Time period">
    {([7, 30, "all"] as const).map((p) => <button type="button" key={p} aria-label={p === "all" ? "Show all time" : "Compare " + p + " days"} aria-pressed={period === p} onClick={() => choose(p)}>
      {p === "all" ? "All time" : p + " days"}
    </button>)}
  </div>;
}

const ratio = (n: number, total: number) => total ? n + " / " + total : "—";
const rows: [string, (value: Returns) => string, (value: Returns) => number][] = [
  ["Reading & listening", (v) => timeLabel(v.reading), (v) => v.reading],
  ["Practice time", (v) => timeLabel(v.practice), (v) => v.practice],
  ["Quick checks right", (v) => ratio(v.correct, v.checked), (v) => v.checked],
  ["Later recall", (v) => ratio(v.recalled, v.reviewed), (v) => v.reviewed],
  ["Actions tried", (v) => String(v.applied), (v) => v.applied],
  ["Time per action", (v) => timeLabel(timePerAction(v) ?? 0), (v) => v.timedActions],
  ["Goals met", (v) => ratio(v.met, v.assessed), (v) => v.assessed],
  ["Results improved", (v) => ratio(v.improved, v.measured), (v) => v.measured],
];

export function costSummary(report: ReadingRoi) {
  const cost = timePerAction(report.totals), total = timeSpent(report.totals);
  if (cost) return timeLabel(cost) + " per action tried";
  if (total) return timeLabel(total) + " invested";
  return hasEvidence(report.totals) ? "No time recorded" : "No activity in this period";
}

function trend({ previous, totals, period }: ReadingRoi) {
  if (!previous || !hasEvidence(previous)) return "No activity saved for the previous " + period + " days.";
  const diff = totals.applied - previous.applied;
  if (diff && hasEvidence(totals)) return Math.abs(diff) + (diff > 0 ? " more" : " fewer") +
    (Math.abs(diff) === 1 ? " action" : " actions") + " tried than in the previous " + period + " days. Today is still in progress.";
  if (totals.reviewed && previous.reviewed) {
    const change = totals.recalled * previous.reviewed - previous.recalled * totals.reviewed;
    return "Your later recall rate was " + (change === 0 ? "the same as" : change > 0 ? "higher than" : "lower than") +
      " in the previous " + period + " days. The cards and sample sizes may differ.";
  }
  return "Compared with the previous " + period + " days. Today is still in progress.";
}

export function RoiEvidence({ report }: { report: ReadingRoi }) {
  const { totals: current, previous, period } = report;
  const actions = current.timedActions, title = useId();
  const hasPrior = previous && hasEvidence(previous);
  const total = timeSpent(current);
  const reportName = period === "all" ? "All time" : period + " days";
  const message = !hasEvidence(current) ? "Try a longer period or take a quick check after your next reading session."
    : !total ? "You have saved outcomes. Read or listen here to compare them with time spent."
    : actions ? timeLabel(total) + " total · " + actions + (actions === 1 ? " action" : " distinct actions") + " from timed reading."
    : current.applied ? "The actions you tried belong to different items from the ones you timed."
    : "Try one saved action and log it to see the time per action.";
  return (
    <div className="roi-evidence">
      <div className="roi-cost">
        <b id={title}>{costSummary(report)}</b>
        <p>{message}</p>
      </div>
      {(hasEvidence(current) || hasPrior) && <>
        <table aria-labelledby={title}>
          <thead><tr><th scope="col">What you recorded</th><th scope="col">{reportName}</th>{hasPrior && <th scope="col">Previous</th>}</tr></thead>
          <tbody>{rows.map(([name, format, count]) => (count(current) || (hasPrior && count(previous))) ?
            <tr key={name}><th scope="row">{name}</th><td>{format(current)}</td>{hasPrior && <td>{format(previous)}</td>}</tr> : null)}
          </tbody>
        </table>
        {current.measured > 0 && <p className="roi-note">{current.improved} improved · {current.unchanged} unchanged · {current.measured - current.improved - current.unchanged} worsened. Other factors may have contributed.</p>}
        {current.unlogged > 0 && <p className="roi-note">{current.unlogged} {current.unlogged === 1 ? "result left out" : "results left out"} because no days were logged.</p>}
        {period !== "all" && <p className="roi-note">{trend(report)}</p>}
        <details className="roi-how">
          <summary>How the numbers work</summary>
          <p>Active reading, listening and practice time from saved sessions on current items. Practice across several items can’t be assigned to one item and is left out.</p>
          <p>Time per action divides all this time by distinct actions tried on timed items. Checking off a task, doing a habit or logging an experiment counts once per action in each period. A lower number doesn’t tell you whether the action was valuable.</p>
          <p>Later recall counts the first saved answer per card on each reading day after you made it. Hard, Good and Easy count as recalled. History keeps up to 20 answers per card and 120 habit entries.</p>
          <p>Goals use your latest assessment of each current goal. Results compare before and after in the direction you chose, with at least one day logged. These observations can’t establish what caused a change.</p>
          {period !== "all" && <p>Reading days start at 4 am. Sessions count by start date, results by the date you recorded them. A dash means no evidence in that period.</p>}
        </details>
      </>}
    </div>
  );
}
