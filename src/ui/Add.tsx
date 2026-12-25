import { useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type FormEvent } from "react";
import type { Doc } from "../lib/types";
import { useOnline } from "../lib/online";
import { extractArticle, extractPasted, fetchPage, findBySource, findFreeCopy, pdfToResult, sanitizeArticle, sourceKeyForUrl } from "./deps";
import { Icon } from "./icons";
import { errorCode, messageFor } from "./errors";
import { articleLink } from "./library-logic";
import { DraftEditor, type Draft } from "./DraftEditor";
import { hrefFor, type Route } from "./router";

type Tab = "link" | "paste" | "pdf";
type Status = { text: string; err?: boolean; twin?: Doc; more?: string; href?: string } | null;

const FRESH = " To add a fresh copy, remove it from the library first; its highlights and notes are kept.";
const PASTE_TWIN = " To use this text instead, remove it from the library first; its highlights and notes are kept. If it’s a different article, change or clear the Link.";

/** The duplicate key for a link, or "" when the link isn't an article's own address. */
export function keyForLink(url: string): string {
  if (!articleLink(url)) return "";
  try { return sourceKeyForUrl(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : "https://" + url); } catch { return ""; }
}

/** Already in the library? (A live item with the same link or PDF.) */
async function twinFor(key: string): Promise<Doc | undefined> {
  if (!key) return undefined;
  try { return await findBySource(key); } catch { return undefined; }
}

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

export function StatusLine({ status, id }: { status: Status; id?: string }) {
  return (
    <div className={`status${status?.err ? " err" : ""}`} role="status" id={id}>
      {status?.twin ? (
        <>Already in your library: “{status.twin.title}”. <a href={hrefFor.read(status.twin.id)}>Open it</a>.{status.more ?? FRESH}</>
      ) : <>{status?.text}{status?.href && <> <a href={status.href} target="_blank" rel="noopener noreferrer">Open the free copy</a>.</>}</>}
    </div>
  );
}

/** Failures where a free copy or a web summary might still help (not bad links or our own server being down). */
const FREE_COPY_CODES = new Set(["blocked", "robots", "no-article", "timeout", "network", "not-html"]);

/** An AI web summary as a draft: clearly labelled, with its sources listed at the end. */
export function webSummaryResult(found: { title: string; html?: string; text?: string; sources: { title: string; url: string }[] }, link: string) {
  const body = found.html ? found.html : textToHtml(found.text || "");
  const box = document.createElement("div");
  if (found.sources.length) {
    const h = document.createElement("h2");
    h.textContent = "Sources";
    const ul = document.createElement("ul");
    for (const s of found.sources) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = s.url;
      a.textContent = s.title || s.url;
      li.append(a);
      ul.append(li);
    }
    box.append(h, ul);
  }
  const html = sanitizeArticle(body + box.innerHTML);
  const text = [found.text || new DOMParser().parseFromString(body, "text/html").body.textContent || "", ...found.sources.map((s) => `${s.title} ${s.url}`)].join("\n\n").trim();
  return {
    title: `Web summary (AI): ${found.title || hostOf(link) || "this page"}`,
    author: "", siteName: "AI web summary", published: "", url: link, html, text,
    words: text.split(/\s+/).filter(Boolean).length, leadImage: "", previewOnly: false, extractor: "web-summary",
    notes: ["This is an AI summary written from a web search, not the original article. Check the sources at the end."],
  };
}

function textToHtml(text: string): string {
  const box = document.createElement("div");
  for (const para of text.split(/\n\s*\n/)) {
    if (!para.trim()) continue;
    const p = document.createElement("p");
    p.textContent = para.trim();
    box.append(p);
  }
  return box.innerHTML;
}

export function Add({ route }: { route: Route }) {
  const initial = route.params.get("tab");
  const [tab, setTab] = useState<Tab>(initial === "paste" || initial === "pdf" ? initial : "link");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftKey, setDraftKey] = useState(0);
  const online = useOnline();

  // From a link
  const [url, setUrl] = useState(route.params.get("url") || "");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkStatus, setLinkStatus] = useState<Status>(null);
  const [failed, setFailed] = useState(""); // a link that couldn't be saved, offering "Find a free copy"

  // Paste
  const [pTitle, setPTitle] = useState("");
  const [pAuthor, setPAuthor] = useState("");
  const [pUrl, setPUrl] = useState("");
  const autoLink = useRef(""); // the Paste form's Link when the page filled it in (not the person)
  const pasteBox = useRef<HTMLDivElement>(null);
  const rawPaste = useRef<{ raw: string; shown: string } | null>(null);
  const [pasteStatus, setPasteStatus] = useState<Status>(null);
  const [pasteBusy, setPasteBusy] = useState(false);

  // PDF
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);
  const [pdfStatus, setPdfStatus] = useState<Status>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pdfRunning = useRef(false); // one PDF import at a time (a second would race the first)
  const [over, setOver] = useState(false);

  const show = (d: Draft) => { setDraft(d); setDraftKey((k) => k + 1); };
  const twin = (set: (s: Status) => void, doc: Doc, more?: string) => { setDraft(null); set({ text: "", twin: doc, more }); };

  async function fromLink(e: FormEvent) {
    e.preventDefault();
    const typed = url.trim();
    if (!typed || linkBusy) return;
    setLinkBusy(true);
    setFailed("");
    setLinkStatus({ text: "Fetching the page and pulling out the article…" });
    try {
      // Already saved? Say so (with a way to open it) instead of adding it twice.
      const known = await twinFor(keyForLink(typed));
      if (known) return twin(setLinkStatus, known);
      const page = await fetchPage(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : "https://" + typed);
      const result = await extractArticle(page.html, page.url);
      const finalUrl = result.url || page.url;
      const key = keyForLink(finalUrl);
      const again = await twinFor(key); // the link may have redirected to one that's saved
      if (again) return twin(setLinkStatus, again);
      setLinkStatus({ text: `Found “${result.title}”.` });
      show({ result: { ...result, url: finalUrl }, kind: "article", sourceKey: key, kick: `Article · ${result.siteName || hostOf(finalUrl)}` });
    } catch (err) {
      const msg = messageFor(err);
      setLinkStatus({ text: msg, err: true });
      // Paste's Link follows the link that failed while it holds one the page filled in, so pasted text
      // never picks up an earlier link (and its highlights). A link the person typed is kept.
      const cur = pUrl.trim();
      const code = errorCode(err);
      if (code && FREE_COPY_CODES.has(code)) setFailed(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : "https://" + typed);
      if (cur ? cur === autoLink.current : code === "no-server") { setPUrl(typed); autoLink.current = typed; }
      if (code === "no-server") {
        setTab("paste");
        setPasteStatus({ text: msg });
      }
    } finally {
      setLinkBusy(false);
    }
  }

  async function freeCopy() {
    const link = failed;
    if (!link || linkBusy) return;
    setLinkBusy(true);
    setLinkStatus({ text: "Looking for a free copy: open-access versions first, then the Wayback Machine, then a web search…" });
    try {
      const found = await findFreeCopy({ url: link, title: "" });
      if (found.kind !== "web-summary") {
        const where = found.kind === "wayback" ? "the Wayback Machine’s saved copy" : "a free, legal copy (Unpaywall)";
        if (!found.html && !found.url) throw new Error("No free copy was found.");
        if (!found.html && found.kind === "unpaywall") {
          // Often a PDF: open it, and Upload PDF brings it in.
          setLinkStatus({ text: `Found ${where}. It isn’t a web page (often a PDF): open it, download it, then use Upload PDF.`, href: found.url });
          setFailed("");
          return;
        }
        const page = found.html ? { html: found.html, url: found.url || link } : await fetchPage(found.url!);
        // The archive sends the page as it was saved, so its relative links belong to the original address.
        const result = await extractArticle(page.html, found.html && found.kind === "wayback" ? link : page.url);
        setLinkStatus({ text: `Found ${where}.` });
        show({ result: { ...result, url: link, notes: [...result.notes, `From ${where}: ${page.url}`] }, kind: "article", sourceKey: keyForLink(link), kick: `Article · ${found.kind === "wayback" ? "Wayback Machine" : "free copy"}` });
      } else {
        setLinkStatus({ text: "No free copy found, so here is an AI summary from a web search. It is labelled as a summary when saved." });
        show({ result: webSummaryResult(found, link), kind: "web-summary", sourceKey: "", kick: "Web summary (AI) · not the original article" });
      }
      setFailed("");
    } catch (err) {
      setLinkStatus({ text: messageFor(err), err: true });
    } finally {
      setLinkBusy(false);
    }
  }

  function onPaste(e: ReactClipboardEvent<HTMLDivElement>) {
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    const box = pasteBox.current!;
    const raw = html || textToHtml(text);
    box.innerHTML = sanitizeArticle(raw);
    rawPaste.current = { raw, shown: box.innerHTML };
    setPasteStatus({ text: `Pasted ${box.querySelectorAll("img").length} images and ${box.querySelectorAll("p").length} paragraphs. Press Preview.` });
  }

  async function previewPaste() {
    const box = pasteBox.current!;
    if (!box.textContent?.trim()) return setPasteStatus({ text: "Paste an article first.", err: true });
    // Use what was copied (it still has the hidden image addresses) unless the box was edited since.
    const html = rawPaste.current && rawPaste.current.shown === box.innerHTML ? rawPaste.current.raw : box.innerHTML;
    const link = pUrl.trim();
    const key = keyForLink(link);
    setPasteBusy(true);
    try {
      const known = await twinFor(key);
      if (known) return twin(setPasteStatus, known, PASTE_TWIN);
      const result = await extractPasted(html, link || undefined);
      const site = link ? hostOf(/^[a-z][a-z0-9+.-]*:/i.test(link) ? link : "https://" + link) || link : "";
      const full = {
        ...result,
        title: pTitle.trim() || result.title,
        author: pAuthor.trim() || result.author,
        url: key ? result.url || link : "",
        siteName: result.siteName || site,
      };
      setPasteStatus(null);
      show({ result: full, kind: "article", sourceKey: key, kick: `Article · ${full.siteName || "Pasted"}` });
    } catch (err) {
      setPasteStatus({ text: messageFor(err), err: true });
    } finally {
      setPasteBusy(false);
    }
  }

  async function importPdf(file: File) {
    if (pdfRunning.current) return;
    setPdfStatus(null);
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) return setPdfStatus({ text: "That isn’t a PDF.", err: true });
    pdfRunning.current = true;
    setPdfProgress({ done: 0, total: 0 });
    try {
      const result = await pdfToResult(file, (done, total) => setPdfProgress({ done, total }));
      setPdfProgress(null);
      const known = await twinFor(result.sourceKey);
      if (known) return twin(setPdfStatus, known);
      const { sourceKey, pages = 0, ...rest } = result as typeof result & { pages?: number };
      // Long ones are filed as books (the prototype's rule), the rest as PDFs; it can be changed before saving.
      const kind = pages >= 80 || (!pages && result.words > 25000) ? "book" : "pdf";
      setPdfStatus({ text: `Done: ${pages ? `${pages} pages, ` : ""}about ${Math.max(1, Math.round(result.words / 230))} minutes of reading.` });
      show({ result: rest, kind, sourceKey, kick: `${kind === "book" ? "Book" : "PDF"} · ${file.name}` });
    } catch (err) {
      setPdfProgress(null);
      setPdfStatus({ text: messageFor(err), err: true });
    } finally {
      pdfRunning.current = false;
    }
  }

  // Dropping a PDF anywhere on the page works too.
  const importRef = useRef(importPdf);
  importRef.current = importPdf;
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer?.files[0];
      if (f && /pdf/i.test(f.type + f.name)) { setTab("pdf"); importRef.current(f); }
    };
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    return () => { document.removeEventListener("dragover", over); document.removeEventListener("drop", drop); };
  }, []);

  const pct = pdfProgress && pdfProgress.total ? Math.round((pdfProgress.done / pdfProgress.total) * 100) : 0;

  return (
    <main className="wrap page add">
      <div className="hero">
        <h1>Add to your library</h1>
        <a className="btn" href={`${hrefFor.notes()}?new=1`}><Icon name="note" />Write a personal note</a>
      </div>

      <div className="seg tabs" role="tablist" aria-label="Ways to add">
        {([["link", "external", "From a link"], ["paste", "copy", "Paste"], ["pdf", "book", "Upload PDF"]] as const).map(([t, icon, label]) => (
          <button key={t} type="button" role="tab" id={`add-tab-${t}`} aria-controls={`add-panel-${t}`} aria-selected={tab === t} onClick={() => setTab(t)}><Icon name={icon} />{label}</button>
        ))}
      </div>

      <section className="card panel" role="tabpanel" id="add-panel-link" aria-labelledby="add-tab-link" hidden={tab !== "link"}>
        <form className="urlrow" onSubmit={fromLink}>
          <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a link here" aria-label="Article link" required />
          <button className="btn primary" type="submit" disabled={linkBusy}>{linkBusy ? "Opening…" : "Preview"}</button>
        </form>
        <p className="note">{online ? <>If a site blocks the link, try <a href={hrefFor.settings() + "?section=capture"}>Capture from my browser</a>, or use Paste.</>
          : "You’re offline. A link can be opened when you’re connected; pasting and files work now."}</p>
        <StatusLine status={linkStatus} />
        {failed && !linkBusy && (
          <div className="row freecopy">
            <button className="btn" type="button" onClick={freeCopy}><Icon name="sparkles" />Find a free copy / AI summary</button>
            <span className="muted">Tries an open-access copy and the Wayback Machine first. Only if those fail does it use AI with web search (counts as a web action).</span>
          </div>
        )}
      </section>

      <section className="card panel" role="tabpanel" id="add-panel-paste" aria-labelledby="add-tab-paste" hidden={tab !== "paste"}>
        <div className="row">
          <label className="field">Title<input value={pTitle} onChange={(e) => setPTitle(e.target.value)} placeholder="Optional · Use the article title" /></label>
        </div>
        <details className="optional-fields" open={!!autoLink.current}>
          <summary>Author and source link</summary>
          <label className="field">Author<input value={pAuthor} onChange={(e) => setPAuthor(e.target.value)} placeholder="Optional" /></label>
          <label className="field">Link<input value={pUrl} onChange={(e) => setPUrl(e.target.value)} placeholder="Optional: where it came from" /></label>
        </details>
        <div ref={pasteBox} className="paste prose" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true"
          aria-label="Paste the article here" onPaste={onPaste} />
        <div className="row end">
          <button className="btn" type="button" onClick={() => { pasteBox.current!.innerHTML = ""; rawPaste.current = null; setPasteStatus(null); }}>Clear</button>
          <button className="btn primary" type="button" disabled={pasteBusy} onClick={previewPaste}>Preview</button>
        </div>
        <StatusLine status={pasteStatus} />
      </section>

      <section className="card panel" role="tabpanel" id="add-panel-pdf" aria-labelledby="add-tab-pdf" hidden={tab !== "pdf"}>
        <label className={`drop${over && !pdfProgress ? " over" : ""}`} aria-disabled={!!pdfProgress}
          onDragOver={(e) => { e.preventDefault(); if (!pdfProgress) setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const f = e.dataTransfer.files[0]; if (f && !pdfProgress) importPdf(f); }}>
          <Icon name="download" />
          <b>Drop a PDF here or click to choose</b>
          <span className="muted">Choose a PDF with selectable text. Scanned pages aren’t supported.</span>
          <input ref={fileInput} type="file" accept="application/pdf,.pdf" hidden disabled={!!pdfProgress} onChange={(e) => { const f = e.target.files?.[0]; if (f) importPdf(f); e.target.value = ""; }} />
        </label>
        {pdfProgress && (
          <div className="progress">
            <div className="bar"><span style={{ width: `${pct}%` }} /></div>
            <div className="status">{pdfProgress.total ? `Reading page ${pdfProgress.done} of ${pdfProgress.total}…` : "Opening the PDF…"}</div>
          </div>
        )}
        <StatusLine status={pdfStatus} />
      </section>

      {draft && <DraftEditor key={draftKey} draft={draft} onDiscard={() => setDraft(null)} folder={route.params.get("folder") || ""} />}
    </main>
  );
}
