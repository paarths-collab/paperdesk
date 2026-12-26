// Nothing found: says so, and offers one or two searches that do find something.
import { useEffect, useState } from "react";
import { findHints, type Hint } from "../../lib/find";
import { readQuery, tooShort } from "../../lib/find/match";
import { hrefFor } from "../router";
import { isScoped, linkTo, type View } from "./address";
import { questionOf } from "./useResults";

const SAY: Record<Hint["why"], string> = { spelling: "Did you mean", quotes: "Without the quotation marks:", everywhere: "In your whole library:", fewer: "Try fewer words:" };

/** `empty`: there are no items at all, so other words wouldn't help. */
export function Nothing({ view, address, empty }: { view: View; address: string; empty: boolean }) {
  const [found, setFound] = useState<{ address: string; hints: Hint[] } | null>(null);
  useEffect(() => {
    if (!view.q) return;
    const stop = new AbortController();
    findHints(questionOf(view, 1), stop.signal).then((hints) => setFound({ address, hints }), () => { if (!stop.signal.aborted) setFound({ address, hints: [] }); });
    return () => stop.abort();
  }, [address]); // eslint-disable-line react-hooks/exhaustive-deps
  const hints = found?.address === address ? found.hints : null;
  if (!view.q) return <div className="xp-nothing"><h2 tabIndex={-1}>Nothing here yet</h2></div>;
  if (tooShort(readQuery(view.q))) return <div className="xp-nothing"><h2 tabIndex={-1}>Nothing starts with “{view.q}”</h2><p>Type one more letter to look inside your items too.</p></div>;
  return (
    <div className="xp-nothing">
      <h2 tabIndex={-1}>Nothing found for “{view.q}”</h2>
      {hints && hints.length > 0 && (
        <ul>
          {(Object.keys(SAY) as Hint["why"][]).filter((why) => hints.some((h) => h.why === why)).map((why) => (
            <li key={why}><span>{SAY[why]}</span>{hints.filter((h) => h.why === why).map(({ q }) => (
              <a key={q} className="chip" data-hit dir="auto" href={linkTo(why === "everywhere" ? { q } : { ...view, q })}>{q}</a>
            ))}</li>
          ))}
        </ul>
      )}
      {empty ? <p>You haven’t saved anything to read yet. <a data-hit href={hrefFor.add()}>Add something</a></p>
        : hints?.length === 0 && <p>Check the spelling, or try one word.{isScoped(view.scope) && <> Or <a data-hit href={linkTo({ q: view.q })}>look everywhere</a>.</>}</p>}
    </div>
  );
}
