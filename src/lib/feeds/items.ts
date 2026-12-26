// What can be done with one item of a followed source: read it (without filling the library), save it, get the
// whole article, put it aside.
import { fetchPage } from "../extract/fetch";
import { countWords, textOfHtml } from "../extract/text";
import { sourceKeyForUrl } from "../extract/url";
import { findBySource, listFolders, getDoc } from "../repo";
import type { Doc } from "../types";
import { getPaper } from "./arxiv";
import { arxivId } from "./arxiv-id";
import { dropLoose, keepLoose, putLoose } from "./loose";
import { changeState, getTexts, type Following, type ListItem } from "./store";

const keyFor = (item: ListItem) => {
  if (!item.link) return `feed:${item.docId}`;
  try { return sourceKeyForUrl(item.link); } catch { return `feed:${item.docId}`; }
};

async function docFor(source: Following, item: ListItem, html: string): Promise<Doc> {
  const text = textOfHtml(html), now = Date.now();
  const folder = source.folderId && (await listFolders()).some((f) => f.id === source.folderId) ? source.folderId : "";
  return {
    id: item.docId, kind: "article", title: item.title, author: item.authors.join(", "), siteName: source.title, url: item.link,
    sourceKey: keyFor(item), html, text, words: countWords(text), leadImage: "", published: item.published ? new Date(item.published).toISOString().slice(0, 10) : "",
    summary: "", genre: "General", tags: source.tag ? [source.tag] : [], userSet: {}, previewOnly: !item.full, folderId: folder,
    extractor: "feed", lang: item.lang || undefined, addedAt: now, openedAt: 0, progress: 0, done: false, updatedAt: now, deleted: false,
  };
}

const mark = (feedId: string, key: string, change: Partial<ListItem>) =>
  changeState(feedId, (s) => { s.items = s.items.map((i) => (i.key === key ? { ...i, ...change } : i)); });

/** The id to open in the reader. */
export async function openItem(source: Following, item: ListItem): Promise<string> {
  await mark(source.id, item.key, { openedAt: Date.now() });
  const held = (await getDoc(item.docId)) ?? (await findBySource(keyFor(item)));
  if (held) return held.id;
  const html = (await getTexts(source.id))[item.key] ?? "";
  await putLoose({ doc: await docFor(source, item, html), feedId: source.id, key: item.key });
  return item.docId;
}

/** "Save for later": into the library. */
export async function saveItem(source: Following, item: ListItem): Promise<string> {
  const id = await openItem(source, item);
  if (id === item.docId) await keepLoose(id);
  else await mark(source.id, item.key, { saved: true });
  return id;
}

/** Puts items aside, or brings them back (Undo). */
export async function setHidden(feedId: string, keys: string[], hidden: boolean): Promise<void> {
  const wanted = new Set(keys);
  const state = await changeState(feedId, (s) => { s.items = s.items.map((i) => (wanted.has(i.key) ? { ...i, hidden } : i)); });
  if (hidden) await dropLoose(state.items.filter((i) => wanted.has(i.key)).map((i) => i.docId));
}

export const SUBSCRIBERS = "The publisher keeps the rest for subscribers. Open it there and save it with the browser button.";

/** Fetches the whole article in place of the teaser the feed sent. The link to the original stays. */
export async function fetchFull(source: Following, item: ListItem, signal?: AbortSignal): Promise<ListItem> {
  const paper = arxivId(item.link);
  let html: string;
  if (paper) html = (await getPaper(paper, { signal })).html;
  else {
    const page = await fetchPage(item.link, { signal });
    const { extractArticle } = await import("../extract/article");
    const found = await extractArticle(page.html, page.url);
    if (found.previewOnly) throw new Error(SUBSCRIBERS);
    html = found.html;
  }
  const text = textOfHtml(html);
  // Less than the feed already gave is no whole article.
  if (countWords(text) <= item.words) throw new Error(SUBSCRIBERS);
  const full = { ...item, full: true, words: countWords(text) };
  await changeState(source.id, (s, texts) => {
    texts[item.key] = html;
    s.items = s.items.map((i) => (i.key === item.key ? full : i));
  });
  await putLoose({ doc: await docFor(source, full, html), feedId: source.id, key: item.key });
  return full;
}
