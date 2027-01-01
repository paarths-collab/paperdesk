// "Explain this": a passage in other words. With AI there are five ways to have it explained, and every answer is kept
// with the item. Without AI the passage itself is made easier to take in: one idea to a line, its key words marked,
// read aloud slowly, and the sentence before it to pick up the thread.
import { useEffect, useMemo, useRef, useState } from "react";
import { known, readText, writeOnce, type Known } from "../../lib/once";
import type { Place } from "../../lib/search";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { Answer } from "../../ui/Answer";
import type { AiHelp } from "../aiHelp";
import type { KitApi } from "../kit";
import { written } from "../formulas";
import { gather, linesOf } from "../lines";
import { sectionHere, type Here } from "../passage";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Sheet } from "../sheet";
import { unitsOf } from "../units";
import { besides, type Moment } from "./about";
import { asNote, explainAsk, explainSpot, PASSAGE_MAX, SOON, WAYS, type Way } from "./ask";
import { Quote, WithoutAi } from "./bits";
import { isKeptForLater, keepForLater, noteOn } from "./keepsake";
import { cutAt, inPieces, keyWords } from "./pieces";
import { useSlowly, type Slowly } from "./slowly";

type Answers = Partial<Record<Way["id"], Known<string>>>;

export function Explain({ moment, ai, onLeave }: { moment: Moment; ai: AiHelp; /** It is being closed, with this passage in it: the one they asked about, or another they went on to. */ onLeave(p: Here): void }) {
  const r = useReader(), api = r.api!, [here, setHere] = useState(moment.passage), moved = here !== moment.passage;
  const task = useAiTask<string>(), [way, setWay] = useState<Way | null>(null), [answers, setAnswers] = useState<Answers | null>(null), [noted, setNoted] = useState<Way["id"][]>([]), [unfolded, setUnfolded] = useState(false);
  const slowly = useSlowly(here), opened = useRef(Date.now()), room = useRef<HTMLDivElement>(null), tall = useRef(0), top = useRef<HTMLDivElement>(null);
  /** The answer they were reading when they asked for another one: “Stop” goes back to it. */
  const earlier = useRef<Way | null>(null);
  const before = useMemo(() => besides(api, here, -1), [api, here]), after = useMemo(() => besides(api, here, 1), [api, here]);
  const pens = { api, settings: r.settings }, later = isKeptForLater(pens, here);

  const ask = (w: Way, had: Answers = answers ?? {}, fresh?: boolean) => {
    tall.current = room.current?.offsetHeight ?? 0;
    if (task.state === "done") earlier.current = way;
    setWay(w);
    const old = fresh ? undefined : had[w.id];
    if (old) { task.set(old.data, old.by); return; }
    void task.run((signal, soFar) => writeOnce("explain", explainSpot(r.doc.id, here, w), { ...explainAsk(ai, here, moment.upTo, w), signal }, soFar, fresh))
      .then((out) => { if (out) setAnswers((a) => ({ ...a, [w.id]: out as Known<string> })); });
  };
  const stop = () => { const back = earlier.current; if (back && answers?.[back.id]) ask(back); else task.stop(); };
  // What was explained before is there again at once, also without a connection.
  useEffect(() => {
    let live = true;
    task.reset(); setWay(null); setAnswers(null); setNoted([]); earlier.current = null;
    void Promise.all(WAYS.map(async (w) => [w, await known(explainSpot(r.doc.id, here, w), readText).catch(() => undefined)] as const)).then((all) => {
      if (!live) return;
      const had: Answers = Object.fromEntries(all.flatMap(([w, a]) => (a ? [[w.id, a]] : []))), first = WAYS.find((w) => had[w.id]);
      setAnswers(had);
      if (first) ask(first, had);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);
  // Pressing “I’m confused” or “Explain” asked for it already. Going on to another paragraph doesn't, and neither does
  // anything when only words they picked may be sent and these weren't.
  const wanted = !moved && (moment.picked || ai.mayReadAlong);
  useEffect(() => {
    if (answers && !way && wanted && ai.ready && Date.now() - opened.current < SOON) ask(WAYS[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, ai.ready]);

  const go = (to: Here | null) => { if (!to) return; setHere(to); top.current?.closest(".rx-body")?.scrollTo?.(0, 0); };
  const leave = () => onLeave(here), done = () => { leave(); r.setSheet(null); };
  const keepIt = () => {
    const undo = keepForLater(pens, here);
    done();
    if (undo) r.toast("Kept with your confusing passages", false, { label: "Undo", run: undo });
  };
  const thing = here.what ?? "paragraph", cut = task.state === "done" && !!way && !!answers?.[way.id]?.cut && answers[way.id]!.data === task.data;
  const withAi = ai.ready || !!way, name = moment.picked && !moved ? "Explain this" : `Explain this ${thing}`;
  return (
    <Sheet
      id="explain" title="Explain this" lead={[here.what && (here.what === "table" ? "The table" : "The code"), here.section].filter(Boolean).join(" · ") || undefined} className={`rescue ${withAi ? "is-steady" : ""}`} onClose={leave}
      footer={<><button type="button" className="rx-btn is-main" onClick={done}>Got it</button>{!later && <button type="button" className="rx-btn" onClick={keepIt}>Keep it to clear up later</button>}</>}
    >
      <div ref={top}>{withAi || here.what ? <Quote text={here.text} lang={r.doc.lang} /> : <Slow here={here} slowly={slowly} />}</div>
      {!withAi ? answers && <WithoutAi ai={ai} adds="Paperdesk can also say this in simpler words or give an example" /> : (
        <>
          <div ref={room} className="rescue-answer" aria-busy={task.state === "asking"} style={{ minHeight: task.state === "asking" ? Math.min(tall.current, 260) : undefined }}>
            {task.state === "idle" && answers && (
              <>
                <button type="button" className="rx-btn is-main" onClick={() => ask(way ?? WAYS[0])}><Icon name="sparkles" />{name}</button>
                {!ai.mayReadAlong && <p className="rx-note">Only {moment.picked && !moved ? "these words are" : `this ${thing} is`} sent.</p>}
              </>
            )}
            {task.state === "asking" && <><AiWait onStop={stop}>{way?.wait}</AiWait>{task.soFar && <div lang={r.doc.lang}><Answer text={task.soFar} /></div>}</>}
            {task.state === "done" && <><div lang={r.doc.lang}><Answer text={task.data} /></div>{cut && <p className="rx-note">This was cut short.</p>}<AiBy by={task.by}>{here.text.length > PASSAGE_MAX && "The passage is long, so only its first pages were explained."}</AiBy></>}
            {cut && ai.ready && <button type="button" className="rescue-link" onClick={() => ask(way!, answers!, true)}><Icon name="sparkles" />Write it again</button>}
            {task.state === "failed" && <AiProblem error={task.error} onRetry={() => way && ask(way)} />}
          </div>
          {way && (
            <div className="rescue-ways" role="group" aria-label="Other ways to explain it">
              {WAYS.map((w) => <button key={w.id} type="button" aria-pressed={way === w} disabled={!ai.ready && !answers?.[w.id]} onClick={() => ask(w)}>{w.label}</button>)}
            </div>
          )}
          {way && task.state === "done" && <NoteButton done={noted.includes(way.id)} onSave={() => { if (noteOn(pens, here, asNote(way, task.data))) setNoted((l) => [...l, way.id]); }} />}
          {!here.what && <details className="rescue-more" open={task.state === "failed" || undefined} onToggle={(e) => { const { open } = e.currentTarget; setUnfolded(open); if (!open) slowly.stop(); }}>
            <summary>The passage, one idea at a time</summary>
            {(unfolded || task.state === "failed") && <Slow here={here} slowly={slowly} />}
          </details>}
        </>
      )}
      <nav className="rescue-walk" aria-label="Other paragraphs">
        <button type="button" disabled={!before} onClick={() => go(before)}><Icon name="back" />Previous paragraph</button>
        <button type="button" disabled={!after} onClick={() => go(after)}>Next paragraph<Icon name="back" /></button>
      </nav>
      <p className="rescue-heard" role="status">{task.state === "done" ? (cut ? "The explanation was cut short." : "The explanation is ready.") : moved ? `Now at: ${here.text.slice(0, 80)}` : ""}</p>
    </Sheet>
  );
}

function NoteButton({ done, onSave }: { done: boolean; onSave(): void }) {
  return <button type="button" className="rescue-link" disabled={done} onClick={onSave}><Icon name={done ? "check" : "note"} />{done ? "Saved as a note on this passage" : "Save as a note on this passage"}</button>;
}

/** The passage itself, easier to take in. */
function Slow({ here, slowly }: { here: Here; slowly: Slowly }) {
  const { api, doc } = useReader();
  const { before, sentences, back, text, keys } = useMemo(() => {
    const { lang } = unitsOf(api!), end = Math.min(here.end, here.start + PASSAGE_MAX), lines = linesOf(api!, [[here.start, end]]);
    // Words from a cell of a big table are in no paragraph of the reader's, so they are taken as they stand.
    const { text, back } = lines.text ? lines : gather([written(api!, here.start, end)]);
    // What its part and the titles over it talk about shows which words matter.
    const s = sectionHere({ api, attention: null }, here.start), around = `${doc.title}\n${s ? linesOf(api!, [[s.start, Math.min(s.end, s.start + 40_000)]]).text : text}`;
    return { text, back, sentences: inPieces(text, lang), keys: keyWords(text, around, lang), before: lines.text ? sentenceBefore(api!, here.start) : "" };
  }, [api, doc.title, here]);
  const reading = (p: Place) => { const [a, b] = back(p), at = slowly.word?.[0] ?? -1; return at >= a && at < b; };
  return (
    <div className="rescue-slow">
      {before && <p className="rescue-before"><small>Just before this</small><span lang={doc.lang}>{before}</span></p>}
      <ol className="rescue-pieces" lang={doc.lang}>
        {sentences.map((s) => (
          <li key={s[0][0]}>
            {s.map((p) => <span key={p[0]} className={reading(p) ? "is-now" : ""}>{cutAt(text.slice(...p), keys).map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x))} </span>)}
          </li>
        ))}
      </ol>
      <button type="button" className="rescue-link" aria-pressed={slowly.on} onClick={slowly.on ? slowly.stop : slowly.start}><Icon name={slowly.on ? "pause" : "headphones"} />{slowly.on ? "Stop reading" : "Read it slowly"}</button>
      {slowly.none && <p className="rx-note" role="status">The voice doesn’t read tables, so there’s nothing here for it to read.</p>}
      {slowly.silent && <p className="rx-note">This device has no voice for it, so the lines are marked at a slow pace instead.</p>}
    </div>
  );
}
/** The sentence before a place, if it belongs to the same part. */
function sentenceBefore(api: KitApi, at: number): string {
  const units = unitsOf(api), p = units.step(at, -1, "sentence"), b = p && units.blockAt(p[0]);
  return p && b && !b.heading && p[1] <= at ? units.text(p) : "";
}
