// "I can't picture this": a passage, or the part being read, as a drawing. With AI it shows how the ideas hang
// together; without, the title of the part with its own most telling sentences around it.
import { useEffect, useMemo, useRef, useState } from "react";
import { AiError } from "../../lib/ai";
import { askOnce, known, readData } from "../../lib/once";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import type { AiHelp } from "../aiHelp";
import type { KitApi } from "../kit";
import { linesOf } from "../lines";
import { sectionHere, type Here } from "../passage";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Seg, Sheet } from "../sheet";
import { unitsOf } from "../units";
import type { Moment } from "./about";
import { arrange, type Drawing } from "./arrange";
import { PASSAGE_MAX, SOON, visualAsk, visualSpot } from "./ask";
import { WithoutAi } from "./bits";
import { Diagram } from "./Diagram";
import { outline } from "./outline";

/** The part being read, up to where they are. Null when that is hardly more than the passage itself. */
function partOf(api: KitApi, moment: Moment): Here | null {
  const s = sectionHere({ api, attention: null }, moment.passage.start);
  if (!s) return null;
  const end = Math.min(s.end, Math.max(moment.upTo, moment.passage.end)), start = Math.max(s.start, end - PASSAGE_MAX), { text } = linesOf(api, [[start, end]], false);
  return text.trim().length > moment.passage.text.length * 1.2 ? { start, end, text: text.trim(), section: s.el ? s.title : "" } : null;
}

type What = "passage" | "part";
export function Visual({ moment, ai, now, onLeave }: { moment: Moment; ai: AiHelp; /** They already said “Draw it for me.” */ now: boolean; onLeave(): void }) {
  const { api, doc } = useReader(), task = useAiTask<Drawing>(), [looked, setLooked] = useState<Here | null>(null);
  /** The drawing that was there before “Draw it again”: it comes back when that fails or is stopped. */
  const earlier = useRef<{ data: Drawing; by: string } | null>(null);
  /** Until when it may start by itself: “Draw it for me” was the request, unless only words they picked may be sent and these weren't. */
  const until = useRef(now && (moment.picked || ai.mayReadAlong) ? Date.now() + SOON : 0);
  const part = useMemo(() => partOf(api!, moment), [api, moment]);
  // Only words someone picked may be sent: then a whole part can still be outlined, but not drawn by the AI.
  const wholeToo = part && (ai.mayReadAlong || !ai.ready);
  const { lang } = unitsOf(api!), sketchOf = (p: Here | null) => p && outline(p.section || doc.title, p.text, lang);
  const [chosen, setChosen] = useState<What>(() => (!ai.ready && !sketchOf(moment.passage) && sketchOf(part) ? "part" : "passage"));
  const what = wholeToo ? chosen : "passage", here = what === "part" && part ? part : moment.passage;
  /** The text's own sentences as a drawing, for when the AI can't draw one. */
  const plain = !ai.ready || task.state === "failed", sketch = useMemo(() => (plain ? sketchOf(here) : null), [plain, here, lang, doc.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const draw = (fresh = false) => {
    if (task.state === "done") earlier.current = task;
    void task.run(async (signal) => {
      const spot = visualSpot(doc.id, here), ask = { ...visualAsk(ai, here, moment.upTo, what === "part"), signal };
      let out = await askOnce("visual", spot, ask, fresh);
      // A kept drawing without a single box is no answer: ask once more.
      if (!arrange(out.data) && out.kept) out = await askOnce("visual", spot, ask, true);
      if (!arrange(out.data)) throw new AiError("server", "The AI found nothing to draw here. Try again, or pick a longer passage.");
      return out;
    });
  };
  useEffect(() => {
    let live = true;
    task.reset(); setLooked(null); earlier.current = null;
    void known({ ...visualSpot(doc.id, here), kind: "visual" }, readData("visual")).catch(() => undefined).then((old) => {
      if (!live) return;
      setLooked(here);
      if (old && arrange(old.data)) task.set(old.data, old.by);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);
  useEffect(() => {
    if (looked !== here || !ai.ready) return;
    const go = task.state === "idle" && Date.now() < until.current;
    until.current = 0;
    if (go) draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looked, ai.ready]);

  const stop = () => (earlier.current ? task.set(earlier.current.data, earlier.current.by) : task.stop());

  const name = what === "part" ? "part" : moment.picked ? "passage" : "paragraph", from = `“${doc.title}”`;
  const drawn = ({ data, by }: { data: Drawing; by: string }) => (
    <>
      <Diagram key={what} drawing={data} credit={`Drawn by AI from ${from}. It can be wrong.`} lang={doc.lang}>
        {ai.ready && <button type="button" onClick={() => draw(true)}><Icon name="sparkles" />Draw it again</button>}
      </Diagram>
      <AiBy by={by} />
    </>
  );
  const sketched = sketch
    ? <Diagram key={`own ${what}`} drawing={sketch} credit={`From ${from}, in its own words.`} lang={doc.lang} />
    : <p className="rescue-say">There’s too little here to draw.{what === "passage" && wholeToo ? " Try the whole part." : ""}</p>;
  return (
    <Sheet id="visual" title="As a picture" lead={<span className="rescue-about">{what === "part" ? here.section || doc.title : `“${here.text.slice(0, 200)}”`}</span>} className={`rescue is-wide ${ai.ready ? "is-steady" : ""}`} onClose={onLeave}>
      {wholeToo && <Seg<What> name="What to draw" value={what} options={[["passage", moment.picked ? "This passage" : "This paragraph"], ["part", "This part so far"]]} onPick={(v) => { until.current = 0; setChosen(v); }} />}
      <div className="rescue-picture" aria-busy={task.state === "asking"}>
        {task.state === "asking" && <AiWait onStop={stop}>Drawing it. This takes a few seconds…</AiWait>}
        {task.state === "done" && drawn(task)}
        {task.state === "failed" && (
          <>
            <AiProblem error={task.error} onRetry={() => draw(!!earlier.current)} />
            {earlier.current ? drawn(earlier.current) : sketch && <><p className="rescue-say">Until then, here are the main sentences of the text itself.</p>{sketched}</>}
          </>
        )}
        {task.state === "idle" && looked === here && (ai.ready ? (
          <>
            <button type="button" className="rx-btn is-main" onClick={() => draw()}><Icon name="sparkles" />Draw this {name}</button>
            {!ai.mayReadAlong && <p className="rx-note">Only this {name} is sent.</p>}
          </>
        ) : <>{sketched}<WithoutAi ai={ai} adds="Paperdesk can also draw how the ideas hang together" /></>)}
      </div>
      <p className="rescue-heard" role="status">{task.state === "done" ? "The drawing is ready." : ""}</p>
    </Sheet>
  );
}
