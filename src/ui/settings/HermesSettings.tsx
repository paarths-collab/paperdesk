import { useEffect, useState } from "react";
import { hermesConfigured } from "../../lib/hermes";
import {
  clearHermesFeedback, forgetHermesMemory, hermesFeedbackSummary, hermesPreference, PROFILE_LIMIT,
  saveHermesMemory, useHermesMemory, type HermesMemory,
} from "../../lib/hermesMemory";
import type { Settings } from "../../lib/types";
import { useUserKey } from "../../lib/useLive";
import { messageFor } from "../errors";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { Choice, Row, Switch } from "./parts";
import "./hermes.css";

const PREFERENCES = [["auto", "Adapt to me"], ["card", "Flashcards"], ["action", "Actions"]] as const;

/** Settings mounts even the hidden tabs. Check the server only if the person opens this panel. */
export function HermesSettings({ settings }: { settings: Settings }) {
  const [open, setOpen] = useState(false), user = useUserKey();
  return (
    <details className="adv set-more set-hermes" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Hermes reading coach</summary>
      {open && <Coach key={user} ai={settings.ai} />}
    </details>
  );
}

function Coach({ ai }: { ai: Settings["ai"] }) {
  const memory = useHermesMemory(), [checking, retry] = useState(0);
  const [status, setStatus] = useState<"checking" | "ready" | "missing" | "failed">("checking");
  const [draft, setDraft] = useState<string | null>(null), [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!ai.enabled) return;
    let live = true;
    setStatus("checking");
    void hermesConfigured().then((ok) => { if (live) setStatus(ok ? "ready" : "missing"); },
      () => { if (live) setStatus("failed"); });
    return () => { live = false; };
  }, [ai.enabled, checking]);

  const change = async (write: Promise<void>, after?: () => void) => {
    try { await write; after?.(); } catch (e) { toast(`Couldn’t save that. ${messageFor(e)}`, true); }
  };
  const save = (patch: Partial<Omit<HermesMemory, "feedback">>) => void change(saveHermesMemory(patch));
  const ready = ai.enabled && status === "ready", selected = ai.share === "passage";
  const learned = hermesFeedbackSummary(memory), next = hermesPreference(memory);
  const hasMemory = memory.enabled || memory.profile || memory.preference !== "auto" || learned;
  const reset = () => void change(forgetHermesMemory(), () => { setDraft(null); setConfirm(false); toast("Forgot Hermes on this device"); });

  return (
    <>
      <Row name="Use Hermes" about="Your personal Hermes server and its model provider can receive a passage, your goal, profile, format preference and a summary of your ratings. Preview one request or separately allow automatic coaching for the current visit in Reading guide → Coach.">
        {(ready || memory.enabled) && <Switch name="Use Hermes" on={memory.enabled} onChange={(enabled) => save({ enabled })} />}
      </Row>
      {!ai.enabled ? <p className="muted">Hermes is paused. Turn on <a href={hrefFor.settings("ai")}>Use AI</a> first.</p>
        : status === "checking" ? <p role="status">Checking your Paperdesk server…</p>
        : !ready ? <div className="set-hermes-setup">
          {status === "failed" ? <p role="status">Couldn’t check your Paperdesk server.</p> :
            <p role="status">Set up a separate Hermes gateway for one person with tools turned off. Set <code>HERMES_BASE_URL</code> ending in <code>/v1</code> and <code>HERMES_API_KEY</code> on the Paperdesk server, then restart it.</p>}
          <button type="button" className="btn" onClick={() => retry((n) => n + 1)}>Check again</button>
        </div> : <p className="muted">Use a private gateway with tools turned off. {selected
          ? <>With <a href={hrefFor.settings("privacy")}>My selection</a>, select words and choose Hermes from the ⋯ menu. Section offers are paused.</>
          : <>Open Reading guide → Coach for up to three Quick requests this visit. To preview one request, select words and open the ⋯ menu.</>}</p>}
      {memory.enabled && ready && !selected && (
        <Row name="Offer Hermes after sections" about="Show a quiet invitation at a natural break. The invitation itself sends nothing to Hermes.">
          <Switch name="Offer Hermes after sections" on={memory.prompts} onChange={(prompts) => save({ prompts })} />
        </Row>
      )}
      {hasMemory && <>
        <Row col name="What should Hermes suggest?" about="Adapt to me uses your recent ratings and varies the suggestions. You can choose a preference yourself.">
          <Choice name="Hermes preference" value={memory.preference} options={PREFERENCES} onPick={(preference) => save({ preference })} />
        </Row>
        <Row col name="Your learning profile" about="Describe what you want to practise and what makes an example useful. Leave out private details.">
          <div className="f-control">
            <textarea rows={3} maxLength={PROFILE_LIMIT} aria-label="Your learning profile" value={draft ?? memory.profile}
              onChange={(e) => setDraft(e.target.value)} placeholder="I learn by coding. Give me one small exercise I can try today." />
            {draft !== null && <div className="btns">
              <button type="button" className="btn primary" onClick={() => void change(saveHermesMemory({ profile: draft }), () => { setDraft(null); toast("Learning profile saved"); })}>Save profile</button>
              <button type="button" className="btn" onClick={() => setDraft(null)}>Cancel</button>
            </div>}
          </div>
        </Row>
        <Row col name="What Hermes learned" about="Paperdesk keeps up to 12 recent ratings in this browser. They inform your requests, including automatic coaching when you allow it.">
          <div>
            <p>{learned || "No ratings yet."} {next === "action" ? "Prefer an action next." : next === "card" ? "Prefer a flashcard next." : ""}</p>
            {learned && <button type="button" className="btn" onClick={() => void change(clearHermesFeedback())}>Clear ratings</button>}
          </div>
        </Row>
        <Row col name="Forget Hermes on this device" about="Turning Hermes off clears pending follow-ups. Forgetting also erases this profile, preference and ratings. Saved cards and actions stay. To remove data already sent, use your Hermes server and model provider’s controls.">
          {confirm ? <div className="btns">
            <button type="button" className="btn" onClick={reset}>Turn off and forget</button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>Keep memory</button>
          </div> : <button type="button" className="btn" onClick={() => setConfirm(true)}>Forget Hermes</button>}
        </Row>
      </>}
    </>
  );
}
