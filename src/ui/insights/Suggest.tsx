// One suggestion, wherever it stands in the app's screens: what went together with reading better, the numbers
// behind it, one button to do it, and "No thanks".
import { useState } from "react";
import { basis, findingText, type Finding } from "../../lib/learn";
import type { Act } from "../../lib/learnState";
import type { Doc, Settings } from "../../lib/types";
import { underWay } from "../home/logic";
import { saveSettings } from "../common";
import { hrefFor } from "../router";

export function Suggest({ finding, act, docs, settings }: { finding: Finding; act: Act | null; docs: readonly Doc[]; settings: Settings }) {
  const [state, setState] = useState<"" | "done" | "no">("");
  // How it was before the button, for Undo: the settings handed in go on changing.
  const [before, setBefore] = useState<Pick<Settings, "modes" | "preset">>(settings);
  // What isn't a setting is done while reading, so it needs something to read.
  const item = act?.open ? underWay(docs)[0] : undefined;
  if (state === "no") return <p className="muted" role="status">All right. You won’t be asked about this for two months.</p>;
  const keep = async () => { setBefore({ modes: settings.modes, preset: settings.preset }); await saveSettings(act!.change!); setState("done"); };
  const back = async () => { await saveSettings(before); setState(""); };
  return (
    <div className="in-suggest">
      <p>{findingText(finding)}</p>
      <p className="muted">{basis(finding)}</p>
      {state === "done" ? <p role="status">It’s on. <button type="button" className="btn" onClick={() => void back()}>Undo</button></p> : (
        <p className="btns">
          {act?.change && <button type="button" className="btn primary" onClick={() => void keep()}>{act.label}</button>}
          {act?.open && item && <a className="btn primary" href={hrefFor.read(item.id, act.open)}>{act.label}<span className="sr">: “{item.title}”</span></a>}
          {!act && <span className="muted">It’s already on.</span>}
          {act && <button type="button" className="btn ghost" onClick={() => void import("../../lib/learnState").then((m) => m.noThanks(finding.id)).then(() => setState("no"))}>No thanks</button>}
        </p>
      )}
    </div>
  );
}
