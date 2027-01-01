// "Take it with you": what, and where to. A small preview, then a file to save, copy or share. Everything is made
// here in the browser: nothing is sent anywhere unless the person sends it.
import { useEffect, useId, useRef, useState } from "react";
import { googleLink, outlookLink, calendarOf } from "../../lib/calendar";
import { ANKI_NAMES, type AnkiNames } from "../../lib/export/anki";
import { countOf, gather, KINDS, safeName, titleOf, type Bundle, type Kind, type Link, type Out, type Scope } from "../../lib/export/base";
import { fileTitle, filesFor, packed, readingTime, targetOf, TARGETS, type TargetId } from "../../lib/export/targets";
import { todoistDate, todoistLink } from "../../lib/export/todoist";
import { readingText } from "../../lib/export/markdown";
import { DEFAULT_MEANINGS } from "../../lib/meanings";
import { getDoc, getSettings } from "../../lib/repo";
import type { Task } from "../../lib/types";
import { downloadBlob } from "../download";
import { messageFor } from "../errors";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { toast } from "../toast";
import "./export.css";
import { trapTab } from "../focusTrap";

/** The whole address of a place here, so that another app can lead back. */
export const linkHere: Link = (docId, id) => location.origin + location.pathname + (id ? hrefFor.highlight(docId, id) : hrefFor.read(docId));

const LAST = "reader:take";
interface Choice { target: TargetId; kinds: Kind[]; formats: Partial<Record<TargetId, string>>; anki: AnkiNames }
const USUAL: Choice = { target: "read", kinds: [...KINDS], formats: {}, anki: ANKI_NAMES };
function lastChoice(): Choice {
  try {
    const x = JSON.parse(localStorage.getItem(LAST) ?? "{}");
    return { ...USUAL, ...x, target: TARGETS.some((t) => t.id === x.target) ? x.target : USUAL.target, anki: { ...ANKI_NAMES, ...x.anki } };
  } catch { return USUAL; }
}
const remember = (c: Choice) => { try { localStorage.setItem(LAST, JSON.stringify(c)); } catch { /* private window: nothing is kept */ } };

/** The places shown at once (an e-reader only takes one item); the rest are under "More". */
const FIRST: TargetId[] = ["read", "obsidian", "anki", "ereader", "notion"], SHOWN_PLACES = 4;
/** Tried in this order when the last choice has nothing to take. */
const FALLBACK: TargetId[] = ["read", "obsidian", "anki", "calendar", "ereader"];

const KIND_NAMES: Record<Kind, [string, string, string]> = { highlights: ["Highlights", "highlight", "highlights"], notes: ["Notes", "note", "notes"], cards: ["Flashcards", "card", "cards"], actions: ["Actions", "action", "actions"] };
const FORMATS: Partial<Record<TargetId, [string, string][]>> = { read: [["html", "A page"], ["txt", "Plain text"]], zotero: [["ris", "RIS (keeps the most)"], ["bib", "BibTeX"]] };

const copyText = (text: string, done: string) => {
  const failed = () => toast("Copying isn’t allowed here. Use Save file instead.", true);
  const p = navigator.clipboard?.writeText(text);
  if (p) p.then(() => toast(done), failed); else failed();
};
const canShare = (file: File) => { try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; } };

export default function Sheet({ scope, to, onClose }: { scope: Scope; /** The place this screen is most likely for. */ to?: TargetId; onClose(): void }) {
  const [choice, setChoice] = useState<Choice>(() => ({ ...lastChoice(), ...(to && { target: to }) }));
  const [all, setAll] = useState(false);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const [marks, setMarks] = useState(true);
  const box = useRef<HTMLDialogElement>(null);
  const name = useId();
  const narrowed = scope.docId !== undefined || !!scope.highlightIds;
  const now: Scope = all ? {} : scope;

  useEffect(() => {
    const d = box.current!;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }, []);

  // Closing the dialog itself gives the focus back to what opened it.
  const close = () => { if (box.current?.close) box.current.close(); else onClose(); };
  const ereader = !!now.docId;
  const places = TARGETS.filter((t) => t.id !== "ereader" || ereader);
  const target = targetOf(choice.target === "ereader" && !ereader ? "read" : choice.target);
  const kinds = target.takes.filter((k) => choice.kinds.includes(k));
  const format = choice.formats[target.id] ?? FORMATS[target.id]?.[0][0] ?? "";
  const chosen = useRef(false);
  const set = (patch: Partial<Choice>) => { chosen.current ||= !!patch.target; setChoice((c) => { const next = { ...c, ...patch }; remember(next); return next; }); };
  const shown = places.filter((t) => FIRST.includes(t.id)).sort((a, b) => FIRST.indexOf(a.id) - FIRST.indexOf(b.id)).slice(0, SHOWN_PLACES);
  if (!shown.includes(target)) shown[shown.length - 1] = target;
  const place = (t: (typeof TARGETS)[number]) => <button key={t.id} type="button" className="chip" aria-pressed={t.id === target.id} onClick={() => set({ target: t.id })}>{t.name}</button>;

  // It opens on a place that works: the last one, unless there is nothing of its kind here. (Not remembered: it wasn't chosen.)
  useEffect(() => {
    let live = true;
    void (async () => {
      const b = await gather(now, [...KINDS], (await getSettings()).meanings ?? DEFAULT_MEANINGS);
      const works = (id: TargetId) => (id === "ereader" ? ereader && !!b.groups[0]?.source : filesFor(id, b, { format: "", anki: choice.anki, link: linkHere }).length > 0);
      const other = !works(target.id) && FALLBACK.find(works);
      if (live && other && !chosen.current) setChoice((c) => ({ ...c, target: other }));
    })().catch(() => {}); // (the sheet says what went wrong)
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const asked = `${all}|${target.id}|${kinds.join()}`;
  useEffect(() => {
    let live = true;
    setBundle(null);
    setFailed("");
    void (async () => {
      const meanings = (await getSettings()).meanings ?? DEFAULT_MEANINGS;
      return gather(now, target.id === "ereader" ? ["highlights"] : kinds, meanings);
    })().then((b) => { if (live) setBundle(b); }, (e) => { if (live) setFailed(messageFor(e)); });
    return () => { live = false; };
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps

  let files: Out[] = [], trouble = failed;
  if (bundle && target.id !== "ereader") {
    try { files = filesFor(target.id, bundle, { format, anki: choice.anki, link: linkHere }); } catch (e) { trouble = messageFor(e); }
  }
  const first = files[0], words = typeof first?.data === "string" ? first.data.replace(/^\ufeff/, "") : "";
  const one = files.length === 1 && typeof first.data === "string";
  // A page's markup and a calendar file's lines say little to a person: those are shown in plain words.
  const preview = !words ? "" : target.id === "read" && format === "html" ? readingText(bundle!)
    : target.id === "calendar" ? bundle!.groups.flatMap((g) => g.actions.filter((t) => !t.done && (t.remind || t.due)).map((t) => `${t.text}\n  ${todoistDate(t)}`)).join("\n") : words;
  const shareable = one ? new File([first.data], first.name, { type: first.type.split(";")[0] }) : null;
  const counts = bundle && countOf(bundle);
  const found = counts ? target.takes.filter((k) => kinds.includes(k) && counts[k]).map((k) => `${counts[k].toLocaleString("en-GB")} ${KIND_NAMES[k][counts[k] === 1 ? 1 : 2]}`).join(", ") : "";
  const open = (bundle?.groups ?? []).flatMap((g) => g.actions.filter((t) => !t.done));

  const work = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await job(); } catch (e) { toast(`That didn’t work. ${messageFor(e)}`, true); }
    setBusy(false);
  };
  const save = () => work(async () => {
    if (target.id === "ereader") {
      const doc = await getDoc(now.docId!);
      if (!doc) throw new Error("That item isn’t in your library any more.");
      const { epubOf } = await import("../../lib/export/epub");
      downloadBlob(await epubOf(doc, marks ? bundle!.groups[0]?.marks ?? [] : []), `${safeName(doc.title, new Set(), 80)}.epub`);
    } else {
      const out = await packed(files, `${fileTitle(bundle!)} ${target.name}`);
      downloadBlob(out.blob, out.name);
    }
    toast("Saved to your downloads");
  });
  /** Through the clipboard: a long note doesn't fit in the address of an app link. */
  const obsidian = () => work(async () => {
    await navigator.clipboard.writeText(words);
    location.href = `obsidian://new?file=${encodeURIComponent(`Paperdesk/${first.name.replace(/\.md$/, "")}`)}&clipboard&content=${encodeURIComponent("The clipboard could not be read. Allow Obsidian to paste and try again.")}`;
  });
  const source = bundle?.groups[0]?.source;
  const ready = !!bundle && (target.id === "ereader" ? !!source : files.length > 0);

  return (
    <dialog ref={box} className="take" aria-labelledby={`${name}-h`} onClose={onClose} onClick={(e) => { if (e.target === box.current) close(); }} onKeyDown={(e) => trapTab(e.currentTarget, e)}>
      <div className="take-in">
        <header className="take-head">
          <h2 id={`${name}-h`}>Take it with you</h2>
          <button type="button" className="btn ghost take-x" aria-label="Close" onClick={close}><Icon name="x" /></button>
        </header>
        <div className="take-body">
          <fieldset>
            <legend>What?</legend>
            {narrowed && (
              <div className="seg take-scope" role="group" aria-label="How much">
                <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>{scope.highlightIds ? (scope.highlightIds.length === 1 ? "This highlight" : `These ${scope.highlightIds.length.toLocaleString("en-GB")} highlights`) : "This item"}</button>
                <button type="button" aria-pressed={all} onClick={() => setAll(true)}>Everything</button>
              </div>
            )}
            {target.takes.length > 1 && target.id !== "ereader" && (
              <div className="take-kinds">
                {target.takes.map((k) => (
                  <label key={k}><input type="checkbox" checked={kinds.includes(k)} onChange={(e) => set({ kinds: e.target.checked ? [...choice.kinds, k] : choice.kinds.filter((x) => x !== k) })} />{KIND_NAMES[k][0]}</label>
                ))}
              </div>
            )}
          </fieldset>
          <fieldset>
            <legend>Where to?</legend>
            <div className="take-places">{shown.map(place)}</div>
            <details className="take-more">
              <summary>More</summary>
              <div className="take-places">{places.filter((t) => !shown.includes(t)).map(place)}</div>
            </details>
          </fieldset>
          <p className="muted small take-help">{target.help[0]}<br />{target.help[1]}</p>
          {FORMATS[target.id] && (
            <div className="seg" role="group" aria-label="Kind of file">
              {FORMATS[target.id]!.map(([id, label]) => <button key={id} type="button" aria-pressed={format === id} onClick={() => set({ formats: { ...choice.formats, [target.id]: id } })}>{label}</button>)}
            </div>
          )}
          {target.id === "anki" && (
            <details className="take-more">
              <summary>Deck and card type names</summary>
              <p className="muted small">Anki translates the names of its card types. In German, for instance, they are “Einfach” and “Lückentext”.</p>
              {([["deck", "Deck"], ["basic", "Name of “Basic”"], ["cloze", "Name of “Cloze”"]] as const).map(([k, label]) => (
                <label key={k} className="take-field">{label}<input value={choice.anki[k]} onChange={(e) => set({ anki: { ...choice.anki, [k]: e.target.value } })} /></label>
              ))}
            </details>
          )}
          {target.id === "ereader" && (
            <>
              <label className="take-check"><input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} />With my highlights at the end</label>
              <p className="muted small">For your own reading.{source?.previewOnly ? " Only the preview of this article was saved." : source?.url ? " Please don’t pass on articles you subscribe to." : ""}</p>
            </>
          )}
          <div aria-live="polite">
            {trouble ? <p className="danger small">{trouble}</p>
              : !bundle ? <p className="muted small">Getting it ready…</p>
              : target.id === "ereader" ? <p className="small">{source ? <>A book file of “<span dir="auto">{titleOf(source)}</span>”.</> : "That item isn’t in your library any more."}</p>
              : !ready ? <p className="small">There is nothing of this kind to take{target.id === "calendar" ? ". Only actions with a date or a reminder go into a calendar" : ""}.</p>
              : <p className="small">{found}{files.length > 1 ? ` · ${files.length.toLocaleString("en-GB")} files in one zip` : ` · ${first.name}`}</p>}
          </div>
          {preview && <pre className="take-preview" tabIndex={0} aria-label="Preview" dir="auto">{preview.length > 600 ? `${preview.slice(0, 600)}…` : preview}</pre>}
          {(target.id === "calendar" || target.id === "todoist") && open.length > 0 && <One actions={open} target={target.id} />}
          {target.id === "calendar" && <ReadingTime />}
        </div>
        <footer className="take-foot">
          <button type="button" className="btn primary" disabled={!ready || busy} onClick={() => void save()}><Icon name="download" />Save file</button>
          {target.id === "obsidian" && one && <button type="button" className="btn" disabled={busy} onClick={() => void obsidian()}><Icon name="external" />Open in Obsidian</button>}
          {one && <button type="button" className="btn" onClick={() => copyText(words, "Copied")}><Icon name="copy" />Copy</button>}
          {shareable && canShare(shareable) && <button type="button" className="btn" onClick={() => void navigator.share({ files: [shareable] }).catch(() => {})}><Icon name="share" />Share</button>}
        </footer>
      </div>
    </dialog>
  );
}

const SHOWN = 5;
/** One action at a time, through the other app's own form. */
function One({ actions, target }: { actions: Task[]; target: "calendar" | "todoist" }) {
  return (
    <details className="take-more">
      <summary>Send one action instead</summary>
      <ul className="take-one">
        {actions.slice(0, SHOWN).map((t) => (
          <li key={t.id}>
            <span dir="auto">{t.text}</span>
            {target === "todoist"
              ? <span><a className="btn sm ghost" href={todoistLink(t)} target="_blank" rel="noreferrer">Add to Todoist</a>
                {"share" in navigator && <button type="button" className="btn sm ghost" onClick={() => void navigator.share({ text: t.text }).catch(() => {})}>Share</button>}</span>
              : <span><a className="btn sm ghost" href={googleLink(t)} target="_blank" rel="noreferrer">Google Calendar</a><a className="btn sm ghost" href={outlookLink(t)} target="_blank" rel="noreferrer">Outlook</a></span>}
          </li>
        ))}
      </ul>
      {actions.length > SHOWN && <p className="muted small">The file holds all {actions.length.toLocaleString("en-GB")}.</p>}
    </details>
  );
}

function ReadingTime() {
  const [time, setTime] = useState("20:00");
  const [repeat, setRepeat] = useState<Task["repeat"]>("daily");
  const task = () => readingTime(time || "20:00", repeat);
  return (
    <details className="take-more">
      <summary>A time to read</summary>
      <div className="take-time">
        <label className="take-field">At<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="take-field">How often
          <select value={repeat} onChange={(e) => setRepeat(e.target.value as Task["repeat"])}>
            <option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Every week</option>
          </select>
        </label>
      </div>
      <p className="take-links">
        <button type="button" className="btn sm" onClick={() => downloadBlob(new Blob([calendarOf([{ task: task() }])], { type: "text/calendar;charset=utf-8" }), "time-to-read.ics")}>Calendar file</button>
        <a className="btn sm ghost" href={googleLink(task())} target="_blank" rel="noreferrer">Google Calendar</a>
        <a className="btn sm ghost" href={outlookLink(task())} target="_blank" rel="noreferrer">Outlook</a>
      </p>
      <p className="muted small">Outlook’s link takes no repeat: set that there, or use the file.</p>
    </details>
  );
}
