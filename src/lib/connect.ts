// Other apps, on this device: what was sent to Paperdesk is taken out of the letter box and saved like anything
// added by hand, and what the person chose to send out (highlights for the feed, messages about what happened) is
// handed to the server while the app is open. Nothing goes out unless it was switched on on this device.
import { passageWords } from "./highlightWords";
import { dayKey, dayStart } from "./recall";
import { allHighlights, createFolder, docLocks, findBySource, getDoc, getSettings, listFolders, listHighlights, listDocs, putHighlights, saveDoc } from "./repo";
import { allTasks, dueCards, listCards } from "./study";
import { meaningOf } from "./meanings";
import { sharedUrl } from "./shareable";
import { apiFetch, canOpenWorkspace } from "./workspace";
import type { TakeIn } from "./inbox";
import type { Doc, ExtractResult, MeaningId } from "./types";
import type { NewDoc } from "./repo";

// ── Talking to the server ──

export async function connectApi<T>(path = "", method = "GET", body?: unknown): Promise<T> {
  let r: Response;
  try { r = await apiFetch("/api/connect" + path, { method, signal: AbortSignal.timeout(30_000), ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }); }
  catch { throw new Error("Couldn’t reach Paperdesk’s server. Check your connection and try again."); }
  const data = (await r.json().catch(() => null)) as { error?: string } | null;
  if (!r.ok || !data) throw new Error(data?.error ?? (r.status === 401 ? "Sign in again first." : "The server couldn’t do that. Try again."));
  return data as T;
}

// ── What this device sends out ──

export interface Choice { by: "all" | "meaning" | "tag"; value: string }
export interface Note { feed?: { choice: Choice; key: string; sent: string }; events?: { since: number } }
const NOTE = "reader:connect";
export const readNote = (): Note => { try { return (JSON.parse(localStorage.getItem(NOTE) ?? "null") as Note) ?? {}; } catch { return {}; } };
export const writeNote = (patch: Note): void => { try { localStorage.setItem(NOTE, JSON.stringify({ ...readNote(), ...patch })); } catch { /* storage is off: nothing is sent */ } };

const plain = (d: Doc | undefined) => ({ title: d?.title ?? "", author: d?.author ?? "", url: d ? sharedUrl(d) : "" });
/** Items kept away from AI, those in Trash too: nothing of them goes out to other services either. */
const keptAway = async () => new Set((await docLocks()).filter((d) => d.noAi).map((d) => d.id));

export async function feedItems(choice: Choice) {
  const [all, settings, away] = await Promise.all([allHighlights(), getSettings(), keptAway()]);
  const chosen = all.filter((h) => !away.has(h.docId)).filter((h) => choice.by === "all" || (choice.by === "tag" ? (h.tags ?? []).includes(choice.value) : meaningOf(h.color, settings.meanings) === (choice.value as MeaningId))).slice(0, 100);
  const docs = new Map<string, Doc | undefined>();
  for (const h of chosen) if (!docs.has(h.docId)) docs.set(h.docId, await getDoc(h.docId));
  return chosen.filter((h) => docs.get(h.docId) && !docs.get(h.docId)!.deleted).map((h) => ({ id: h.id, text: passageWords(h), note: h.note, tags: h.tags ?? [], at: h.created, ...plain(docs.get(h.docId)) }));
}

export interface Happened { id: string; type: string; at: number; data: Record<string, unknown> }
/** What happened on this device after `since`. Ids are the same however often it is asked. */
export async function happened(since: number, now = Date.now()): Promise<Happened[]> {
  const out: Happened[] = [];
  const [marked, listed, actions, away] = await Promise.all([allHighlights(), listDocs(), allTasks(), keptAway()]);
  const highlights = marked.filter((h) => !away.has(h.docId)), docs = listed.filter((d) => !away.has(d.id)), tasks = actions.filter((t) => !away.has(t.docId));
  const byId = new Map(docs.map((d) => [d.id, d]));
  const add = (type: string, id: string, at: number, data: Record<string, unknown>) => out.push({ type, id: `${type}:${id}`, at, data: { id, ...data } });
  for (const h of highlights) if (h.created > since && byId.has(h.docId)) add("highlight.created", h.id, h.created, { text: passageWords(h).slice(0, 4000), note: h.note.slice(0, 2000), tags: h.tags ?? [], ...plain(byId.get(h.docId)) });
  for (const d of docs) {
    if (d.addedAt > since) add("item.saved", d.id, d.addedAt, { ...plain(d), tags: d.tags });
    if (d.done && d.updatedAt > since) add("item.finished", d.id, d.updatedAt, plain(d));
  }
  for (const t of tasks) {
    const about = { text: t.text.slice(0, 2000), ...plain(byId.get(t.docId)) };
    if (t.created > since) add("task.created", t.id, t.created, about);
    if (t.done && t.doneAt > since) add("task.done", t.id, t.doneAt, about);
  }
  if (dayStart(now) > since) {
    const due = (await dueCards(now)).length, cards = (await listCards()).length;
    if (cards) add("day.review", dayKey(now), now, { text: due === 1 ? "1 flashcard waits for you." : `${due} flashcards wait for you.`, due });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 50);
}

/** Sends what is waiting to go out. */
export async function sendOut(now = Date.now()): Promise<void> {
  const note = readNote();
  if (note.feed) {
    const items = await feedItems(note.feed.choice), sent = JSON.stringify(items);
    const mark = `${sent.length}:${[...sent].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 0)}`;
    if (mark !== note.feed.sent) {
      await connectApi("/items", "POST", { items });
      writeNote({ feed: { ...note.feed, sent: mark } });
    }
  }
  if (note.events) {
    const events = await happened(note.events.since, now);
    if (!events.length) return;
    await connectApi("/events", "POST", { events });
    // With more than fit at once, go on from the last one sent.
    writeNote({ events: { since: events.length === 50 ? events[49].at : now } });
  }
}

let sending = false;
export function startConnect(): void {
  const look = () => {
    const note = readNote();
    if ((!note.feed && !note.events) || sending || !canOpenWorkspace() || navigator.onLine === false) return;
    sending = true;
    void sendOut().catch(() => { /* the next time */ }).finally(() => { sending = false; });
  };
  setTimeout(look, 8000);
  setInterval(look, 60_000);
  document.addEventListener("visibilitychange", look);
}

// ── What comes in ──

export interface Sent { url?: string; title?: string; text?: string; html?: string; markdown?: string; quote?: string; note?: string; folder?: string; read?: string; tags?: string[] }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function folderNamed(name: string): Promise<string> {
  const clean = name.trim().slice(0, 60);
  if (!clean) return "";
  const found = (await listFolders()).find((f) => !f.parentId && f.name.localeCompare(clean, undefined, { sensitivity: "base" }) === 0);
  return found ? found.id : (await createFolder(clean)).id;
}

/** The words, made into something to read. A link is fetched the usual way; a page that says no is kept as its link. */
async function resultOf(sent: Sent): Promise<ExtractResult> {
  const { extractArticle, fetchPage, sanitizeArticle } = await import("./extract");
  const { textOfHtml, countWords } = await import("./extract/text");
  const made = (html: string, title: string, extra: Partial<ExtractResult> = {}): ExtractResult => {
    const text = textOfHtml(html);
    return { title: title || text.split("\n")[0].slice(0, 100) || "Sent to Paperdesk", author: "", siteName: "", published: "", url: sent.url ?? "", html, text, words: countWords(text), leadImage: "", previewOnly: false, extractor: "sent", notes: [], ...extra };
  };
  if (sent.html) return made(sanitizeArticle(sent.html, sent.url), sent.title ?? "");
  if (sent.markdown) { const { markdownHtml } = await import("./import/markdown"); return made(sanitizeArticle(await markdownHtml(sent.markdown)), sent.title ?? ""); }
  if (sent.text) { const { textToResult } = await import("./extract/paste"); const r = textToResult(sent.text, sent.title); return { ...r, url: sent.url ?? "" }; }
  if (sent.url) {
    try {
      const page = await fetchPage(sent.url), r = await extractArticle(page.html, page.url);
      return { ...r, url: r.url || page.url };
    } catch (e) {
      // No server or no connection: the letter waits and is tried again. Anything else will not get better.
      if ((e as { code?: string }).code === "no-server") throw e;
      return made(`<p><a href="${esc(sent.url)}">${esc(sent.url)}</a></p>`, sent.title ?? sent.url, { previewOnly: true });
    }
  }
  return made(`<blockquote><p>${esc(sent.quote ?? "")}</p></blockquote>`, sent.title ?? "");
}

async function mark(doc: Doc, sent: Sent, id: string): Promise<void> {
  if (!sent.quote) return;
  const { findQuote } = await import("./quotes");
  // Over the text as the reader's page has it, where highlights are counted.
  const text = new DOMParser().parseFromString(doc.html, "text/html").body.textContent ?? "";
  const at = findQuote(text, sent.quote);
  if (!at || (await listHighlights(doc.id)).some((h) => h.id === id)) return;
  const [start, end] = at;
  // (Written as every import writes: what arrives under this id is taken in.)
  await putHighlights([{ id, docId: doc.id, color: "yellow", note: sent.note ?? "", start, end, text: text.slice(start, end), prefix: text.slice(Math.max(0, start - 32), start), suffix: text.slice(end, end + 32), tags: [], created: 0, updatedAt: 0, deleted: false }]);
}

/** Saves what a file or a message holds. Its ids come from the letter's, so two devices make the same rows. */
export const takeSent: TakeIn = async (letter, bytes) => {
  const id = `in-${letter.id}`, name = typeof letter.meta.file === "string" ? letter.meta.file : "";
  if (name) {
    const { importFile } = await import("./import");
    const file = new File([bytes as BlobPart], name), made = await importFile(file);
    if (await findBySource(made.sourceKey)) return;
    const r = made.result;
    await saveDoc({ id, kind: made.kind, title: r.title, author: r.author, siteName: r.siteName, url: r.url, sourceKey: made.sourceKey, html: r.html, text: r.text, words: r.words, leadImage: r.leadImage, published: r.published, summary: made.summary, genre: made.genre || "General", tags: made.tags, userSet: {}, previewOnly: r.previewOnly, extractor: r.extractor, lang: r.lang });
    return;
  }
  const sent = JSON.parse(new TextDecoder().decode(bytes)) as Sent;
  const { sourceKeyForUrl } = await import("./extract/url");
  // Words of their own are not "the page at that address", however they say where they are from.
  const link = sent.url && !sent.text && !sent.html && !sent.markdown ? sourceKeyForUrl(sent.url) : "";
  let doc = link ? await findBySource(link) : undefined;
  if (!doc) {
    const r = await resultOf(sent);
    const key = sent.url && !sent.text && !sent.html && !sent.markdown ? sourceKeyForUrl(r.url || sent.url) : "";
    doc = (key ? await findBySource(key) : undefined);
    if (!doc) {
      const { classify } = await import("./extract/classify");
      let sorted = { genre: "General", tags: [] as string[], summary: "" };
      try { sorted = classify({ title: r.title, text: r.text.slice(0, 80_000) }); } catch { /* unsorted */ }
      const fresh: NewDoc = { id, kind: "article", title: r.title, author: r.author, siteName: r.siteName, url: r.url, sourceKey: key, html: r.html, text: r.text, words: r.words, leadImage: r.leadImage, published: r.published, summary: sorted.summary, genre: sorted.genre, tags: [...new Set([...(sent.tags ?? []), ...sorted.tags])], userSet: sent.tags?.length ? { tags: true } : {}, previewOnly: r.previewOnly, extractor: r.extractor, lang: r.lang, folderId: await folderNamed(sent.folder ?? "") };
      doc = await saveDoc(fresh);
    }
  }
  await mark((await getDoc(doc.id)) ?? doc, sent, id);
};
