import { useEffect, useRef, useState } from "react";
import { useMarksHidden } from "../after/hide";
import { InDock } from "../dock";
import { HermesCoach } from "../hermes/HermesCoach";
import { Suggestion } from "../hermes/Suggestion";
import { useCommand, useReader } from "../reader";
import { Icon } from "../shared";
import { Seg, Sheet } from "../sheet";
import { Focus } from "./Focus";
import { CoachTab, type Pick } from "./CoachTab";
import { Plan } from "./Plan";
import { Report } from "./Report";
import { matches, outline, type Chapter } from "./outline";
import { useCoach } from "./useCoach";
import "./guide.css";

const PAGES = [["focus", "Focus"], ["coach", "Coach"], ["plan", "Plan"], ["report", "Report"]] as const;
type Page = typeof PAGES[number][0];
const MARKS = "reading-goal";

export function LearningGuide() {
  const { api, doc } = useReader();
  return api ? <Guide key={doc.id} /> : null;
}

function Guide() {
  const r = useReader(), { api, doc, sheet, setSheet } = r, coach = useCoach();
  const [page, pick] = useState<Page>("focus"), [editing, edit] = useState<Pick | null>(null);
  const [marked, mark] = useState(false), hidden = useMarksHidden();
  const docked = !!r.guide?.open && (sheet !== "learning" || !!editing);
  const open = docked || sheet === "learning";
  const body = useRef<HTMLDivElement>(null);
  const [planned, keepPlan] = useState(false);
  useEffect(() => {
    if (!open) keepPlan(false);
    else if (page === "plan") keepPlan(true);
    if (body.current) body.current.scrollTop = 0;
  }, [open, page]);
  const [chapters, setChapters] = useState<Chapter[] | null>(null);
  const [error, fail] = useState(false), goal = doc.goal || "";
  const useOutline = (open && (page === "plan" || planned || (page === "focus" && !!goal))) || (marked && !hidden && !!goal);
  const show = (p: Page) => {
    edit(null);
    pick(p);
    if (!r.guide || r.window || document.documentElement.dataset.focus === "on") {
      setSheet("learning");
      return;
    }
    if (sheet) setSheet(null);
    if (!r.guide.open) r.guide.setOpen(true);
    requestAnimationFrame(() => body.current?.focus({ preventScroll: true }));
  };
  useCommand("learning", (arg) => show(arg.text === "coach" ? "coach" : "focus"));
  useCommand("report", () => show("report"));

  // Only scan the book on demand. A cancelled or outdated scan mustn't paint a new goal.
  useEffect(() => {
    setChapters(null); fail(false);
    if (!api || !useOutline) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void outline(api, goal, controller.signal).then((result) => {
        if (!controller.signal.aborted) setChapters(result);
      }, () => { if (!controller.signal.aborted) fail(true); });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, goal, doc.html, useOutline]);
  useEffect(() => {
    if (!api || !marked || !chapters || hidden || typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") return;
    const ranges = matches(chapters).slice(0, 100).flatMap(({ focus }) => {
      const range = api.rangeAt(focus.start, focus.end);
      return range ? [range] : [];
    });
    if (!ranges.length) return;
    const paint = new Highlight(...ranges);
    paint.priority = -1;
    CSS.highlights.set(MARKS, paint);
    return () => { if (CSS.highlights.get(MARKS) === paint) CSS.highlights.delete(MARKS); };
  }, [api, marked, chapters, hidden]);

  const current = coach.lessons[coach.index], result = editing && current?.brief[editing];
  const manual = <HermesCoach automatic={coach.active} />;
  if (!open) return <>{manual}
    {coach.active && !sheet && !r.offers.length && <InDock place="visit">
      <div className="rx-bar" role="group" aria-label="Automatic coaching is on">
        <button type="button" onClick={() => show("coach")}><Icon name="sparkles" />Hermes on</button>
        <button type="button" onClick={coach.stop}><Icon name="pause" />Stop coaching</button>
      </div>
    </InDock>}
  </>;
  const review = (kind: Pick) => { edit(kind); setSheet("learning"); };
  const back = () => { edit(null); if (r.guide?.open) setSheet(null); };
  const suggestion = sheet === "learning" && editing && result && coach.allowed && <Suggestion result={result} passage={current.passage} back={back}
      handled={(status) => { coach.handle(editing, status); back(); }} />;
  if (!docked && suggestion) return <>{manual}{suggestion}</>;
  const empty = <p className="rx-note" role="status">{error ? "Couldn’t read this item. Try reopening it." : chapters ? "No sections with usable text." : "Finding steps across the text…"}</p>;
  const pages = <>
    {page === "focus" && <Focus patterns={coach.patterns} active={coach.active} chapters={chapters ?? []} pending={!chapters && !error} marked={marked} mark={mark} coach={() => pick("coach")} plan={() => pick("plan")} />}
    {page === "coach" && <CoachTab coach={coach} edit={review} />}
    {(page === "plan" || planned) && <div hidden={page !== "plan"}>
      {chapters?.length ? <Plan chapters={chapters} onReport={() => pick("report")} /> : empty}
    </div>}
    {page === "report" && <Report />}
  </>;
  if (docked) {
    const close = () => {
      r.guide?.setOpen(false);
      document.querySelector<HTMLButtonElement>(".studio-guide")?.focus({ preventScroll: true });
    };
    return <>{manual}
      <aside className="lg lg-desk" aria-label="Reading guide" onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if ((e.target as HTMLElement).matches("input, textarea, select")) return;
        e.preventDefault(); close();
      }}>
        <header className="lg-heading">
          <h2>Reading guide</h2>
          {coach.active && page !== "coach" && <button type="button" className="lg-live" onClick={coach.stop}><Icon name="pause" />Stop Hermes</button>}
          <button type="button" className="lg-close" aria-label="Close reading guide" onClick={close}><Icon name="x" /></button>
        </header>
        <div className="rx-seg lg-tabs" role="group" aria-label="Reading guide">
          {PAGES.map(([key, label], i) => <button type="button" key={key} aria-pressed={page === key} onClick={() => pick(key)}>
            <Icon name={["target", "sparkles", "task", "chart"][i]} />{label}
          </button>)}
        </div>
        <div className="rx-body" ref={body} tabIndex={-1}>{pages}</div>
      </aside>
      {suggestion}
    </>;
  }
  return (
    <>
      {manual}
      <Sheet id="learning" className="lg" title="Reading guide"
        lead={coach.active ? "Hermes is on. Open Coach to stop." : doc.title}
        footer={<>
          {coach.active && <button className="rx-btn" type="button" onClick={coach.stop}>Stop Hermes</button>}
          <button className="rx-btn is-main" type="button" onClick={() => setSheet(null)}>Continue reading</button>
        </>}>
        <Seg name="Reading guide" value={page} options={PAGES} onPick={pick} />
        {pages}
      </Sheet>
    </>
  );
}
