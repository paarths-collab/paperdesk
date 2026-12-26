// The end of a sitting: what was read, one question about it, and where the next time begins.
import { useId, useState } from "react";
import { ActionsHint } from "../actions/ActionsHint";
import { finishDate, ownPace } from "../../lib/habit";
import { WPM } from "../../lib/reading";
import { listSessions } from "../../lib/study";
import { useLive } from "../../lib/useLive";
import { short } from "../kit";
import { useReader } from "../reader";
import { Sheet } from "../sheet";
import { unitsOf } from "../units";
import type { Ending, Sitting } from "./makeSitting";
import { Suggestion } from "./Suggestion";
import { Today } from "./Today";
import { dayNamed, LEVELS, many, quoted, replyTo, sumUp } from "./words";

const FORTNIGHT_MS = 15 * 86_400_000;
/** With less than this to go, the minutes say more than a date. */
const SOON_MINUTES = 20;

/** "About 12 minutes left to read." or "At your pace you’d finish around 3 January." Nothing when there is too little to go by. */
function useOutlook({ left }: Ending, own: number): string {
  const { doc, attention } = useReader(), sessions = useLive(() => listSessions(Date.now() - FORTNIGHT_MS).catch(() => []), [], null);
  if (!left || !sessions) return "";
  const now = Date.now(), pace = own || attention?.pace() || ownPace(sessions, now), minutes = Math.round(left / (pace || WPM));
  if (minutes <= SOON_MINUTES) return minutes ? `About ${many(minutes, "minute")} left to read.` : "";
  // How fast this one gets read, not everything together.
  const end = finishDate(left, sessions.filter((s) => s.docId === doc.id), now, pace);
  return end ? `At your pace you’d finish ${dayNamed(end, now)}.` : "";
}

export function EndCard({ ending, sitting }: { ending: Ending; sitting: Sitting }) {
  const r = useReader(), { api, doc } = r, ask = useId(), [level, setLevel] = useState(0), outlook = useOutlook(ending, sitting.own);
  const next = api && ending.next && short(unitsOf(api).text(ending.next), 90), finished = !ending.next && !doc.done;
  const questions = r.can("check"), simpler = r.can("sentence"), telling = r.can("teach");
  const done = () => { sitting.close(); r.setSheet(null); };
  const answer = (n: number) => { setLevel(n); r.emit("understood", { level: n, own: true }); };
  /** Leaves for another part of the reader, or says so when that isn't there. */
  const go = (id: "sentence" | "check" | "teach", offset?: number) => { if (!r.run(id, { offset })) r.toast("That can’t be opened for this item."); };
  return (
    <Sheet
      id="session" title={ending.next ? "That’s it for now" : "You’ve reached the end"} lead={sumUp(ending)}
      footer={<>
        {questions && <button type="button" className="rx-btn sn-check" onClick={() => go("check")}>Check what you remember</button>}
        {finished ? <button type="button" className="rx-btn is-main" onClick={() => { r.run("done"); done(); }}>Mark as finished</button> : <button type="button" className="rx-btn is-main" onClick={done}>Done</button>}
      </>}
    >
      <div role="group" aria-labelledby={ask}>
        <h3 className="sn-ask" id={ask}>How much of it did you follow?</h3>
        <div className="sn-levels">{LEVELS.map((name, i) => <button key={name} type="button" aria-pressed={level === i + 1} onClick={() => answer(i + 1)}>{name}</button>)}</div>
      </div>
      <div className="sn-reply" role="status">
        {level > 0 && <p>{replyTo(level, simpler, questions)}</p>}
        {simpler && (level === 1 || level === 2) && <button type="button" className="rx-btn" onClick={() => go("sentence", ending.clear)}>One sentence at a time</button>}
        {telling && level >= 3 && <button type="button" className="rx-btn" onClick={() => go("teach")}>Explain it back</button>}
      </div>
      {next && <p className="sn-next">Next time you start at <span>{quoted(next)}</span></p>}
      {outlook && <p className="rx-note">{outlook}</p>}
      <ActionsHint at={ending.next?.[0]} words={ending.words} />
      <Today />
      <Suggestion sitting={sitting} />
    </Sheet>
  );
}
