// Ask your library (#/explore?ask=…), and two items side by side (#/explore?compare=a,b). Nothing is asked until the
// person presses the button: a link from elsewhere only fills in the words.
import { useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../lib/online";
import { useServiceName } from "../../lib/service";
import { AiProblem, AiWait } from "../AiTask";
import { docTitles, getSettings, useAiSettings, useLive } from "../deps";
import { Icon } from "../icons";
import { hrefFor, type Route } from "../router";
import { toast } from "../toast";
import "../explore/explore.css";
import "./ask.css";
import { forget, pastQuestions, putBack, type Past } from "./history";
import { Result } from "./Result";
import { awayLine, sentLine, type Asked } from "./run";
import { useAsk } from "./useAsk";

/** What was last shown at an address, so that Back from a passage finds it again. */
const shown = new Map<string, Asked>();
export const forgetShown = () => shown.clear();
const LONGEST = 1000;

/** Can the AI be asked? If not, why, in words that say what happens instead. */
function useCanAsk(): { ready: boolean; why: string } {
  const ai = useAiSettings(), online = useOnline();
  const why = !ai.enabled ? "AI is off" : !online ? "You’re offline" : !ai.available && !ai.unknown ? "AI isn’t set up here" : "";
  return { ready: !why, why };
}

export default function AskScreen({ route }: { route: Route }) {
  const compare = route.params.get("compare");
  return (
    <main className="wrap page xp ask">
      <a className="ask-back" href={hrefFor.explore()}><Icon name="back" />Explore</a>
      {compare !== null ? <Compare ids={compare.split(",").filter(Boolean)} /> : <Ask words={(route.params.get("ask") || "").slice(0, LONGEST)} />}
    </main>
  );
}

function Ask({ words }: { words: string }) {
  const [text, setText] = useState(words), ask = useAsk(shown.get(words) ?? null), can = useCanAsk(), service = useServiceName();
  const titles = useLive(() => docTitles(), [], null);
  const share = useLive(async () => (await getSettings()).ai.share, [], "all");
  const field = useRef<HTMLTextAreaElement>(null);
  const away = titles?.filter((d) => d.noAi).length ?? 0;

  async function go(send: boolean) {
    const q = text.trim();
    if (!q || ask.busy) return;
    // The address says what is on the screen, without the screen starting over.
    history.replaceState(history.state, "", hrefFor.explore({ ask: q }));
    const asked = await ask.run({ q, send });
    if (asked) shown.set(q, asked);
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void go(can.ready); };
  const open = (past: Past) => {
    ask.show(past.asked);
    setText(past.asked.compare ? "" : past.asked.q);
    window.scrollTo?.(0, 0);
    field.current?.focus({ preventScroll: true });
  };

  if (titles && !titles.length) return <><h1>Ask your library</h1><div className="empty"><b>Nothing to ask yet</b>Save something to read first. <a href={hrefFor.add()}>Add something to read</a></div></>;
  return <>
    <h1>Ask your library</h1>
    <form className="ask-form" onSubmit={submit}>
      <textarea ref={field} value={text} rows={2} maxLength={LONGEST} dir="auto" aria-label="Your question" placeholder="What have I read about…?"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }} />
      <div className="ask-do">
        <button type="submit" className="btn primary" disabled={!text.trim() || ask.busy}>{can.ready ? "Ask" : "Find the passages"}</button>
        {can.ready && <button type="button" className="btn ghost" disabled={!text.trim() || ask.busy} onClick={() => void go(false)}>Only find the passages</button>}
      </div>
    </form>
    {!ask.asked && !ask.busy && <p className="ask-small">
      {can.ready ? `Paperdesk looks on this device, then sends ${service} only the few passages that fit your question, not your whole library.` : `${can.why}, so you get the passages themselves. Nothing is sent.`}
      {can.ready && share === "passage" && " Your settings send only words you select, so only your highlights and notes are used."}
      {can.ready && away > 0 && ` ${awayLine(away, "are")}`}
    </p>}
    <Progress ask={ask} onRetry={() => void go(true)} />
    <Questions current={ask.asked} onOpen={open} />
  </>;
}

/** Looking, writing, what went wrong, and the result. */
function Progress({ ask, onRetry }: { ask: ReturnType<typeof useAsk>; onRetry(): void }) {
  const { busy, asked, problem, looked, of } = ask, service = useServiceName();
  return <>
    {busy && <AiWait onStop={ask.stop}>
      {!asked ? (of ? `Looking through ${of} ${of === 1 ? "item" : "items"}… ${looked} done` : "Looking through your library…")
        : asked.sent ? `Sending ${sentLine(asked.finding.passages)} to ${service}, not your whole library. Writing the answer…` : "Nearly there…"}
    </AiWait>}
    {problem && <AiProblem error={problem} onRetry={onRetry} />}
    <p className="sr" role="status">{!busy && asked ? (asked.answer ? "The answer is ready." : "The passages are ready.") : ""}</p>
    {asked && <Result asked={asked} done={!busy} />}
  </>;
}

/** The last ten, each with its answer. */
function Questions({ current, onOpen }: { current: Asked | null; onOpen(past: Past): void }) {
  const list = useLive(() => pastQuestions(), [], [] as Past[]);
  if (!list.length) return null;
  async function remove(past: Past) {
    await forget(past);
    toast("Question removed", false, { label: "Undo", run: () => void putBack(past) });
  }
  return (
    <details className="ask-past" open={!current}>
      <summary>Your last questions</summary>
      <ul>
        {list.map((p) => {
          const said = p.asked.compare ? `Compared: ${[...new Set(p.asked.finding.passages.map((x) => x.item))].join(" and ")}` : p.asked.q;
          return (
            <li key={p.id}>
              <button type="button" className="ask-old" dir="auto" onClick={() => onOpen(p)}>{said}</button>
              <button type="button" className="btn ghost icon" aria-label={`Remove “${said}”`} title="Remove" onClick={() => void remove(p)}><Icon name="x" /></button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function Compare({ ids }: { ids: string[] }) {
  const titles = useLive(() => docTitles(), [], null), can = useCanAsk(), service = useServiceName();
  const [a = "", b = ""] = ids, key = `compare:${a},${b}`, ask = useAsk(shown.get(key) ?? null);
  const first = titles?.find((d) => d.id === a), second = titles?.find((d) => d.id === b && d.id !== a);
  if (!titles) return <h1>Compare two items</h1>;
  if (!first) return <><h1>Compare two items</h1><p>That item isn’t in your library. <a href={hrefFor.library()}>Go to your library</a></p></>;
  const away = [first, second].filter((d) => d?.noAi).length;
  async function go(send: boolean) {
    const asked = await ask.run({ q: "", ids: [a, b], send });
    if (asked) shown.set(key, asked);
  }
  return <>
    <h1>Compare two items</h1>
    <p className="ask-pair" dir="auto"><b>{first.title || "Untitled"}</b></p>
    <label className="ask-with">and
      <select value={second?.id ?? ""} onChange={(e) => { location.replace(hrefFor.explore({ compare: `${a},${e.target.value}` })); }}>
        <option value="" disabled>Choose another item</option>
        {titles.filter((d) => d.id !== a).map((d) => <option key={d.id} value={d.id}>{d.title || "Untitled"}</option>)}
      </select>
    </label>
    {second && <>
      <div className="ask-do">
        <button type="button" className="btn primary" disabled={ask.busy} onClick={() => void go(can.ready && !away)}>{can.ready && !away ? "Where do they agree and differ?" : "See what they share"}</button>
      </div>
      {!ask.asked && !ask.busy && <p className="ask-small">
        {away ? `${away === 1 ? "One of them is" : "Both are"} kept away from AI, so nothing is sent.` : can.ready ? `Only a few short passages from each are sent to ${service}.` : `${can.why}, so you get passages from both. Nothing is sent.`}
      </p>}
      <Progress ask={ask} onRetry={() => void go(true)} />
    </>}
  </>;
}
