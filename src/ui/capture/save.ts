// From what was captured to an item in the library. Captures with a preview use the first half (prepare) and leave
// the rest to the DraftEditor; when the person already pressed Save, captureNow does both.
import type { Doc, ExtractResult } from "../../lib/types";
import type { Draft } from "../DraftEditor";
import { textToResult } from "../../lib/extract/index";
import { classify, extractArticle, extractPasted, fetchPage, findBySource, findDoubles, saveDoc } from "../deps";
import { saidDouble } from "../draft-logic";
import { errorCode, messageFor } from "../errors";
import { keyForLink } from "../Add";
import { hostOf, type Captured } from "../capture-logic";

export type Prepared = { draft: Draft; known?: undefined } | { known: Doc; draft?: undefined };

const known = async (key: string) => (key ? await findBySource(key).catch(() => undefined) : undefined);

function draftOf(result: ExtractResult, sourceKey: string, kick = "Captured"): Prepared {
  return { draft: { result, kind: "article", sourceKey, kick: `${kick} · ${result.siteName || hostOf(result.url) || "your browser"}` } };
}

/** Words that were chosen by a person: nothing to look for, only to tidy up. */
const asTheyAre = async (from: Captured, title: string): Promise<ExtractResult> => (from.plain
  ? { ...textToResult(from.html, title), url: from.url, siteName: hostOf(from.url) || "Shared" }
  : extractPasted(from.html, from.url || undefined));

/** Reads what was captured. Says so when it is in the library already, instead of adding it twice. */
export async function prepare(from: Captured): Promise<Prepared> {
  if (from.part === "selection") {
    // A part is an item of its own: it must not stand in the way of saving the whole page later.
    const title = from.title && `${from.title} (selected part)`, r = await asTheyAre(from, title);
    return draftOf({ ...r, title: title || r.title }, "", "Selected words");
  }
  const key = keyForLink(from.url);
  const twin = await known(key);
  if (twin) return { known: twin };
  if (from.part === "link") {
    const page = await fetchPage(from.url);
    const r = await extractArticle(page.html, page.url);
    const url = r.url || page.url, finalKey = keyForLink(url);
    const again = finalKey === key ? undefined : await known(finalKey); // the link led on to a page that is saved
    return again ? { known: again } : draftOf({ ...r, title: r.title || from.title, url }, finalKey, "Article");
  }
  const r = from.url && !from.plain ? await extractArticle(from.html, from.url, true) : await asTheyAre(from, from.title);
  return draftOf({ ...r, title: r.title || from.title, url: r.url || from.url }, key);
}

/** Saves it as it was read, sorted by the simple rules: no AI, because nobody asked for it. */
export function saveDraft({ result: r, kind, sourceKey }: Draft): Promise<Doc> {
  let sorted = { genre: "General", tags: [] as string[], summary: "" };
  try { sorted = classify({ title: r.title, text: r.text }); } catch { /* unsorted then */ }
  return saveDoc({
    kind, title: r.title || "Untitled", author: r.author, siteName: r.siteName, url: r.url, sourceKey, html: r.html, text: r.text,
    words: r.words, leadImage: r.leadImage, published: r.published, summary: sorted.summary, genre: sorted.genre, tags: sorted.tags,
    userSet: {}, previewOnly: r.previewOnly, extractor: r.extractor, lang: r.lang, folderId: "",
  });
}

/** Something in the library that what was just saved looks like. */
export interface Like { id: string; said: string }
export type Outcome = { state: "saved" | "known"; doc: Doc; like?: Like } | { state: "failed"; why: string };

/** One press saves all the same, but a double is told, as the preview tells it. */
async function likeness(doc: Doc): Promise<Like | undefined> {
  try {
    const [first] = await findDoubles(doc);
    return first && { id: first.doc.id, said: await saidDouble(first.doc) };
  } catch { return undefined; } // a hint only
}

/** Failures of a link that the person's own browser can get around. */
const OPEN_IT = new Set(["blocked", "robots", "too-big", "timeout"]);

/** What to tell somebody whose capture failed: what happened, and what to do from here. */
export function whyNot(from: Captured, err: unknown): string {
  const code = errorCode(err);
  if (code === "no-article" && from.part === "page") return "Paperdesk couldn’t find an article on this page. Select the words you want there and save only the selection.";
  if (from.part === "link" && code && OPEN_IT.has(code)) return `This site didn’t let Paperdesk download the page. ${from.shared ? "Open it, select the words you want and share those with Paperdesk." : "Open it in your browser, where you can see it, and save it from there."}`;
  if (from.part === "link" && code === "no-server") return "Saving a link needs the Paperdesk server, which can’t be reached right now. Try again when you’re online.";
  // These screens offer "Try again" with what they hold; reloading the page would lose it.
  return messageFor(err).replace("reload the page, ", "");
}

/** Saves at once, for somebody who already pressed Save. */
export async function captureNow(from: Captured): Promise<Outcome> {
  try {
    const { draft, known: doc } = await prepare(from);
    if (doc) return { state: "known", doc };
    const saved = await saveDraft(draft);
    return { state: "saved", doc: saved, like: await likeness(saved) };
  } catch (err) {
    return { state: "failed", why: whyNot(from, err) };
  }
}
