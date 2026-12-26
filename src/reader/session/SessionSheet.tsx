// "How long have you got?", and what a session is doing while it runs.
import { useState } from "react";
import { short } from "../kit";
import { useReader } from "../reader";
import { Sheet, Tile } from "../sheet";
import { sectionAhead } from "./look";
import { RunActions } from "./Pill";
import { msOf } from "./record";
import { runSaid, type Run } from "./run";
import type { Sitting } from "./makeSitting";
import { Today } from "./Today";
import { many, quoted } from "./words";

const TIMES = [2, 5, 10, 25];
/** From here on there is something to look back on. */
const WORTH_ENDING_MS = 2 * 60_000;

export function StartSheet({ sitting }: { sitting: Sitting }) {
  const { api } = useReader();
  // Worked out once: the choice shouldn't change while someone is looking at it.
  const [part] = useState(() => (api ? sectionAhead(api, sitting.place(), sitting.speed()) : null));
  return (
    <Sheet id="session" title="How long have you got?" lead="We’ll find a good place to stop.">
      <div className="sn-times">
        {TIMES.map((m, i) => <button key={m} type="button" className="sn-time" data-first={!i || undefined} onClick={() => sitting.begin(m)}><b>{m}</b> minutes</button>)}
      </div>
      {part && (
        <Tile
          icon="flag" name={part.whole ? "To the end" : part.next ? "To the end of the next section" : "To the end of this section"}
          note={part.title ? `${quoted(short(part.title, 60))}, about ${many(part.minutes, "minute")}` : `About ${many(part.minutes, "minute")}`} onPick={() => sitting.begin(part.minutes, part.end)}
        />
      )}
      <Today />
      {msOf(sitting.stay) >= WORTH_ENDING_MS && <button type="button" className="rx-btn is-quiet sn-enough" onClick={() => sitting.finish()}>That’s enough for now</button>}
    </Sheet>
  );
}

export function RunningSheet({ run, sitting }: { run: Run; sitting: Sitting }) {
  const paused = run.phase === "paused";
  return (
    <Sheet id="session" title={runSaid(run)} lead={paused ? "The clock stands still until you go on." : run.phase === "over" ? "You read on past the time you chose." : "Only the time you read counts. Put it down and the clock waits."}>
      <div className="sn-acts"><RunActions run={run} sitting={sitting} className="rx-btn" /></div>
      <Today />
    </Sheet>
  );
}
