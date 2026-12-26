// Settings → Reading: whether Paperdesk may learn from how you read, and forgetting what it learned.
import { useState } from "react";
import type { LearnState } from "../../lib/learnState";
import { getKept, useLive } from "../deps";
import { messageFor } from "../errors";
import { Row, Switch } from "../settings/parts";
import { toast } from "../toast";

const lib = () => import("../../lib/learnState");

export function LearnSetting() {
  const [again, setAgain] = useState(0), [before, setBefore] = useState<LearnState | null>(null);
  const state = useLive<LearnState | null>(async () => { await getKept("", "learn", "state"); return (await lib()).learnState().catch(() => null); }, [again], null);
  const save = async (next: LearnState) => {
    try { await (await lib()).saveLearnState(next); setAgain((n) => n + 1); } catch (e) { toast(`Couldn’t save that. ${messageFor(e)}`, true); }
  };
  if (!state) return null;
  const forget = async () => { await save({ ...state, since: Date.now(), no: {}, offered: null }); setBefore(state); };
  return (
    <>
      <Row name="Learn from how I read" about="Notices what goes with reading well, such as following more with the sentence marked, and now and then suggests it. This all happens on your device.">
        <Switch name="Learn from how I read" on={state.on} onChange={(on) => void save({ ...state, on })} />
      </Row>
      <Row name="Forget what you learned" about="Starts afresh from today, and forgets what you said “No thanks” to. Your reading history stays.">
        {before ? <span role="status">Forgotten. <button type="button" className="btn" onClick={() => void save(before).then(() => setBefore(null))}>Undo</button></span>
          : <button type="button" className="btn" onClick={() => void forget()}>Forget</button>}
      </Row>
    </>
  );
}
