// "Important" passages, section by section: read together they are a summary in the person's own choice. With AI they
// can be written out as a few sentences; only these passages are sent, and the answer is kept with the item.
import { passageWords } from "../../lib/highlightWords";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DataOf } from "../../lib/aiTasks";
import { askOnce, readData, textKey } from "../../lib/once";
import { listKept } from "../../lib/study";
import type { Highlight, Kept } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { useAiHelp } from "../aiHelp";
import type { KitApi } from "../kit";
import { sectionHere } from "../passage";
import { useKitEvent, useReader } from "../reader";
import { Icon } from "../shared";
import { Items } from "./Item";
import { bySection } from "./list";

/** The kind of answer these are kept as. */
const KIND = "important-summary";
const NONE: Kept[] = [];
/** As many passages are simply all shown; with more, the section being read is open and the others can be opened. */
const FEW = 24;
/** One short passage has nothing to sum up. */
const ENOUGH = 200;
/** Most that is sent of one section's passages. */
const MOST = 40_000;

/** Where the section being read starts, looked at again whenever scrolling rests. */
function useHere(api: KitApi): number {
  const r = useReader(), [at, setAt] = useState(() => sectionHere(r)?.start ?? 0), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useKitEvent("move", () => { clearTimeout(timer.current); timer.current = setTimeout(() => { if (!api.isDestroyed()) setAt(sectionHere(r)?.start ?? 0); }, 600); });
  useEffect(() => () => clearTimeout(timer.current), []);
  return at;
}

export function Summaries({ api, list, at, draw }: { api: KitApi; list: Highlight[]; at(h: Highlight): number; draw(h: Highlight): ReactNode }) {
  const { doc } = useReader(), here = useHere(api), box = useRef<HTMLDivElement>(null);
  const kept = useLive(async () => listKept(doc.id, KIND).catch(() => NONE), [doc.id], NONE);
  const parts = bySection(list, api.sections(), at), all = list.length <= FEW;
  // Opened by hand or because it was being read. It stays open when reading goes on: nothing closes by itself.
  const [open, setOpen] = useState<Record<number, boolean>>({ [here]: true });
  useEffect(() => { setOpen((o) => (here in o ? o : { ...o, [here]: true })); }, [here]);
  useEffect(() => { box.current?.querySelector(".is-here")?.scrollIntoView?.({ block: "nearest" }); }, []);

  if (api.sections().length < 2) return <><Written title={doc.title} start={0} items={list} kept={kept} /><Items list={list} draw={draw} /></>;
  return (
    <div ref={box}>
      {parts.map(({ section: s, items }) => (
        <details key={s.start} className={`hl-part${s.start === here ? " is-here" : ""}`} open={open[s.start] ?? all} onToggle={(e) => { const is = e.currentTarget.open; setOpen((o) => ((o[s.start] ?? all) === is ? o : { ...o, [s.start]: is })); }}>
          <summary><span>{s.title}{s.start === here && <small>You’re here</small>}</span><span className="hl-n">{items.length}</span></summary>
          <Written title={s.title} start={s.start} items={items} kept={kept} />
          <Items list={items} draw={draw} />
        </details>
      ))}
    </div>
  );
}

/** The passages of one section written out as a short summary, once the person asks for it. */
function Written({ title, start, items, kept }: { title: string; start: number; items: Highlight[]; kept: Kept[] }) {
  const { doc } = useReader(), ai = useAiHelp(), task = useAiTask<DataOf<"digest">>(), [asked, setAsked] = useState("");
  const text = items.map(passageWords).join("\n\n").slice(0, MOST), key = `${start}-${textKey(text)}`;
  // The one for exactly these passages; else the latest, from before something else was marked.
  const row = kept.find((k) => k.key === key) ?? (task.state === "done" && asked === key ? { key, data: task.data, by: task.by } : kept.filter((k) => k.key.startsWith(`${start}-`)).sort((a, b) => b.updatedAt - a.updatedAt)[0]);
  const summary = row && readData("digest")(row.data)?.summary, older = !!summary && row.key !== key;
  const write = () => {
    setAsked(key);
    void task.run((signal) => askOnce("digest", { docId: doc.id, kind: KIND, key }, {
      prompt: "Write a short summary of this section, using only these passages. I marked them as important; they are in the order of the text.",
      context: ai.context({ text: "", passage: { text, section: title } }), signal,
    }));
  };
  return (
    <>
      {summary && <div className="hl-summary"><p>{summary}</p><AiBy by={row.by}>{older && "What you marked has changed since then."}</AiBy></div>}
      {task.state === "asking" ? <AiWait onStop={task.stop}>Writing it from your passages…</AiWait>
        : task.state === "failed" ? <AiProblem error={task.error} onRetry={write} />
          : ai.ready && (!summary || older) && (items.length > 1 || text.length > ENOUGH) && <button type="button" className="kit-btn hl-wide" onClick={write}><Icon name="sparkles" />{older ? "Write it again" : "Write it as a short summary"}</button>}
    </>
  );
}
