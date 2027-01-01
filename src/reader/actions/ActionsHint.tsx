// The small way in at the end of a check or a sitting: "What can I do with this?", only when the part just read has
// advice in it. Anywhere else it would be one more button that leads to nothing.
import { useMemo } from "react";
import { justRead } from "../passage";
import { useReader } from "../reader";
import { hasAdvice } from "./suggest";

/** The stretch from `start` to `end`; or about `words` words up to `at` (the end of the text when left out). */
export function ActionsHint({ start, end, at, words = 700 }: { start?: number; end?: number; at?: number; words?: number }) {
  const r = useReader(), { api } = r;
  const range = useMemo(() => {
    if (!api) return null;
    if (start !== undefined && end !== undefined) return { start, end };
    return justRead(r, Math.max(150, words), Math.max(0, (at ?? api.text().trimEnd().length) - 1));
  }, [api, start, end, at, words]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = useMemo(() => !!api && !!range && hasAdvice(api, range.start, range.end), [api, range]);
  if (!show || !r.can("actions")) return null;
  return <button type="button" className="rx-btn is-quiet ra-hinted" onClick={() => r.run("actions", { offset: range!.start, end: range!.end })}>What can I do with this?</button>;
}
