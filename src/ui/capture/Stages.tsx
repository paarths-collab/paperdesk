// What the capture screens share: reading the page, the preview, and how it ended. Each has one main button.
import { useState, type ReactNode } from "react";
import type { Doc } from "../../lib/types";
import { DraftEditor, type Draft } from "../DraftEditor";
import { hostOf, type Captured } from "../capture-logic";
import { Icon } from "../icons";
import { otherLang } from "../common";
import { hrefFor, navigate } from "../router";
import { toast } from "../toast";
import { captureNow, prepare, whyNot, type Outcome } from "./save";
import { hrefIn, type Way } from "./ways";
import "./capture.css";

export type Stage =
  | { at: "start" }
  | { at: "working"; from: Captured; way: Way | null }
  | { at: "preview"; draft: Draft }
  | { at: "listen"; doc: Doc }
  | { at: "ended"; from: Captured; outcome: Outcome };

async function look(from: Captured): Promise<Draft | Outcome> {
  try {
    const { draft, known } = await prepare(from);
    return draft ?? { state: "known", doc: known };
  } catch (err) {
    return { state: "failed", why: whyNot(from, err) };
  }
}

/** Saves what was captured and goes on in the chosen way; without a way it shows the page first. */
export function useCapture() {
  const [stage, setStage] = useState<Stage>({ at: "start" });
  async function run(from: Captured, way: Way | null): Promise<Outcome | null> {
    setStage({ at: "working", from, way });
    const found = way ? await captureNow(from) : await look(from);
    if (!("state" in found)) { setStage({ at: "preview", draft: found }); return null; }
    if (found.state === "failed" || !way || way === "later") setStage({ at: "ended", from, outcome: found });
    // A browser stays silent until somebody has pressed something on the page: then one large button starts it.
    else if (way === "listen" && !navigator.userActivation?.hasBeenActive) setStage({ at: "listen", doc: found.doc });
    else {
      if (found.state === "known") toast("Already in your library");
      else if (found.state === "saved" && found.like) toast(found.like.said, true);
      navigate(hrefIn(way, found.doc.id), { replace: true });
    }
    return found;
  }
  return { stage, run, restart: () => setStage({ at: "start" }) };
}

/** A heading, a few words and what to do next. Said aloud by screen readers when it changes. */
export function Says({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="cap-says">
      <div role="status">
        <h1>{title}</h1>
        {children}
      </div>
      {actions && <div className="cap-actions">{actions}</div>}
    </div>
  );
}

/** Fewer words than this are rarely an article. */
const FEW = 40;
/** What else to say under "Saved" (here and in the extension's popup): it may be less than was hoped for. */
export function noteOn(doc: Doc, from: Captured): string {
  if (doc.previewOnly) return "Only a preview was visible: the site keeps the rest for subscribers.";
  if (from.part !== "selection" && !from.plain && doc.words < FEW) return `Only ${doc.words === 1 ? "one word was" : `${doc.words} words were`} found on this page. Open it to see if that is what you wanted.`;
  return "";
}

function Ended({ from, outcome, onRetry }: { from: Captured; outcome: Outcome; onRetry?(): void }) {
  if (outcome.state === "failed") {
    const link = from.part === "link";
    return (
      <Says title="That didn’t work" actions={<>
        {link && <a className="btn primary" href={from.url} target="_blank" rel="noopener noreferrer"><Icon name="external" />Open the page</a>}
        {onRetry && <button type="button" className="btn" onClick={onRetry}>Try again</button>}
        <a className={`btn${link ? "" : " primary"}`} href={hrefFor.add("paste")}><Icon name="copy" />Paste it instead</a>
      </>}>
        <p className="lead">{outcome.why}</p>
      </Says>
    );
  }
  const { doc, state } = outcome;
  return (
    <Says title={state === "saved" ? <><Icon name="check" className="ok" />Saved</> : "Already in your library"} actions={<>
      <a className="btn primary" href={hrefFor.read(doc.id)}><Icon name="book" />Read now</a>
      <a className="btn" href={hrefFor.read(doc.id, { do: "overview" })}>Quick overview</a>
      {outcome.like && <a className="btn" href={hrefFor.read(outcome.like.id)}>Open that one</a>}
      <a className="btn" href={hrefFor.library()}>Go to your library</a>
    </>}>
      <p className="lead">“<span lang={otherLang(doc.lang)}>{doc.title}</span>”</p>
      {state === "saved" && noteOn(doc, from) && <p className="warn-note">{noteOn(doc, from)}</p>}
      {outcome.like && <p className="warn-note">{outcome.like.said}</p>}
    </Says>
  );
}

/** Everything after the start: working, the preview, and the end. `onLeave`: the preview was thrown away. */
export function Stages({ stage, onRetry, onLeave }: { stage: Exclude<Stage, { at: "start" }>; onRetry?(): void; onLeave(): void }) {
  switch (stage.at) {
    case "working": {
      const what = stage.from.title || hostOf(stage.from.url);
      return <Says title={stage.way ? "Saving…" : "Reading the page…"}>{what && <p className="lead">{what}</p>}</Says>;
    }
    case "preview": return <><h1>Save to your library</h1><DraftEditor draft={stage.draft} onDiscard={onLeave} /></>;
    case "listen": return (
      <Says title="Ready to listen" actions={<>
        <button type="button" className="btn primary" onClick={() => navigate(hrefIn("listen", stage.doc.id), { replace: true })}><Icon name="headphones" />Start listening</button>
        <a className="btn" href={hrefFor.read(stage.doc.id)}>Read it instead</a>
      </>}>
        <p className="lead">“{stage.doc.title}” is in your library.</p>
      </Says>
    );
    case "ended": return <Ended from={stage.from} outcome={stage.outcome} onRetry={onRetry} />;
  }
}
