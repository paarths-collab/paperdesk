// What came of a question: the answer with its marks and the items it rests on, or, without AI, the passages
// themselves, item by item.
import { useId, useState, type ReactNode } from "react";
import { nameOf, type Found } from "../../lib/libraryAsk";
import { question } from "../../lib/retrieve";
import { fold } from "../../lib/search";
import { useServiceName } from "../../lib/service";
import { AiBy } from "../AiTask";
import { Answer } from "../Answer";
import { Icon } from "../icons";
import { navigate, hrefFor } from "../router";
import { toast } from "../toast";
import "../explore/explore.css";
import "./ask.css";
import { itemsOf, sentLine, awayLine, type Asked } from "./run";
import { hrefOf, saveAsNote } from "./save";

/** The words around the first place the question's words are, with them marked. */
function Words({ text, find }: { text: string; find: RegExp | null }) {
  const places = find ? [...fold(text).matchAll(find)].map((m) => [m.index, m.index + m[0].length]) : [];
  const first = places[0]?.[0] ?? 0;
  let a = Math.max(0, first - 70), b = Math.min(text.length, first + 210);
  if (a > 0) a = text.indexOf(" ", a) + 1 || a;
  if (b < text.length) b = Math.max(places[0]?.[1] ?? 0, text.lastIndexOf(" ", b)) || b;
  const out: ReactNode[] = [a > 0 && "… "];
  let at = a;
  for (const [x, y] of places) {
    if (x < at || y > b) continue;
    out.push(text.slice(at, x), <mark key={x}>{text.slice(x, y)}</mark>);
    at = y;
  }
  return <>{out}{text.slice(at, b)}{b < text.length && " …"}</>;
}

/** `level`: the heading each item gets, so that the headings of the page stay in order. */
export function Passages({ passages, find, level: Title = "h2" }: { passages: Found[]; find: RegExp | null; level?: "h2" | "h3" }) {
  return (
    <ul className="ask-items">
      {itemsOf(passages).map((item) => (
        <li key={item.key}>
          <Title className="xp-of" dir="auto"><Icon name={item.docId ? "book" : "note"} />{item.title}</Title>
          <ul className="xp-places">
            {item.passages.map((p, i) => (
              <li key={i}>
                <a className="xp-passage" href={hrefOf(p)}>
                  {(p.section || p.kind !== "text") && <small dir="auto">{[p.kind === "highlight" ? "Your highlight" : p.kind === "note" ? "Your note" : "", p.section].filter(Boolean).join(" · ")}</small>}
                  <span className="xp-text" dir="auto"><Words text={p.text} find={find} /></span>
                </a>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** "From 4 items", each a way to it. */
export function From({ passages }: { passages: Found[] }) {
  const list = itemsOf(passages), id = useId();
  return (
    <div className="ask-from">
      <p id={id}><b>From {list.length} {list.length === 1 ? "item" : "items"}</b></p>
      <ul aria-labelledby={id}>{list.map((i) => <li key={i.key}><a href={i.docId ? hrefFor.read(i.docId) : hrefFor.notes(i.noteId)} dir="auto">{i.title}</a></li>)}</ul>
    </div>
  );
}

export const sourcesFor = (passages: Found[]) => passages.map((p) => ({ text: p.text, title: nameOf(p), href: (place: [number, number]) => hrefOf(p, place) }));

/** `done`: false while the answer is still being written. */
export function Result({ asked, done }: { asked: Asked; done: boolean }) {
  const { finding, answer, compare } = asked, { passages } = finding, service = useServiceName();
  const [saving, setSaving] = useState(false);
  const { find, words } = question(compare ? compare.shared.join(" ") : asked.q, { also: asked.also });
  async function save() {
    setSaving(true);
    try {
      const id = await saveAsNote(asked);
      toast("Saved to Notes", false, { label: "Open", run: () => navigate(hrefFor.notes(id)) });
    } catch { toast("Couldn’t save the note. Try again.", true); setSaving(false); }
  }
  const nothing = !compare && !finding.strong;
  // "What have I read?" names nothing to look for: that says nothing about what is in the library.
  const vague = nothing && !passages.length && !words.length;
  return (
    <section className="ask-result" aria-label="What was found">
      {answer ? <Answer text={answer} sources={sourcesFor(passages)} done={done} /> : null}
      {answer && done && <AiBy by={asked.by}>{asked.cut && "It was cut short."}</AiBy>}
      {compare?.missing.length ? <p>{asked.marksOnly ? "Your settings send only words you select, and there is no highlight or note to compare in " : "There is nothing to compare in "}{compare.missing.map((t) => `“${t}”`).join(" or ")}.</p> : null}
      {compare && !answer && compare.shared.length > 0 && <p dir="auto">Both use these words a lot: <b>{compare.shared.join(", ")}</b>.</p>}
      {vague && <p><b>Say what it should be about.</b> For example, “What have I read about sleep?” Or look through your <a href={hrefFor.map()}>map of ideas</a> or <a href={hrefFor.insights()}>what you read lately</a>.</p>}
      {nothing && !vague && <p><b>{passages.length ? "Nothing in your library answers this." : "Nothing in your library mentions this."}</b>{passages.length ? " These are the nearest things." : " Try other words."}</p>}
      {asked.also.length > 0 && <p className="ask-small" dir="auto">Also looked for: {asked.also.join(", ")}.</p>}
      {answer ? <>
        <From passages={passages} />
        {asked.sent && <p className="ask-small">{sentLine(passages)} went to {service}, not your whole library.</p>}
        <details className="ask-sent"><summary>See the passages</summary><Passages passages={passages} find={find} /></details>
      </> : passages.length > 0 && !(asked.sent && !done) && <>
        {!nothing && !compare && <h2>Where you read about it</h2>}
        <Passages passages={passages} find={find} level={!nothing && !compare ? "h3" : "h2"} />
      </>}
      {asked.marksOnly && <p className="ask-small">Your settings send only words you select, so only your highlights and notes were used.</p>}
      {finding.away > 0 && <p className="ask-small">{awayLine(finding.away, "were")}</p>}
      {finding.held && <p className="ask-small">Of books and stories you haven’t finished, only what you’ve read was looked at.</p>}
      {done && passages.length > 0 && !nothing && <button type="button" className="btn" disabled={saving} onClick={() => void save()}><Icon name="note" />Save as a note</button>}
    </section>
  );
}
