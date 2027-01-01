import { useMemo, useState } from "react";
import { readGoalOutcome, saveGoalOutcome, type GoalOutcome } from "../../lib/goalOutcome";
import type { learningEvidence } from "../../lib/learningReport";
import { readingRoi, type Period } from "../../lib/readingRoi";
import { useLive } from "../../lib/useLive";
import { messageFor } from "../../ui/errors";
import { costSummary, RoiEvidence, RoiPeriod } from "../../ui/insights/RoiEvidence";
import { hrefFor } from "../../ui/router";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Seg } from "../sheet";

const choices = [["yes", "Yes"], ["partly", "Partly"], ["not-yet", "Not yet"]] as const;

function Assessment({ answer }: { answer?: GoalOutcome }) {
  const { doc } = useReader();
  const [busy, block] = useState(false), [error, fail] = useState("");
  const save = async (status: GoalOutcome["status"] | null) => {
    if (busy || status === answer?.status) return;
    block(true); fail("");
    try { await saveGoalOutcome(doc.id, doc.goal!, status); }
    catch (e) { fail(messageFor(e)); }
    finally { block(false); }
  };
  return (
    <fieldset disabled={busy} className="lr-assess">
      <legend>Did you reach your reading goal?</legend>
      <Seg name="Goal reached" value={answer?.status || ""} options={choices} onPick={(value) => { if (value) void save(value); }} />
      <div className="lr-row">
        <span className="lr-muted" role="status">{busy ? "Saving…" : answer ? "Saved on this device" : "Your answer stays on this device."}</span>
        {answer && <button type="button" className="lr-clear" onClick={() => save(null)}>Clear answer</button>}
      </div>
      {error && <p role="alert" className="rx-error">{error}</p>}
    </fieldset>
  );
}

export function ReportRoi({ data, now }: { data: Awaited<ReturnType<typeof learningEvidence>>; now: number }) {
  const { doc } = useReader();
  const [period, choose] = useState<Period>("all");
  const goal = doc.goal?.trim() || "";
  const answer = useLive(() => readGoalOutcome(doc.id, goal).catch(() => "error" as const), [doc.id, goal], undefined);
  const report = useMemo(() => readingRoi({
    ...data, docs: [doc], assessments: answer && answer !== "error" ? [answer] : [],
  }, Math.max(now, Date.now()), period), [doc, data, now, period, answer]);
  return (
    <>
      {goal && (answer === "error" ? <p role="alert">Couldn’t load the goal check.</p> : <Assessment key={goal} answer={answer} />)}
      <details className="lr-return">
        <summary>
          <Icon name="chart" /><span>Return on reading time<small>{costSummary(report)}</small></span><Icon name="down" />
        </summary>
        <RoiPeriod period={period} choose={choose} />
        <RoiEvidence report={report} />
        <a href={hrefFor.insights()}>Compare all reading in Insights <Icon name="arrow" /></a>
      </details>
    </>
  );
}
