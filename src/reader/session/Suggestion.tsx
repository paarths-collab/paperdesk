// What was learned, at the end of a sitting: one sentence with its numbers and one button, at most once a week
// (lib/learnState.ts), and only for something that isn't on already.
import { useEffect, useState } from "react";
import { basis, findingText, type Finding } from "../../lib/learn";
import { actFor, noThanks, suggestion, type Act } from "../../lib/learnState";
import { getSettings, setSettings } from "../../lib/repo";
import { hrefFor, navigate } from "../../ui/router";
import { useReader } from "../reader";
import type { Sitting } from "./makeSitting";

export function Suggestion({ sitting }: { sitting: Sitting }) {
  const r = useReader(), [found, setFound] = useState<{ finding: Finding; act: Act } | null>(null), [said, setSaid] = useState("");
  useEffect(() => {
    let live = true;
    suggestion("end", r.settings).then((f) => { if (live) setFound(f); }, () => { /* another time */ });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!found) return null;
  const { finding, act } = found;
  const go = () => {
    if (act.change) {
      r.onSettings(act.change);
      // With a mood on, that only changed this visit, and "keep" means for good.
      if (r.visit) void getSettings().then((s) => { const own = actFor(finding, s)?.change; return own && setSettings(own); }).catch(() => r.toast("Couldn’t save that setting.", true));
      return setSaid("It’s on.");
    }
    sitting.close();
    // "Set a time": the sheet stays, and asks how long.
    if (act.open?.do === "session") return;
    r.setSheet(null);
    if (act.open?.preset) navigate(hrefFor.read(r.doc.id, act.open), { replace: true });
    else if (!r.run(act.open!.do as "listen")) r.toast("That can’t be opened for this item.");
  };
  return (
    <div className="sn-learned">
      {said ? <p role="status">{said}</p> : <>
        <p>{findingText(finding)}</p>
        <p className="rx-note">{basis(finding)}</p>
        <div className="sn-acts">
          <button type="button" className="rx-btn" onClick={go}>{act.label}</button>
          <button type="button" className="rx-btn is-quiet" onClick={() => void noThanks(finding.id).then(() => setSaid("All right. You won’t be asked about this for two months."))}>No thanks</button>
        </div>
      </>}
    </div>
  );
}
