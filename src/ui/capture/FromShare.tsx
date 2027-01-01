// #/capture?from=share: something came from another app on the phone. Nothing is fetched or saved until a button is
// pressed, because any web page could open an address like this one.
import { useState } from "react";
import { hostOf, sharedThings, type Captured } from "../capture-logic";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { Says, Stages, useCapture } from "./Stages";
import { WAY, type Way } from "./ways";

/** The first lines of some words, for recognising them. */
const Words = ({ of }: { of: string }) => <p className="cap-words">{of.replace(/\s*\n\s*/g, "\n")}</p>;

export function FromShare({ params }: { params: URLSearchParams }) {
  const [{ link, words }] = useState(() => sharedThings(params));
  const [last, setLast] = useState<{ from: Captured; way: Way | null }>();
  const { stage, run, restart } = useCapture();
  const go = (from: Captured, way: Way | null) => { setLast({ from, way }); void run(from, way); };
  const it = link ?? words;

  if (stage.at !== "start") return <main className="wrap page capture"><Stages stage={stage} onRetry={last && (() => go(last.from, last.way))} onLeave={restart} /></main>;
  if (!it) {
    return (
      <main className="wrap page capture">
        <Says title="Nothing came with it" actions={<a className="btn primary" href={hrefFor.add()}><Icon name="plus" />Add something</a>}>
          <p className="lead">Share a link or some words from another app, and they appear here.</p>
        </Says>
      </main>
    );
  }
  return (
    <main className="wrap page capture">
      <h1>Save to Paperdesk</h1>
      <div className="card panel cap-thing">
        {it.title && <b>{it.title}</b>}
        {!link ? <Words of={it.html} /> : it.title ? <p className="muted">{hostOf(link.url)}</p> : <Words of={link.url.replace(/^https?:\/\/(www\.)?/, "")} />}
      </div>
      <div className="cap-choose">
        <button type="button" className="btn primary" onClick={() => go(it, "later")}><Icon name={WAY.later.icon} />{WAY.later.label}</button>
        <h2>Save and…</h2>
        {(["read", "listen", "sentence"] as const).map((way) => (
          <button key={way} type="button" className="btn" onClick={() => go(it, way)}><Icon name={WAY[way].icon} />{WAY[way].label}</button>
        ))}
        <button type="button" className="linkish" onClick={() => go(it, null)}>Look at it first</button>
        {link && words && <>
          <h2>These words came with it</h2>
          <Words of={words.html} />
          <button type="button" className="btn" onClick={() => go(words, "later")}><Icon name="quote" />Save only these words</button>
        </>}
      </div>
    </main>
  );
}
