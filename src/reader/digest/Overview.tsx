// "What is this about?", before reading: is it worth the time now, and what is in it. At once and without AI: how long
// it takes at their own pace, how hard it reads, its parts, how it begins, the sentences and words that carry it. On
// request the AI says more, without giving a story away. One optional line about what they want from it.
import { SummaryBy } from "../../ui/SummaryBy";
import { useEffect, useRef, useState } from "react";
import { canSpoil } from "../../lib/aiContext";
import type { DataOf } from "../../lib/aiTasks";
import { beforeReading, isStory, type Before } from "../../lib/digest";
import { ownPace } from "../../lib/habit";
import { level, LEVEL_WORDS, type Level } from "../../lib/level";
import { askOnce, known, readData, textKey } from "../../lib/once";
import { inMinutes, WPM } from "../../lib/reading";
import { updateDoc } from "../../lib/repo";
import { listSessions } from "../../lib/study";
import { useLive } from "../../lib/useLive";
import { wordsOf } from "../../lib/words";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { hrefFor, navigate } from "../../ui/router";
import { toast } from "../../ui/toast";
import { useAiHelp } from "../aiHelp";
import { linesOf } from "../lines";
import { useReader } from "../reader";
import { WithoutAi } from "../rescue/bits";
import { Icon } from "../shared";
import { Group, Sheet } from "../sheet";
import { unitsOf } from "../units";
import "./digest.css";

/** As much of a long book is looked at for how it reads and what it is about. */
const SAMPLE = 30_000;
const MONTH_MS = 30 * 86_400_000;
/** So many parts are shown before the rest is folded away. */
const PARTS_SHOWN = 6;
/** Fewer words than this, read or heard, are not yet a beginning. */
const BEGUN_WORDS = 20;

/** `saved`: how far they were when the item was opened. */
export function Overview({ saved }: { saved: number }) {
  const r = useReader(), { api, doc, setSheet } = r, ai = useAiHelp(), length = api!.text().length;
  const own = useLive(async () => ownPace(await listSessions(Date.now() - MONTH_MS), Date.now()), [], 0);
  // The text is gone through after the sheet is on screen, so it opens at once even for a long book.
  const [found, setFound] = useState<{ text: string; story: boolean; before: Before; level: Level | null } | null>(null);
  useEffect(() => {
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        const { text } = linesOf(api!, [[0, Math.min(length, SAMPLE)]], false), lang = unitsOf(api!).lang;
        // With every line on its own, as verse and talk are written.
        const lines = wordsOf(api!.root, 0, SAMPLE), story = isStory(doc.genre, lines);
        // Of a story, and of a book that may be one, only the beginning is picked out.
        setFound({ text, story, before: beforeReading(text, story || canSpoil(doc), lang), level: level(lines, lang) });
      });
    });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [api, length, doc.genre, doc.kind, doc.done]); // eslint-disable-line react-hooks/exhaustive-deps
  const before = found?.before;

  const pace = own || WPM, minutes = (from: number, to: number) => Math.max(1, Math.round((api!.totalWords * (to - from)) / Math.max(1, length) / pace));
  // On a short text the first screen alone is a fair share of it: there has to be a sign that it was read.
  const read = r.progress.pct, heard = r.attention ? r.attention.read.words + r.attention.heard.words : 0;
  const begun = read > 0.02 && read < 0.98 && (saved > 0 || window.scrollY > window.innerHeight || heard >= BEGUN_WORDS);
  const time = `About ${inMinutes(minutes(begun ? read * length : 0, length))}${begun ? " left" : ""}${own ? " at your pace" : ""}`;
  const parts = api!.sections().filter((s) => s.el);

  const task = useAiTask<DataOf<"overview">>(), spot = () => ({ docId: doc.id, key: textKey(found!.text) });
  useEffect(() => { if (found) void known({ ...spot(), kind: "overview" }, readData("overview")).then((k) => { if (k) task.set(k.data, k.by); }, () => {}); }, [found]); // eslint-disable-line react-hooks/exhaustive-deps
  const tell = () => void task.run((signal) => askOnce("overview", spot(), {
    prompt: `Is this worth my time now, and what is it about?${found!.story ? " It is a story: give away nothing that happens after its beginning." : ""}`,
    context: ai.context({ text: found!.text, at: 0 }), model: "quick", signal,
  }));

  const quote = (p: [number, number]) => found!.text.slice(...p);
  const list = (some: typeof parts) => some.map((s) => <li key={s.start}><span lang={doc.lang}>{s.title}</span><small>{inMinutes(minutes(s.start, s.end))}</small></li>);
  const fromText = before && (
    <>
      {before.first.length > 0 && <Group title="How it begins"><p className="dg-say" lang={doc.lang}>{before.first.map(quote).join(" ")}</p></Group>}
      {before.key.length > 0 && <Group title="Sentences that say a lot"><ul className="dg-lines" lang={doc.lang}>{before.key.map((p) => <li key={p[0]}>{quote(p)}</li>)}</ul></Group>}
      {before.terms.length > 2 && found!.text.length > 800 && <Group title="Words it keeps using"><p className="dg-words" lang={doc.lang}>{before.terms.map((t) => <span key={t}>{t}</span>)}</p></Group>}
    </>
  );
  const close = () => setSheet(null);

  return (
    <Sheet
      id="overview" title="What is this about?" className="rescue dg" lead={[time, found?.level && LEVEL_WORDS[found.level]].filter(Boolean).join(" · ")}
      footer={<div className="dg-foot">
        <button type="button" className="rx-btn is-main" data-first onClick={close}>{begun ? "Continue reading" : "Start reading"}</button>
        <button type="button" className="rx-btn" onClick={() => { close(); r.run("listen"); }}>Listen instead</button>
        <button type="button" className="rx-btn" onClick={() => { close(); navigate(hrefFor.library()); toast("It’s waiting in your library"); }}>Save for later</button>
      </div>}
    >
      {doc.summary && <p className="dg-summary" lang={doc.lang} dir="auto">{doc.summary}</p>}
      <SummaryBy doc={doc} />
      <div className="rescue-answer" aria-busy={task.state === "asking"}>
        {task.state === "asking" && <AiWait onStop={task.stop}>Reading it for you…</AiWait>}
        {task.state === "failed" && <AiProblem error={task.error} onRetry={tell} />}
        {task.state === "done" && (
          <div lang={doc.lang}>
            <p className="dg-summary">{task.data.about}</p>
            {task.data.points.length > 0 && <ul className="dg-lines">{task.data.points.map((p) => <li key={p}>{p}</li>)}</ul>}
            {task.data.good && <p className="dg-say">{task.data.good}</p>}
            <AiBy by={task.by} />
          </div>
        )}
        {found && task.state === "idle" && ai.ready && (ai.share !== "passage"
          ? <button type="button" className="rx-btn" onClick={tell}><Icon name="sparkles" />Tell me more</button>
          : <p className="rx-note">This comes from the text itself: your settings send only words you pick. <a href={hrefFor.settings("privacy")}>Change that</a></p>)}
      </div>
      {task.state === "done" ? <details className="rescue-more"><summary>From the text itself</summary>{fromText}</details> : fromText}
      {parts.length > 1 && (
        <Group title={`${parts.length} parts`}>
          <ol className="dg-parts">{list(parts.slice(0, PARTS_SHOWN))}</ol>
          {parts.length > PARTS_SHOWN && <details className="rescue-more"><summary>The other {parts.length - PARTS_SHOWN}</summary><ol className="dg-parts">{list(parts.slice(PARTS_SHOWN))}</ol></details>}
        </Group>
      )}
      <Aim />
      {task.state === "idle" && !ai.ready && <WithoutAi ai={ai} adds="Paperdesk can also say what it argues or tells" />}
      <p className="rescue-heard" role="status">{task.state === "done" ? "There is more to read about it now." : ""}</p>
    </Sheet>
  );
}

/** "What do you want to get from this?" The same words and the same place as the reading goal on the page. */
function Aim() {
  const { doc, toast: say } = useReader(), [text, setText] = useState(doc.goal ?? ""), saved = useRef(doc.goal ?? "");
  const save = useRef(() => {});
  save.current = () => {
    const goal = text.trim();
    if (goal === saved.current) return;
    saved.current = goal;
    updateDoc(doc.id, { goal }).then(() => say("Goal saved"), () => say("Couldn’t save your goal", true));
  };
  // Also when the sheet is closed with the words still in the field.
  useEffect(() => () => save.current(), []);
  return (
    <form className="dg-aim" onSubmit={(e) => { e.preventDefault(); save.current(); }}>
      <label htmlFor="dg-aim">What do you want to get from this? <small>You can leave it empty.</small></label>
      <input id="dg-aim" className="rx-field" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} onBlur={() => save.current()} />
    </form>
  );
}
