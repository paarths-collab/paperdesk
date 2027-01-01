import { useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, lazy, Suspense } from "react";
import type { Doc } from "../lib/types";
import { useOnline } from "../lib/online";
import { linesToPaste, tidyPasted } from "../lib/extract/paste";
import { countWords, textOfHtml } from "../lib/extract/text";
import { languageOf } from "../lib/import/language";
import { extractArticle, extractPasted, fetchPage, findBySource, findFreeCopy, sanitizeArticle, sourceKeyForUrl } from "./deps";
import { Icon } from "./icons";
import { errorCode, messageFor } from "./errors";
import { articleLink } from "./library-logic";
import { linkIn } from "./capture-logic";
import { forgetPaste, keepPaste, keptPaste } from "./paste-kept";
import { DraftEditor, type Draft } from "./DraftEditor";
import { fileLink } from "./draft-logic";
import { FilePanel } from "./FilePanel";
import { arxivId } from "../lib/feeds/arxiv-id";
import { dropSeen, queueNow, takeIn, useQueue } from "./file-queue";
import { CloudFiles } from "./add/CloudFiles";
import { sharedLink, type Shared } from "../lib/import/shareLinks";
import { takeIncoming } from "../lib/import/incoming";
import { hrefFor, navigate, type Route } from "./router";
import { StatusLine, type Status } from "./StatusLine";

export { StatusLine };

type Tab = "link" | "paste" | "file";
const TABS: [tab: Tab, icon: string, label: string][] = [["link", "external", "From a link"], ["paste", "copy", "Paste"], ["file", "upload", "Upload a file"]];

const PASTE_TWIN = " To use this text instead, remove it from the library first; its highlights and notes are kept. If it’s a different article, change or clear the Link.";

/** The duplicate key for a link, or "" when the link isn't an article's own address. */
export function keyForLink(url: string): string {
  if (!articleLink(url)) return "";
  try { return sourceKeyForUrl(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : "https://" + url); } catch { return ""; }
}

/** Already in the library? (A live item with the same link.) */
async function twinFor(key: string): Promise<Doc | undefined> {
  if (!key) return undefined;
  try { return await findBySource(key); } catch { return undefined; }
}

/** The address in what was typed or pasted: a link among other words, else the words as they are. */
export function linkTyped(words: string): string {
  const typed = words.trim();
  return linkIn(typed) || (/\s/.test(typed) && /(?:^|\s)((?:[\p{L}\p{N}-]+\.)+\p{Ll}{2,}(?:\/\S*?)?)(?=[.,;:!?)]?(?:\s|$))/u.exec(typed)?.[1]) || typed;
}

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** Failures where a free copy or a web summary might still help (not bad links or our own server being down). */
const FREE_COPY_CODES = new Set(["blocked", "robots", "no-article", "timeout", "network", "not-html"]);

/** An AI web summary as a draft: clearly labelled, with its sources listed at the end. */
export async function webSummaryResult(found: { title: string; html?: string; text?: string; sources: { title: string; url: string }[] }, link: string) {
  // The model writes Markdown: it is read as a Markdown file is, so lists are lists and no signs are left standing.
  const body = found.html ? found.html : await (await import("../lib/import/markdown")).markdownHtml(found.text || "");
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
  const text = [textOfHtml(body), ...found.sources.map((s) => `${s.title} ${s.url}`)].join("\n\n").trim();
  return {
    title: `Web summary (AI): ${found.title || hostOf(link) || "this page"}`,
    author: "", siteName: "AI web summary", published: "", url: link, html, text,
    words: countWords(text), leadImage: "", previewOnly: false, extractor: "web-summary", lang: languageOf("", text) || undefined,
    notes: ["This is an AI summary written from a web search, not the original article. Check the sources at the end."],
  };
}

/** Each preview is its own: what was changed in one must not turn up in the next. */
const previewKeys = new WeakMap<Draft, number>();
let previews = 0;
const keyOf = (d: Draft) => previewKeys.get(d) ?? (previewKeys.set(d, ++previews), previews);

// Loaded when the screen is, not with the app: most people never photograph a book.
const BookPhotos = lazy(() => import("./ocr/BookPhotos").then((m) => ({ default: m.BookPhotos })));

export function Add({ route }: { route: Route }) {
  // "pdf" is the name of this tab in older links. A list of files that is still there is shown again.
  const asked = route.params.get("tab");
  const [kept] = useState(keptPaste);
  const [tab, setTab] = useState<Tab>(asked === "paste" ? "paste" : asked === "file" || asked === "pdf" || (!asked && (queueNow().rows.length || queueNow().one)) ? "file" : !asked && kept.raw && !route.params.get("url") ? "paste" : "link");
  // Each way has its own preview. The file's is kept with the file, so it is there however one comes back to it.
  const [drafts, setDrafts] = useState<Partial<Record<Tab, Draft | null>>>({});
  const { one } = useQueue();
  const folder = route.params.get("folder") || "";
  useEffect(() => dropSeen, []);
  const online = useOnline();

  // From a link
  const [url, setUrl] = useState(route.params.get("url") || "");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkStatus, setLinkStatus] = useState<Status>(null);
  const [failed, setFailed] = useState(""); // a link that couldn't be saved, offering "Find a free copy"
  const [fileAt, setFileAt] = useState(""); // a link to a file, which has to be downloaded first

  // Paste
  const [pTitle, setPTitle] = useState(kept.title || "");
  const [pAuthor, setPAuthor] = useState(kept.author || "");
  const [pUrl, setPUrl] = useState(kept.link || "");
  const autoLink = useRef(kept.auto ? kept.link || "" : ""); // the Paste form's Link when the page filled it in (not the person)
  const pasteBox = useRef<HTMLDivElement>(null);
  const rawPaste = useRef<{ raw: string; shown: string } | null>(null);
  const [pasteStatus, setPasteStatus] = useState<Status>(null);
  const [pasteBusy, setPasteBusy] = useState(false);

  // What was pasted and not saved is put back.
  useEffect(() => {
    if (!kept.raw) return;
    pasteBox.current!.innerHTML = sanitizeArticle(tidyPasted(kept.raw));
    rawPaste.current = { raw: kept.raw, shown: pasteBox.current!.innerHTML };
  }, [kept]);

  function clearPaste() {
    pasteBox.current!.innerHTML = "";
    rawPaste.current = null;
    autoLink.current = "";
    setPTitle("");
    setPAuthor("");
    setPUrl("");
    setPasteStatus(null);
    forgetPaste();
  }

  /** To a tab, and the keyboard with it. */
  const goTo = (t: Tab) => { setTab(t); document.getElementById(`add-tab-${t}`)?.focus(); };
  function onTabKey(e: ReactKeyboardEvent) {
    const i = TABS.findIndex(([t]) => t === tab), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: -1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    goTo(TABS.at(to % TABS.length)![0]);
  }

  const show = (way: Tab, d: Draft | null) => setDrafts((all) => ({ ...all, [way]: d }));
  const twin = (way: Tab, set: (s: Status) => void, doc: Doc, more?: string) => { show(way, null); set({ text: "", twin: doc, more }); };

  // Files that were chosen from Google Drive or Dropbox, on their way in.
  const incoming = route.params.get("incoming");
  useEffect(() => {
    if (!incoming) return;
    void takeIncoming().then((files) => { if (files.length) { setTab("file"); takeIn(files, folder); } }).catch(() => {})
      .finally(() => navigate(hrefFor.add("file", folder), { replace: true }));
  }, [incoming, folder]);

  /** A Dropbox or Google Docs share link: its file comes in like a chosen one. */
  async function fromShare(link: Shared) {
    if ("tell" in link) return setLinkStatus({ text: link.tell, err: true });
    setLinkBusy(true);
    const open = "A link like this must be open to anyone who has it. You can close it again afterwards.";
    setLinkStatus({ text: `Fetching the file… ${open}` });
    try {
      const { fetchShared } = await import("../lib/import/fetchShared");
      const file = await fetchShared(link, (text) => setLinkStatus({ text }));
      setLinkStatus(null);
      setUrl("");
      setTab("file");
      takeIn([file], folder);
    } catch (err) {
      setLinkStatus({ text: messageFor(err), err: true });
    } finally {
      setLinkBusy(false);
    }
  }

  async function fromLink(e: FormEvent) {
    e.preventDefault();
    const typed = linkTyped(url);
    if (!typed || linkBusy) return;
    setUrl(typed);
    // An arXiv paper has its own way in: its web version, else its PDF (so a ".pdf" link to one is fine too).
    const paper = arxivId(typed);
    const full = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : "https://" + typed, file = paper ? "" : fileLink(typed);
    setFailed("");
    const shared = sharedLink(full);
    if (shared) { setFileAt(""); return void fromShare(shared); }
    setFileAt(file ? full : "");
    if (file) return setLinkStatus({ text: `This link is a file (${file}), not a web page. Download it first. Then use Upload a file.` });
    setLinkBusy(true);
    setLinkStatus({ text: "Fetching the page and pulling out the article…" });
    try {
      // Already saved? Say so (with a way to open it) instead of adding it twice.
      const known = await twinFor(keyForLink(paper ? `https://arxiv.org/abs/${paper}` : typed));
      if (known) return twin("link", setLinkStatus, known);
      if (paper) {
        const { getPaper } = await import("../lib/feeds/arxiv");
        const result = await getPaper(paper, { onStep: (text) => setLinkStatus({ text }) });
        setLinkStatus({ text: `Found “${result.title}”.` });
        return show("link", { result, kind: "article", sourceKey: keyForLink(result.url), kick: "Paper · arXiv" });
      }
      const page = await fetchPage(full);
      const result = await extractArticle(page.html, page.url);
      const finalUrl = result.url || page.url;
      const key = keyForLink(finalUrl);
      const again = await twinFor(key); // the link may have redirected to one that's saved
      if (again) return twin("link", setLinkStatus, again);
      setLinkStatus({ text: `Found “${result.title}”.` });
      show("link", { result: { ...result, url: finalUrl }, kind: "article", sourceKey: key, kick: `Article · ${result.siteName || hostOf(finalUrl)}` });
    } catch (err) {
      const msg = messageFor(err);
      setLinkStatus({ text: msg, err: true });
      // Paste's Link follows the link that failed while it holds one the page filled in, so pasted text
      // never picks up an earlier link (and its highlights). A link the person typed is kept.
      const cur = pUrl.trim();
      const code = errorCode(err);
      if (code && FREE_COPY_CODES.has(code)) setFailed(full);
      if (code === "not-html") setFileAt(full);
      if (cur ? cur === autoLink.current : code === "no-server") { setPUrl(typed); autoLink.current = typed; keepPaste({ link: typed, auto: true }); }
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
          // Often a PDF: open it, and Upload a file brings it in.
          setLinkStatus({ text: `Found ${where}. It isn’t a web page (often a PDF): open it, download it, then use Upload a file.`, href: found.url });
          setFailed("");
          return;
        }
        const page = found.html ? { html: found.html, url: found.url || link } : await fetchPage(found.url!);
        // The archive sends the page as it was saved, so its relative links belong to the original address.
        const result = await extractArticle(page.html, found.html && found.kind === "wayback" ? link : page.url);
        setLinkStatus({ text: `Found ${where}.` });
        show("link", { result: { ...result, url: link, notes: [...result.notes, `From ${where}: ${page.url}`] }, kind: "article", sourceKey: keyForLink(link), kick: `Article · ${found.kind === "wayback" ? "Wayback Machine" : "free copy"}` });
      } else {
        setLinkStatus({ text: "No free copy found, so here is an AI summary from a web search. It is labelled as a summary when saved." });
        show("link", { result: await webSummaryResult(found, link), kind: "web-summary", sourceKey: "", kick: "Web summary (AI) · not the original article" });
      }
      setFailed("");
    } catch (err) {
      setLinkStatus({ text: messageFor(err), err: true });
    } finally {
      setLinkBusy(false);
    }
  }

  /** The box with the fields as they are now, the link too when the page filled it in. */
  const keepBox = (raw: string) => keepPaste({ raw, title: pTitle, author: pAuthor, link: pUrl, auto: !!pUrl && pUrl === autoLink.current });

  function onPaste(e: ReactClipboardEvent<HTMLDivElement>) {
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    const box = pasteBox.current!;
    const raw = html || linesToPaste(text);
    box.innerHTML = sanitizeArticle(tidyPasted(raw));
    rawPaste.current = { raw, shown: box.innerHTML };
    keepBox(raw);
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
      if (known) return twin("paste", setPasteStatus, known, PASTE_TWIN);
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
      show("paste", { result: full, kind: "article", sourceKey: key, kick: `Article · ${full.siteName || "Pasted"}`, forget: forgetPaste });
    } catch (err) {
      setPasteStatus({ text: messageFor(err), err: true });
    } finally {
      setPasteBusy(false);
    }
  }

  return (
    <main className="wrap page add">
      <div className="hero">
        <h1>Add to your library</h1>
        <a className="btn" href={`${hrefFor.notes()}?new=1`}><Icon name="note" />Write a personal note</a>
      </div>

      <div className="seg tabs" role="tablist" aria-label="Ways to add" onKeyDown={onTabKey}>
        {TABS.map(([t, icon, label]) => (
          <button key={t} type="button" role="tab" id={`add-tab-${t}`} aria-controls={`add-panel-${t}`} aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}><Icon name={icon} />{label}</button>
        ))}
      </div>

      <section className="card panel" role="tabpanel" id="add-panel-link" aria-labelledby="add-tab-link" hidden={tab !== "link"}>
        <form className="urlrow" onSubmit={fromLink}>
          <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a link here" aria-label="Article link" required />
          <button className="btn primary" type="submit" disabled={linkBusy}>{linkBusy ? "Opening…" : "Preview"}</button>
        </form>
        <p className="note">{online ? <>If a site blocks the link, try <a href={hrefFor.settings() + "?section=capture"}>Capture from my browser</a>, or use Paste.</>
          : "You’re offline. A link can be opened when you’re connected; pasting and files work now."}</p>
        <StatusLine status={linkStatus} />
        {fileAt && !linkBusy && (
          <div className="row freecopy">
            <a className="btn" href={fileAt} target="_blank" rel="noopener noreferrer"><Icon name="download" />Download the file</a>
            <button className="btn" type="button" onClick={() => goTo("file")}><Icon name="upload" />Upload a file</button>
          </div>
        )}
        {failed && !linkBusy && (
          <div className="row freecopy">
            <button className="btn" type="button" onClick={freeCopy}><Icon name="sparkles" />Find a free copy / AI summary</button>
            <span className="muted">Tries an open-access copy and the Wayback Machine first. Only if those fail does it use AI with web search (counts as a web action).</span>
          </div>
        )}
      </section>

      <section className="card panel" role="tabpanel" id="add-panel-paste" aria-labelledby="add-tab-paste" hidden={tab !== "paste"}>
        <div className="row">
          <label className="field">Title<input value={pTitle} onChange={(e) => { setPTitle(e.target.value); keepPaste({ title: e.target.value }); }} placeholder="Optional · Use the article title" /></label>
        </div>
        <details className="adv optional-fields" open={!!autoLink.current}>
          <summary>Author and source link</summary>
          <label className="field">Author<input value={pAuthor} onChange={(e) => { setPAuthor(e.target.value); keepPaste({ author: e.target.value }); }} placeholder="Optional" /></label>
          <label className="field">Link<input value={pUrl} onChange={(e) => { setPUrl(e.target.value); keepPaste({ link: e.target.value, auto: false }); }} placeholder="Optional: where it came from" /></label>
        </details>
        <div ref={pasteBox} className="paste prose" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true"
          aria-label="Paste the article here" onPaste={onPaste} onInput={(e) => keepBox(e.currentTarget.textContent?.trim() || e.currentTarget.querySelector("img") ? e.currentTarget.innerHTML : "")} />
        <div className="row end">
          <button className="btn" type="button" onClick={clearPaste}>Clear</button>
          <button className="btn primary" type="button" disabled={pasteBusy} onClick={previewPaste}>Preview</button>
        </div>
        <StatusLine status={pasteStatus} />
      </section>

      <section className="card panel" role="tabpanel" id="add-panel-file" aria-labelledby="add-tab-file" hidden={tab !== "file"}>
        <FilePanel folder={folder} visible={tab === "file"} onFiles={() => setTab("file")} />
        <CloudFiles visible={tab === "file"} />
        <Suspense fallback={null}><BookPhotos folder={folder} /></Suspense>
      </section>

      {TABS.map(([way]) => {
        const draft = way === "file" ? one?.draft : drafts[way];
        // A thrown-away file is forgotten with it; a pasted text stays in its box.
        return draft && <DraftEditor key={keyOf(draft)} draft={draft} hidden={way !== tab} folder={folder} onDiscard={() => (way === "file" ? draft.forget?.() : show(way, null))} />;
      })}
    </main>
  );
}
