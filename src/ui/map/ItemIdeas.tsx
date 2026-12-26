// On an item's own page: its ideas, what else in the library shares one, and the way to the map.
import { useState } from "react";
import { useAiSettings } from "../../lib/ai";
import { findIdeas, readMap } from "../../lib/conceptStore";
import type { Doc } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { AiProblem, AiWait, problemOf, type Problem } from "../AiTask";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { Also } from "./Also";
import { LinkedHere } from "./LinkedHere";
import "./also.css";

const MOST = 6;

export function ItemIdeas({ doc }: { doc: Doc }) {
  const found = useLive(async () => {
    const { graph, asked } = await readMap();
    return { ideas: (graph.byItem.get(doc.id) ?? []).flatMap((k) => graph.ideas.get(k) ?? []).sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name)).slice(0, MOST), asked: asked.has(doc.id) };
  }, [doc.id], null);
  const ai = useAiSettings(), [asking, setAsking] = useState<AbortController | null>(null), [problem, setProblem] = useState<Problem | null>(null);
  async function ask() {
    const stop = new AbortController();
    setAsking(stop); setProblem(null);
    try { if ((await findIdeas(doc.id, stop.signal)) === "skipped") toast("Read some of it first: only what you’ve read is sent."); }
    catch (e) { if (!stop.signal.aborted) setProblem(problemOf(e)); }
    setAsking(null);
  }
  const mayAsk = ai.enabled && ai.available && !doc.noAi && found && !found.asked;
  return (
    <>
      <section className="item-ideas" aria-labelledby="ideas-h">
        <h2 id="ideas-h">Ideas</h2>
        {found && found.ideas.length > 0 && <p className="idea-chips">{found.ideas.map((c) => <a key={c.key} className="chip" href={hrefFor.map({ c: c.key })} dir="auto">{c.name}</a>)}</p>}
        <p className="idea-acts">
          <a className="btn" href={hrefFor.map()}>Your ideas as a map</a>
          {asking ? <AiWait onStop={() => { asking.abort(); setAsking(null); }}>Looking for its ideas…</AiWait>
            : mayAsk && <button type="button" className="btn" onClick={() => void ask()}>Find its ideas with AI</button>}
        </p>
        {problem && <AiProblem error={problem} onRetry={() => void ask()} />}
        <LinkedHere kind="item" id={doc.id} />
      </section>
      <Also docId={doc.id} />
    </>
  );
}
