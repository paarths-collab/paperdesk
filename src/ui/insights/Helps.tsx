// "What helps you": what the sittings say when they say something, and until then what was chosen at the start and why.
import { useEffect, useState } from "react";
import type { Finding } from "../../lib/learn";
import type { Act, LearnState } from "../../lib/learnState";
import { reasonsFor } from "../../lib/profile";
import { hrefFor } from "../router";
import { Suggest } from "./Suggest";
import type { Data } from "./useData";

type Found = { state: LearnState; top: { finding: Finding; act: Act | null } | null };

export function Helps({ data }: { data: Data }) {
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const lib = await import("../../lib/learnState"), state = await lib.learnState(), all = await lib.learned(state);
      const finding = all.find((f) => !lib.refused(state, f.id, Date.now()));
      if (live) setFound({ state, top: finding ? { finding, act: lib.actFor(finding, data.settings) } : null });
    })().catch(() => { /* what was read is all still there; this part simply stays away */ });
    return () => { live = false; };
  }, [data]);
  if (!found) return null;
  const reasons = reasonsFor(data.settings, { needs: data.settings.needs, look: null, aids: {}, minutes: null });
  return (
    <section className="in-part" aria-labelledby="in-helps">
      <h2 id="in-helps">What helps you</h2>
      {!found.state.on ? <p className="in-say">Learning from how you read is off. <a href={hrefFor.settings("learning")}>Change it in Settings</a></p>
        : found.top ? <Suggest key={found.top.finding.id} finding={found.top.finding} act={found.top.act} docs={data.docs} settings={data.settings} />
        : <>
          {data.sessions.length > 0 && <>
            <p className="in-say">Nothing stands out yet.</p>
            <p className="muted">After a short session you’re asked how much you followed. When you have read some times with one way to read and some times without it, and one clearly goes better, it appears here.</p>
          </>}
          {reasons.length > 0 && <><h3>What you chose at the start</h3><ul className="in-reasons">{reasons.map((r) => <li key={r}>{r}</li>)}</ul></>}
        </>}
    </section>
  );
}
