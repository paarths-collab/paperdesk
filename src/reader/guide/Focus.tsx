import { useEffect, useMemo, useState } from "react";
import type { Patterns } from "../../lib/hermesLearning";
import { hrefFor } from "../../ui/router";
import { keepLoose } from "../../lib/feeds/loose";
import { colorFor, meaningOf } from "../../lib/meanings";
import { HL_COLORS } from "../../lib/palette";
import { inMinutes } from "../../lib/reading";
import { updateDoc } from "../../lib/repo";
import { messageFor } from "../../ui/errors";
import { useMarksHidden } from "../after/hide";
import { lookingAt } from "../passage";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Toggle } from "../sheet";
import { Connections } from "./Connections";
import { matches, type Chapter, type Evidence } from "./outline";

function Goal({ onSave }: { onSave(): void }) {
  const { doc, toast } = useReader(), [text, edit] = useState(doc.goal || "");
  const [editing, setEditing] = useState(!doc.goal);
  const [busy, setBusy] = useState(false), [error, fail] = useState("");
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      await keepLoose(doc.id);
      await updateDoc(doc.id, { goal: text.trim() });
      onSave();
      toast(text.trim() ? "Reading goal saved" : "Reading goal cleared");
    } catch (e) { fail(messageFor(e)); }
    finally { setBusy(false); }
  }
  if (!editing) return <div className="lg-aim">
    <div className="lg-row">
      <span className="lg-kicker"><Icon name="target" />Reading goal</span>
      <button type="button" className="lg-edit" onClick={() => setEditing(true)}><Icon name="pencil" />Edit goal</button>
    </div>
    <p dir="auto">{doc.goal}</p>
  </div>;
  return (
    <form className="lg-goal" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label><b>What would make this worth reading?</b>
        <textarea className="rx-field" value={text} maxLength={300} rows={2} placeholder="I want to protect my focus while coding." onChange={(e) => edit(e.target.value)} />
      </label>
      <div className="lg-row">
        {text.trim() !== (doc.goal || "") && <button type="submit" className="rx-btn is-main" disabled={busy}>{text.trim() ? "Save goal" : "Clear goal"}</button>}
        {doc.goal && <button type="button" className="rx-btn is-quiet" onClick={() => { edit(doc.goal || ""); setEditing(false); }} disabled={busy}>Cancel</button>}
      </div>
      {error && <p role="alert" className="rx-error">{error}</p>}
    </form>
  );
}

export function Source({ source }: { source: Evidence }) {
  const { api, list, toast, settings, setSheet, sheet } = useReader();
  const marked = list.some((h) => h.start < source.end && h.end > source.start);
  const jump = () => { if (sheet === "learning") setSheet(null); api?.revealRange(source.start, source.end); };
  // A user's first colour can be bound to automatic task or card creation.
  const color = colorFor("important", settings.meanings, settings.colors)
    ?? HL_COLORS.find((c) => !meaningOf(c.id, settings.meanings))?.id;
  const keep = () => {
    if (!api || marked || !color) return;
    const range = api.rangeAt(source.start, source.end), anchor = range && api.anchorFrom(range);
    if (!anchor) { toast("This passage moved. Reopen the guide.", true); return; }
    api.add(anchor, { color });
    toast("Highlight saved");
  };
  return (
    <>
      <blockquote dir="auto">{source.text}</blockquote>
      <div className="lg-row lg-source">
        <button type="button" className="rx-btn" onClick={jump}><Icon name="eye" />Show in text</button>
        {(marked || color) && <button type="button" className="rx-btn is-quiet" disabled={marked} onClick={keep}><Icon name={marked ? "check" : "bookmark"} />{marked ? "Highlighted" : "Save highlight"}</button>}
      </div>
    </>
  );
}

export function Focus({ chapters, marked, mark, coach, plan, pending, patterns, active }: {
  patterns?: Patterns | null; active?: boolean;
  chapters: Chapter[]; marked: boolean; mark(v: boolean): void; coach(): void; plan(): void; pending: boolean;
}) {
  const r = useReader(), hidden = useMarksHidden();
  const [at, move] = useState(() => lookingAt(r));
  const { api, attention } = r;
  useEffect(() => {
    if (!r.guide?.open) return;
    const timer = setTimeout(() => move(lookingAt({ api, attention })), 180);
    return () => clearTimeout(timer);
  }, [r.guide?.open, r.progress.pct, api, attention]);
  const best = useMemo(() => matches(chapters), [chapters]);
  const here = chapters.find((c) => c.start <= at && c.end > at);
  const first = best[0] || here || chapters[0];
  const goal = r.doc.goal?.trim();
  const section = (c: Chapter) => (
    <div className="lg-box lg-passage" key={c.start}>
      <div className="lg-row">
        <h3>{c.title}</h3>
        <small><Icon name="clock" />{inMinutes(c.minutes)}</small>
      </div>
      <Source source={c.focus} />
    </div>
  );
  return (
    <>
      <Goal key={r.doc.goal} onSave={() => mark(true)} />
      {patterns && <div className="lg-personal">
        <span className="lg-kicker"><Icon name="sparkles" />Your next step</span>
        <p>{patterns.reason} {patterns.guidance}</p>
        {patterns.next === "actions" ? <a href={hrefFor.actions()}>Choose one action</a> :
          <button className="lg-link" type="button" onClick={() => r.run(patterns.next === "report" ? "report" : "check")}>
            {patterns.next === "report" ? "Review results" : "Check my recall"}</button>}
      </div>}
      {!goal ? <>
        <p className="rx-note">Set a goal to find relevant passages and see where to start. Paperdesk looks for matches on this device.</p>
        <div className="lg-start">
          <h3>As you read</h3>
          <button type="button" onClick={coach}><Icon name="sparkles" /><span><b>{active ? "Open Hermes" : "Read with Hermes"}</b><small>Choose when to get suggestions and exercises.</small></span><Icon name="arrow" /></button>
          <button type="button" onClick={() => r.run("check")}><Icon name="cards" /><span><b>Quick check</b><small>Test your recall of what you just read.</small></span><Icon name="arrow" /></button>
          <button type="button" onClick={plan}><Icon name="task" /><span><b>Make an action plan</b><small>Turn advice into steps you can schedule.</small></span><Icon name="arrow" /></button>
        </div>
      </> : pending ? <p role="status">Finding relevant passages on this device…</p>
        : !first ? <p className="rx-note">No readable passages found. Try a page with selectable text.</p> :
        <>
          <h3 className="lg-subtitle">{best.length ? "Why read this?" : "A starting point"}</h3>
          {best.length
            ? <p>{chapters.length > 1 && <>{best.length} of {chapters.length} sections match your goal. </>}
              {first.instruction ? "This passage gives you a step to try. What would change if you followed it today?" :
                <>Look for the author’s point about <b>{first.focus.matches[0]}</b>. What evidence would convince you?</>}</p>
            : <p className="rx-note">No clear match for this goal. Check this excerpt before deciding whether to read on.</p>}
          {section(first)}
          {best.length > 0 && !hidden && typeof CSS !== "undefined" && CSS.highlights &&
            <Toggle name="Show goal matches in the text" about="Temporary highlights for this visit." on={marked} onChange={mark} />}
          {!!here?.score && first !== here && <><h3>Where you are now</h3>{section(here)}</>}
          {best.some((c) => c !== first && c !== here) &&
            <details><summary>Other matches</summary>{best.filter((c) => c !== first && c !== here).slice(0, 6).map(section)}</details>}
        </>}
      {goal && <div className="lg-row lg-cta">
        <button type="button" className="rx-btn is-main" onClick={coach}><Icon name="sparkles" />{active ? "Open Hermes" : "Read with Hermes"}</button>
        <button type="button" className="rx-btn" onClick={() => r.run("check")}><Icon name="cards" />Quick check</button>
      </div>}
      <Connections />
    </>
  );
}
