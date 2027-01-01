import { useEffect, useRef, useState } from "react";
import { askHermes, coachMemory, studySignals } from "../../lib/hermes";
import type { HermesInput, HermesSuggestion } from "../../lib/hermesContract";
import { coachDetails, usePatterns } from "../../lib/hermesLearning";
import { type HermesMemory } from "../../lib/hermesMemory";
import { useLive } from "../../lib/useLive";
import { hrefFor } from "../../ui/router";
import { useReader } from "../reader";
import { Group, Seg, Sheet, Toggle } from "../sheet";
import type { Passage } from "./HermesCoach";
import { Suggestion } from "./Suggestion";

const OPTIONS = [["auto", "Let Hermes pick"], ["card", "Flashcard"], ["action", "Action"]] as const;

export function Preview({ passage, memory }: { passage: Passage; memory: HermesMemory }) {
  const { doc, settings } = useReader();
  const [personal, personalize] = useState(settings.ai.share !== "passage");
  const goal = personal ? (doc.goal ?? "").slice(0, 300) : "";
  const [question, focus] = useState(""), [counts, include] = useState(false);
  const [choice, choose] = useState<HermesInput["preferred"] | null>(null);
  const [busy, setBusy] = useState(false), [error, fail] = useState("");
  const [result, setResult] = useState<HermesSuggestion | null>(null), request = useRef<AbortController | null>(null);
  const signals = useLive(() => studySignals(doc.id).catch(() => ""), [doc.id], "");
  const patterns = usePatterns(memory, doc.id);
  const details = coachDetails(memory, patterns);
  const preferred = choice ?? (personal ? details.preferred : "auto");
  const includeCounts = !!signals && counts;
  const profile = details.memory;
  const context = coachMemory(personal ? profile : "", includeCounts ? signals : "");
  const stop = () => { request.current?.abort(); request.current = null; setBusy(false); };
  useEffect(() => () => { request.current?.abort(); }, []);
  useEffect(() => {
    // Never show the answer to a superseded preview.
    if (request.current) { stop(); fail("Your reading details changed. Check the preview and ask again."); }
  }, [goal, context, preferred, passage]);

  const ask = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    fail(""); setBusy(true);
    const input: HermesInput = { goal, question, memory: context, preferred, passage: passage.words };
    try {
      const reply = await askHermes(doc, { selected: passage.selected, personal, counts: includeCounts }, input, controller.signal);
      if (controller.signal.aborted) return;
      if (reply.kind === "none") fail("Hermes didn’t find a useful suggestion here. Try a different focus or passage.");
      else setResult(reply);
    } catch (e) {
      if (!controller.signal.aborted) fail((e as Error).message);
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  };
  if (result) return <Suggestion result={result} passage={passage} back={(kind) => { setResult(null); choose(kind ?? null); }} />;

  return (
    <Sheet id="hermes" title="Ask Hermes" className="hc"
      lead="Get one suggestion for what to remember or try."
      footer={busy
        ? <><span role="status">Reading the passage…</span><button type="button" className="rx-btn" onClick={stop}>Stop</button></>
        : <button type="button" className="rx-btn is-main" onClick={ask}>Ask Hermes</button>}>
      <blockquote tabIndex={0} dir="auto">{passage.words}</blockquote>
      {passage.clipped && <p className="rx-note">Only the first 4,000 characters are included.</p>}
      {goal && <p className="hc-goal"><b>Reading goal</b> {goal}</p>}
      <fieldset disabled={busy}>
        <label className="hc-label">{goal ? "Anything to focus on?" : "What are you reading for?"}
          <textarea className="rx-field" rows={2} maxLength={300} value={question} onChange={(e) => focus(e.target.value)}
            placeholder="Optional, e.g. I want to apply this in my next meeting." />
        </label>
        <Group title="What would help here?">
          <Seg name="Suggestion" value={preferred} options={OPTIONS} onPick={choose} />
          {choice === null && memory.preference === "auto" && preferred !== "auto" &&
            <p className="rx-note">Based on your coaching preferences. Change it any time.</p>}
        </Group>
        {(doc.goal || profile) && <Toggle name="Include personal details" about="Your goal, profile, feedback and any approved patterns." on={personal} onChange={personalize} />}
        {personal && profile && <details><summary>Personal summary to send</summary><p dir="auto">{profile}</p></details>}
        {signals && <Toggle name="Include my progress on this item" about={signals} on={counts} onChange={include} />}
      </fieldset>
      <p className="rx-note">Asking sends this preview to your Hermes server and its model provider. It uses one quick request. <a href={hrefFor.settings("learning")}>Manage memory</a></p>
      {error && <p className="rx-error" role="alert">{error}</p>}
    </Sheet>
  );
}
