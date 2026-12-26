// "Read the text of these pages": for a PDF whose pages are pictures, or photos of a paper book. The reading happens on
// this device, page by page, and the text becomes an ordinary item while it goes on.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { guessSeconds, lookAtPages, startReading, stopReading, useJob } from "../../lib/ocr/job";
import type { OcrLang } from "../../lib/ocr/engine";
import { getMeta, type ReadMeta } from "../../lib/ocr/store";
import { InDock } from "../../reader/dock";
import { useCommand, useReader } from "../../reader/reader";
import { Seg, Sheet } from "../../reader/sheet";
import { addPhotos } from "./photos";
import { about, LANGS, langFor } from "./words";
import "./ocr.css";

/** Offered once a sitting per item. */
const offered = new Set<string>();
const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function ScanPages() {
  const r = useReader(), { doc, offer, setSheet } = r;
  const job = useJob(), mine = job?.docId === doc.id ? job : null, busy = mine?.stage === "reading" || mine?.stage === "looking";
  const [meta, setMeta] = useState<ReadMeta | null | undefined>(undefined);
  const refresh = () => getMeta(doc.id).then((m) => setMeta(m ?? null), () => setMeta(null));
  useEffect(() => { void refresh(); }, [doc.id, mine?.stage, mine?.done]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = meta ? meta.scans.filter((p) => !meta.read.includes(p)) : null;
  const carryOn = !!meta && meta.wanted.some((p) => !meta.read.includes(p));
  // With no words yet the page is empty: what to do about it stands where the words will be.
  const [empty, setEmpty] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!r.api || r.api.totalWords) return;
    const el = document.createElement("div");
    r.api.root.after(el);
    setEmpty(el);
    return () => { el.remove(); setEmpty(null); };
  }, [r.api]);
  const waiting = !unread || unread.length > 0;
  useEffect(() => {
    if (meta === undefined || busy || offered.has(doc.id) || (unread && !unread.length)) return;
    offered.add(doc.id);
    // With no text at all there is nothing else to do here.
    if (!doc.words) setSheet("scan");
    else offer({ id: "scan", text: carryOn ? "Go on reading the pages?" : "Some pages here are pictures.", icon: "type", actions: [{ label: carryOn ? "Go on" : "Read them", run: () => setSheet("scan") }] });
  }, [meta === undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {waiting && <Takes />}
      {waiting && !busy && empty && createPortal(
        <div className="ocr-empty">
          <p>These pages are pictures, so there is no text yet.</p>
          <button type="button" className="rx-btn is-main" onClick={() => setSheet("scan")}>Read the pages</button>
        </div>, empty)}
      {busy && mine!.stage === "reading" && (
        <InDock place="session">
          <div className="rx-bar ocr-bar" role="status">
            <button type="button" onClick={() => setSheet("scan")}>Reading the pages · {mine!.done} of {mine!.total}</button>
            <button type="button" onClick={() => void stopReading()}>Stop</button>
          </div>
        </InDock>
      )}
      <Sheet id="scan" title="Read the pages">
        <Body meta={meta} onMeta={setMeta} />
      </Sheet>
    </>
  );
}

/** "Read the pages" is in the menu only while there is a page to read. */
function Takes() {
  const { setSheet } = useReader();
  useCommand("scan", () => setSheet("scan"));
  return null;
}

function Body({ meta, onMeta }: { meta: ReadMeta | null | undefined; onMeta(m: ReadMeta): void }) {
  const { doc, setSheet } = useReader();
  const job = useJob(), mine = job?.docId === doc.id ? job : null;
  const [lang, setLang] = useState<OcrLang>(() => meta?.lang ?? langFor(doc.lang, doc.title));
  const [looking, setLooking] = useState(""), [error, setError] = useState(""), [some, setSome] = useState(false);
  const [from, setFrom] = useState(1), [to, setTo] = useState(20);
  const began = useRef(false);

  // Which pages are pictures is looked up once.
  useEffect(() => {
    if (meta !== null || began.current || doc.extractor === "photos") return;
    began.current = true;
    setLooking("Looking at the pages…");
    lookAtPages(doc.id, lang, (at, of) => setLooking(`Looking at the pages: ${at} of ${of}`)).then(onMeta, (e) => setError(e instanceof Error ? e.message : "The pages couldn’t be looked at.")).finally(() => setLooking(""));
  }, [meta]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="rx-error" role="alert">{error}</p>;
  if (!meta) return <p role="status">{looking || "Opening…"}</p>;
  const unread = meta.scans.filter((p) => !meta.read.includes(p));
  const read = (pages: number[]) => { if (pages.length) void startReading(doc.id, pages, lang); };
  const more = doc.extractor === "photos" && (
    <label className="rx-btn ocr-file">Add more pictures<input type="file" accept="image/*" multiple onChange={(e) => { const files = [...e.target.files ?? []]; e.target.value = ""; void addPhotos(doc.id, files).then((added) => read(added)); }} /></label>
  );

  if (mine?.stage === "reading") {
    const left = (mine.total - mine.done) * mine.each;
    return (
      <>
        <progress className="ocr-progress" value={mine.done} max={mine.total} aria-label="Pages read" />
        <p role="status">{mine.done} of {n(mine.total, "page")} read{mine.each ? `, ${about(left)} left` : ""}.</p>
        <p className="rx-note">You can start reading. Keep Paperdesk open; if it closes, it goes on from here next time.</p>
        <button type="button" className="rx-btn" onClick={() => void stopReading()}>Stop</button>
      </>
    );
  }
  if (!unread.length) return (
    <>
      <p>{meta.scans.length ? "Every page has been read." : "These pages have their own text. There is nothing to read off pictures."}</p>
      {meta.scans.length > 0 && <p className="rx-note">To check a word against its page, use “Original pages”. Words the reading wasn’t sure of have a dotted line.</p>}
      {more}
    </>
  );
  return (
    <>
      <p>{unread.length === 1 ? "One page is a picture." : `${unread.length} pages are pictures.`} Paperdesk can read {unread.length === 1 ? "it" : "them"} on this device: {about(guessSeconds(unread.length))}. Nothing is sent anywhere.</p>
      {mine?.stage === "failed" && <p className="rx-error" role="alert">{mine.error} What was read is kept. Try again.</p>}
      <p className="ocr-label">Language of the pages</p>
      <Seg name="Language of the pages" value={lang} options={LANGS} onPick={setLang} />
      {some && (
        <form className="ocr-range" onSubmit={(e) => { e.preventDefault(); read(unread.filter((p) => p >= from && p <= to)); }}>
          <label>From page <input className="rx-field" type="number" min={1} max={meta.pages} value={from} onChange={(e) => setFrom(+e.target.value)} /></label>
          <label>to <input className="rx-field" type="number" min={1} max={meta.pages} value={to} onChange={(e) => setTo(+e.target.value)} /></label>
          <button type="submit" className="rx-btn">Read these</button>
        </form>
      )}
      <div className="ocr-acts">
        <button type="button" className="rx-btn is-main" data-first onClick={() => read(unread)}>Read them now</button>
        {unread.length > 1 && !some && <button type="button" className="rx-btn" onClick={() => setSome(true)}>Only some pages</button>}
        <button type="button" className="rx-btn is-quiet" onClick={() => setSheet(null)}>Later</button>
      </div>
      {more}
    </>
  );
}
