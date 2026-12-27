// "The story so far", for coming back after a while or losing the thread. It is there at once and without AI: where
// they are, what they marked, and the sentences that said the most lately, each a way back to its place. An AI's recap
// comes on top when they ask for it. Nothing here reaches past what they have read.
import { passageWords } from "../../lib/highlightWords";
import { useEffect, useMemo, useRef, useState } from "react";
import { PART_MAX } from "../../lib/aiContext";
import { labelOf } from "../../lib/meanings";
import { readText, writeOnce } from "../../lib/once";
import type { Place } from "../../lib/search";
import { listKept } from "../../lib/study";
import { wordsOf } from "../../lib/words";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { Answer } from "../../ui/Answer";
import { hrefFor } from "../../ui/router";
import type { AiHelp } from "../aiHelp";
import { sectionHere } from "../passage";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Group, Sheet } from "../sheet";
import type { Moment } from "./about";
import { recapAsk } from "./ask";
import { WithoutAi } from "./bits";
import { lastPagesOnly, recapKey, recapNear, storySoFar, whereWords } from "./story";

export function Recap({ id, choice, moment, ai, onLeave, onGo }: { id: "recap" | "digest"; choice: React.ReactNode; moment: Moment; ai: AiHelp; onLeave(): void; onGo(place: Place): void }) {
  const { api, doc, settings, setSheet, can, run } = useReader(), { upTo } = moment, text = api!.text();
  const story = useMemo(() => storySoFar(api!, upTo, settings.meanings), [api, upTo, settings.meanings]);
  const task = useAiTask<string>(), [looked, setLooked] = useState(false);
  /** The recap that was there before “Write it again”: it comes back when that fails or is stopped. */
  const earlier = useRef<{ data: string; by: string } | null>(null);
  /** What there is to say under a recap: it stopped short, or it was made from the last pages only. */
  const about = useRef(new Map<string, { cut?: boolean; last: boolean }>());
  useEffect(() => {
    let live = true;
    void listKept(doc.id, "recap").catch(() => []).then((rows) => {
      if (!live) return;
      const old = recapNear(rows, text, upTo), said = old && readText(old.data);
      if (said) { about.current.set(said, { last: lastPagesOnly(old) }); task.set(said, old.by); }
      setLooked(true);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const write = (fresh = false) => {
    if (task.state === "done") earlier.current = task;
    const last = ai.share === "part" && wordsOf(api!.root, 0, upTo).length > PART_MAX;
    void task.run(async (signal, soFar) => {
      const out = await writeOnce("recap", { docId: doc.id, key: recapKey(text, upTo, last) }, { ...recapAsk(ai, upTo, story.section, api!), signal }, soFar, fresh);
      about.current.set(out.data, { cut: out.cut, last });
      return out;
    });
  };
  const stop = () => (earlier.current ? task.set(earlier.current.data, earlier.current.by) : task.stop());
  /** The heading the last pages begin under. */
  const from = () => { const s = sectionHere({ api, attention: null }, Math.max(0, upTo - PART_MAX)); return s?.el ? `, from “${s.title}” on` : ""; };
  const written = ({ data, by }: { data: string; by: string }) => {
    const { cut, last } = about.current.get(data) ?? { last: false };
    return (
      <>
        <div lang={doc.lang}><Answer text={data} /></div>
        {cut && <p className="rx-note">This was cut short.</p>}
        <AiBy by={by}>{last && `It tells only the last pages you read${from()}.`}</AiBy>
        {ai.ready && ai.mayReadAlong && <button type="button" className="rescue-link" onClick={() => write(true)}><Icon name="sparkles" />Write it again</button>}
      </>
    );
  };

  const link = ([a, b]: Place) => (
    <li key={a}><button type="button" className="rescue-place" title="Go to this place" onClick={() => onGo([a, b])}><span lang={doc.lang}>{text.slice(a, b)}</span><Icon name="back" /></button></li>
  );
  return (
    <Sheet
      id={id} title="The story so far" lead={whereWords(story)} className={`rescue dg ${task.state === "idle" ? "" : "is-steady"}`} onClose={onLeave}
      footer={<button type="button" className="rx-btn is-main" onClick={() => { onLeave(); setSheet(null); }}>Go on reading</button>}
    >
      {choice}
      {can("who") && <button type="button" className="rescue-link" onClick={() => { onLeave(); setSheet(null); run("who"); }}><Icon name="person" />Who is who</button>}
      {!story.enough ? <p className="rescue-say">{upTo < text.trimEnd().length ? "There isn’t much to look back on yet. Read on, and come back here whenever you lose the thread." : "This is a short text, so there isn’t much to look back on."}</p> : (
        <>
          {(ai.ready || task.state !== "idle") && <div className="rescue-answer" aria-busy={task.state === "asking"}>
            {task.state === "idle" && looked && (ai.mayReadAlong
              ? <button type="button" className="rx-btn" onClick={() => write()}><Icon name="sparkles" />Write it for me</button>
              : <p className="rx-note">Your settings send only words you pick, so this comes from the text itself. <a href={hrefFor.settings("privacy")}>Change that</a></p>)}
            {task.state === "asking" && <><AiWait onStop={stop}>Looking back over what you’ve read…</AiWait>{task.soFar && <div lang={doc.lang}><Answer text={task.soFar} /></div>}</>}
            {task.state === "done" && written(task)}
            {task.state === "failed" && <><AiProblem error={task.error} onRetry={() => write(!!earlier.current)} />{earlier.current && written(earlier.current)}</>}
          </div>}
          {story.marked.length > 0 && (
            <Group title="What you marked">
              <ul className="rescue-places">
                {story.marked.map((h) => (
                  <li key={h.id}>
                    <button type="button" className="rescue-place" title="Go to this place" style={{ "--sw": `var(--sw-${h.color})` } as React.CSSProperties} onClick={() => onGo(h._pos!)}>
                      <span><small className="rescue-mark">{labelOf(h.color, settings.meanings)}</small><span lang={doc.lang}>{passageWords(h)}</span>{h.note && <em>{h.note}</em>}</span><Icon name="back" />
                    </button>
                  </li>
                ))}
              </ul>
            </Group>
          )}
          {story.parts.map((p) => (
            <Group key={p.places[0][0]} title={`${p.now ? "The part you’re in" : "Before that"}${p.title ? `: ${p.title}` : ""}`}>
              <ul className="rescue-places">{p.places.map(link)}</ul>
            </Group>
          ))}
          {!ai.ready && task.state === "idle" && <WithoutAi ai={ai} adds="Paperdesk can also write it for you" />}
        </>
      )}
      <p className="rescue-heard" role="status">{task.state === "done" ? (about.current.get(task.data)?.cut ? "The story so far was cut short." : "The story so far is ready.") : ""}</p>
    </Sheet>
  );
}
