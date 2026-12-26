// Home's one place for what was learned: at most once a week, and otherwise, on a phone, only the way to Insights
// (the sidebar has it on wider screens; the bar at the bottom of a phone has no room).
import { useEffect, useState } from "react";
import type { Finding } from "../../lib/learn";
import type { Act } from "../../lib/learnState";
import type { Doc, Session, Settings } from "../../lib/types";
import { hrefFor } from "../router";
import { Icon } from "../icons";
import { Suggest } from "./Suggest";
import "./insights.css";

/** After Home has been drawn and is being looked at: nothing here is worth waiting for. */
const AFTER_MS = 600;

export function HomeSuggestion({ docs, settings, sessions }: { docs: Doc[]; settings: Settings; sessions: Session[] }) {
  const [found, setFound] = useState<{ finding: Finding; act: Act } | null>(null);
  const read = sessions.some((s) => s.kind !== "recall" && s.ms >= 60_000);
  useEffect(() => {
    if (!read) return;
    let live = true;
    const timer = setTimeout(() => {
      void import("../../lib/learnState").then((m) => (live ? m.suggestion("home", settings) : null)).then((f) => { if (live && f) setFound(f); }, () => { /* another day */ });
    }, AFTER_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [read]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!read) return null;
  if (!found) return <p className="in-home-link"><a href={hrefFor.insights()}><Icon name="chart" />How your reading is going<Icon name="chevron" /></a></p>;
  return (
    <section className="in-home" aria-labelledby="in-home">
      <h2 id="in-home">From how you read</h2>
      <Suggest finding={found.finding} act={found.act} docs={docs} settings={settings} />
      <p><a href={hrefFor.insights()}>See insights</a></p>
    </section>
  );
}
