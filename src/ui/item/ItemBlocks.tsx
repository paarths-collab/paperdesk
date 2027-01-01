// What an item's page brings together beside its details, highlights and notepad: where you are, what you wanted from
// it, what it has said so far, what you are remembering and doing, and your sittings. A block is there only when it has
// something in it, so the page stays as short as it was for someone who uses none of this.
import { useState } from "react";
import { digestsMarkdown, type Digest } from "../../lib/digest";
import { finishDate, ownPace } from "../../lib/habit";
import { canonColor } from "../../lib/palette";
import { labelOf, type Meanings } from "../../lib/meanings";
import { inMinutes } from "../../lib/reading";
import { cardStage } from "../../lib/recall";
import type { Doc, Highlight } from "../../lib/types";
import { dayNamed, LEVELS, many } from "../../reader/session/words";
import { Icon } from "../icons";
import { minutesToGo } from "../home/logic";
import { statusOf } from "../library-logic";
import { hrefFor } from "../router";
import { toast } from "../toast";
import type { Item } from "./useItem";
import "./item.css";

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const MONTH_MS = 30 * 86_400_000;

/** "About 12 min left", at their own pace once that is known. */
export function leftLabel(doc: Doc, { all }: Item): string {
  const own = ownPace(all.filter((s) => s.end > Date.now() - MONTH_MS), Date.now());
  return `About ${inMinutes(minutesToGo(doc, own))} left${own ? " at your pace" : ""}`;
}

/** Under the progress: when they would finish, when they last read, and the other ways to go on. */
export function WhereYouAre({ doc, item }: { doc: Doc; item: Item }) {
  const now = Date.now(), finished = statusOf(doc) === "finished";
  const own = ownPace(item.all.filter((s) => s.end > now - MONTH_MS), now);
  const end = finished ? null : finishDate(Math.round(doc.words * (1 - Math.min(1, doc.progress))), item.sessions, now, own);
  const last = Math.max(0, ...item.sessions.map((s) => s.end));
  return (
    <>
      {(end || last > 0) && <p className="it-when">{end && <span>At this rate you’d finish {dayNamed(end, now)}.</span>}{last > 0 && <span>Last read {day(last)}.</span>}</p>}
      <p className="it-ways">
        <a href={hrefFor.read(doc.id, { do: "overview" })}><Icon name="bulb" />What is this about?</a>
        <a href={hrefFor.read(doc.id, { do: "listen" })}><Icon name="headphones" />Listen</a>
        <a href={hrefFor.read(doc.id, { do: "podcast" })}><Icon name="podcast" />Two people talk about it</a>
        <a href={hrefFor.read(doc.id, { do: "sentence" })}><Icon name="sentence" />One sentence at a time</a>
      </p>
    </>
  );
}

/** What they wanted from it, quietly at the top. */
export function Aim({ doc }: { doc: Doc }) {
  return doc.goal ? <p className="it-aim">You’re reading this for: <q>{doc.goal}</q></p> : null;
}

/** "Important 3 · Confusing 1": what was marked, by what each colour means. */
export function ByMeaning({ marks, meanings }: { marks: Highlight[]; meanings?: Meanings }) {
  const counts = new Map<string, number>();
  for (const h of marks) counts.set(canonColor(h.color), (counts.get(canonColor(h.color)) ?? 0) + 1);
  if (!counts.size) return null;
  return (
    <ul className="it-counts" aria-label="What you marked, by meaning">
      {[...counts].sort((a, b) => b[1] - a[1]).map(([color, n]) => <li key={color}><i style={{ background: `var(--sw-${color})` }} aria-hidden="true" />{labelOf(color, meanings)} <b>{n}</b></li>)}
    </ul>
  );
}

export function Blocks({ doc, item }: { doc: Doc; item: Item }) {
  const { digests, cards, tasks, sessions } = item;
  const open = tasks.filter((t) => !t.done), ms = sessions.reduce((t, s) => t + s.ms, 0);
  const told = sessions.filter((s) => s.understood > 0), followed = told.length ? LEVELS[Math.round(told.reduce((t, s) => t + s.understood, 0) / told.length) - 1] : "";
  const stages = { remembered: 0, learning: 0, new: 0 };
  for (const c of cards) if (!c.suspended) stages[cardStage(c)]++;
  return (
    <>
      {digests.length > 0 && <Summary doc={doc} digests={digests} />}
      {cards.length > 0 && (
        <section className="card d-box" aria-labelledby="it-remember">
          <h2 id="it-remember">Remember</h2>
          <p className="it-stages">{([["remembered", "known"], ["learning", "being learnt"], ["new", "new"]] as const).filter(([k]) => stages[k] > 0).map(([k, word]) => <span key={k}><b>{stages[k]}</b> {word}</span>)}</p>
          <a className="btn" href={hrefFor.practice({ doc: doc.id })}><Icon name="cards" />Practise these</a>
        </section>
      )}
      {open.length > 0 && (
        <section className="card d-box" aria-labelledby="it-do">
          <h2 id="it-do">Actions</h2>
          <ul className="it-list">{open.slice(0, 5).map((t) => <li key={t.id}>{t.text}</li>)}</ul>
          <a className="btn" href={hrefFor.actions()}><Icon name="task" />{open.length > 5 ? `All ${open.length} in Actions` : "Open Actions"}</a>
        </section>
      )}
      {ms >= 60_000 && (
        <details className="card it-fold">
          <summary><h2>Your sittings</h2><span>{inMinutes(Math.round(ms / 60_000))}</span></summary>
          <p>{many(sessions.length, "sitting")}, {inMinutes(Math.round(ms / 60_000))} in all.{followed && ` How much you followed: ${followed.toLowerCase()}, on the whole.`}</p>
          <p><a href={hrefFor.insights()}>All your reading</a></p>
        </details>
      )}
    </>
  );
}

/** The digests in order: a summary of the item that grows as it is read. */
function Summary({ doc, digests }: { doc: Doc; digests: Digest[] }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(digestsMarkdown(doc.title, digests)).then(() => { setCopied(true); toast("Copied"); }, () => toast("Couldn’t copy it", true));
  return (
    <details className="card it-fold">
      <summary><h2>Summary, part by part</h2><span>{many(digests.length, "part")}</span></summary>
      <ol className="it-parts" lang={doc.lang}>
        {digests.map((d, i) => (
          <li key={d.start}>
            <h3><a href={hrefFor.passage(doc.id, { offset: d.start, snippet: "" })}>{d.title || `Part ${i + 1}`}</a></h3>
            <p>{d.summary}</p>
            <ul>{d.points.map((p) => <li key={p.text}>{p.text}</li>)}</ul>
          </li>
        ))}
      </ol>
      <p className="muted">Written by AI ({[...new Set(digests.map((d) => d.by))].join(", ")}).</p>
      <button type="button" className="btn" onClick={() => void copy()}><Icon name="copy" />{copied ? "Copied" : "Copy as Markdown"}</button>
    </details>
  );
}
