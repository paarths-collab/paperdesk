// The last card of both windows: a calm end, and what can be done with it.
import { useState } from "react";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { useOther } from "./hooks";

export function End({ onLeave }: { onLeave(): void }) {
  const r = useReader(), check = useOther("check", "Questions aren’t available here."), [wasDone] = useState(r.doc.done);
  return (
    <div className="fw-end">
      <h2>That’s the end.</h2>
      {check.there && <button type="button" className="rx-btn is-main" onClick={() => check.ask()}>Check what you remember</button>}
      {!r.doc.done && <button type="button" className="rx-btn" onClick={() => r.run("done")}>Mark as finished</button>}
      {r.doc.done && !wasDone && <p className="fw-done"><Icon name="check" />Marked as finished</p>}
      <button type="button" className="rx-btn is-quiet" onClick={onLeave}>Back to the page</button>
    </div>
  );
}
