import { useMemo } from "react";
import { connectionsFor, usable } from "../../lib/readingPlan";
import { dayStart, isDue } from "../../lib/recall";
import { listDocs } from "../../lib/repo";
import { listCards } from "../../lib/study";
import { useLive } from "../../lib/useLive";
import { hrefFor } from "../../ui/router";
import { justRead } from "../passage";
import { useReader } from "../reader";

/** Mounted only on the open Focus page. No model, index rebuild or full book loads. */
export function Connections() {
  const reader = useReader(), { doc } = reader;
  const passage = useMemo(() => usable(doc) ? justRead(reader, 160)?.text ?? "" : "", [reader.api, doc.id, doc.noAi]);
  const related = useLive(async () => {
    if (!usable(doc)) return null;
    try {
      const [docs, cards] = await Promise.all([listDocs(), listCards(doc.id)]);
      const source = docs.find((d) => d.id === doc.id);
      return source && usable(source) ? connectionsFor({ ...source, goal: doc.goal ?? source.goal }, docs, cards, Date.now(), passage) : null;
    } catch { return null; }
  }, [doc.id, doc.goal, doc.noAi, passage], null);
  if (!related) return null;
  const { previous, next } = related, now = Date.now();
  const missed = related.missed.filter((c) => isDue(c, now) || c.last < dayStart(now));
  if (!previous && !next && !missed.length) return null;
  return (
    <section className="rx-group" aria-label="Connections in your library">
      <h3>Connections in your library</h3>
      {previous && <a className="rx-row" href={previous.place ? hrefFor.passage(previous.doc.id, previous.place) : hrefFor.read(previous.doc.id)}>
        <span className="rx-words"><b>Revisit <bdi>{previous.doc.title}</bdi></b><small>{previous.reason}</small></span>
      </a>}
      {next && <a className="rx-row" href={hrefFor.read(next.doc.id, { do: "learning" })}>
        <span className="rx-words"><b>Read next · <bdi>{next.doc.title}</bdi></b><small>{next.reason}</small></span>
      </a>}
      {!!missed.length && <a className="rx-row" href={hrefFor.practice({ ids: missed.map((c) => c.id).join(",") })}>
        <span className="rx-words"><b>Review {missed.length} missed {missed.length === 1 ? "question" : "questions"}</b><small>From this item in the past week</small></span>
      </a>}
    </section>
  );
}
