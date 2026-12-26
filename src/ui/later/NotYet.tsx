// An item whose text isn't here yet: it is got as the item is opened. Where that can't be done, the ways out are
// the original page, pasting the text, and for papers the PDF.
import { useEffect, useRef, useState } from "react";
import { WAITING, PAPER } from "../../lib/bring/lists/store";
import type { Mark, Paper } from "../../lib/bring/lists/types";
import { textToResult } from "../../lib/extract/paste";
import { fillIn, getText } from "../../lib/later";
import { getKept } from "../../lib/study";
import { useLive } from "../../lib/useLive";
import type { Doc } from "../../lib/types";
import { messageFor } from "../errors";
import { wayBack } from "../router";
import "./later.css";

export function NotYet({ doc }: { doc: Doc }) {
  const paper = useLive<Paper | null>(async () => (await getKept<Paper>(doc.id, PAPER))?.data ?? null, [doc.id], null);
  const waiting = useLive<Mark[]>(async () => (await getKept<Mark[]>(doc.id, WAITING))?.data ?? [], [doc.id], []);
  const [busy, setBusy] = useState(true);
  const [why, setWhy] = useState("");
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const tried = useRef("");

  const attempt = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setWhy("");
    // Once it is in, this screen gives way to the reader.
    try { await job(); } catch (e) { setWhy(messageFor(e)); setBusy(false); }
  };
  useEffect(() => {
    if (tried.current === doc.id) return;
    tried.current = doc.id;
    void attempt(() => getText(doc.id));
  }, [doc.id]);

  return (
    <div className="rd rd-missing">
      <main>
        <h1>{doc.title}</h1>
        <p>{[doc.author, paper?.journal || doc.siteName, paper?.year].filter(Boolean).join(" · ")}</p>
        <p role="status">{busy ? "Getting the text…" : why}</p>
        {paper?.abstract && <p>{paper.abstract}</p>}
        {!busy && (
          <p className="later-acts">
            {doc.url && <a className="rd-btn" href={doc.url} target="_blank" rel="noreferrer">{paper ? "Open at the publisher" : "Open the original"}</a>}
            {paper && <button type="button" className="rd-btn is-quiet" onClick={() => input.current?.click()}>Add the PDF</button>}
            {doc.url && <button type="button" className="rd-btn is-quiet" onClick={() => void attempt(() => getText(doc.id))}>Try again</button>}
            <button type="button" className="rd-btn is-quiet" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>Paste the text</button>
          </p>
        )}
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden aria-label="Choose the PDF" onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void attempt(async () => (await import("../../lib/bring/lists/pdfs")).addPdf(doc.id, file));
        }} />
        {!busy && pasting && <>
          <textarea rows={8} aria-label="The text of the page" value={text} onChange={(e) => setText(e.target.value)} />
          <p><button type="button" className="rd-btn" disabled={!text.trim()} onClick={() => void attempt(async () => fillIn(doc.id, textToResult(text)))}>Save this text</button></p>
        </>}
        {waiting.length > 0 && <>
          <h2>{waiting.length === 1 ? "Your highlight" : "Your highlights"}</h2>
          <p>{waiting.length === 1 ? "It finds its place" : "They find their places"} once the text is here.</p>
          {waiting.slice(0, 30).map((m, i) => <blockquote className="later-quotes" key={i}>{m.text}{m.note && <p><em>{m.note}</em></p>}</blockquote>)}
        </>}
        <a className="rd-btn is-quiet" href={wayBack().library}>Back to the library</a>
      </main>
    </div>
  );
}
