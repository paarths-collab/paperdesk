// Following a source from whatever was typed: the address itself, the feed links a page names, the addresses
// known services use, then a short list of usual places.
import { NotAFeed, parseFeed, type ParsedFeed } from "./parse";
import { AskError, getFeed, type GetFeed } from "./server";
import { resolve } from "./xml";

export interface Found {
  url: string;
  title: string;
  /** Read already, when it was the thing that was fetched. */
  feed?: ParsedFeed;
}

export const REDDIT = "Reddit ended its feeds in November 2026, so it can’t be followed.";
export const YOUTUBE = "YouTube’s terms don’t allow apps to read its channel feeds, so Paperdesk doesn’t follow YouTube.";
export const NOTHING = "No feed was found there. Try the address of the blog or newsletter itself.";

/** "cs.AI", "math.QA", "hep-th", with "+" for several. */
const CATEGORY = /^(?:(?:cs|econ|eess|math|nlin|physics|q-bio|q-fin|stat|astro-ph|cond-mat)(?:\.[A-Za-z-]{2,})?|gr-qc|hep-ex|hep-lat|hep-ph|hep-th|math-ph|nucl-ex|nucl-th|quant-ph)(?:\+[a-z-]+(?:\.[A-Za-z-]+)?)*$/;

/** What was typed, as a web address. "" when it can't be one. */
export function addressOf(typed: string): string {
  let t = typed.trim().replace(/^feed:(\/\/)?/i, "");
  if (!t || /\s/.test(t)) return "";
  if (!/^https?:\/\//i.test(t)) t = "https://" + t;
  try { const u = new URL(t); return u.hostname.includes(".") ? u.href : ""; } catch { return ""; }
}

/** Addresses known services publish their feeds at, so the page needn't be asked. */
export function knownFeeds(typed: string): Found[] {
  const category = /^(?:arxiv:)?([^\s/]+)$/i.exec(typed.trim())?.[1] ?? "";
  if (CATEGORY.test(category)) return [{ url: `https://rss.arxiv.org/atom/${category}`, title: `arXiv ${category}` }];
  const address = addressOf(typed);
  if (!address) return [];
  const u = new URL(address), host = u.hostname.replace(/^www\./, ""), path = u.pathname.split("/").filter(Boolean);
  const one = (url: string, title = "") => [{ url, title }];
  if (host === "arxiv.org" && path[0] === "list" && path[1]) return one(`https://rss.arxiv.org/atom/${path[1]}`, `arXiv ${path[1]}`);
  if (host === "medium.com" && path[0] && path[0] !== "feed") return one(`https://medium.com/feed/${path[0]}`);
  if (host.endsWith(".medium.com")) return one(`https://${host}/feed`);
  if (host.endsWith(".substack.com")) return one(`https://${host}/feed`);
  if (host === "buttondown.com" && path[0]) return one(`https://buttondown.com/${path[0]}/rss`);
  if (host === "github.com" && path.length === 1) return one(`https://github.com/${path[0]}.atom`);
  if (host === "github.com" && path.length >= 2 && !/\.atom$/.test(u.pathname)) {
    const repo = `${path[0]}/${path[1]}`;
    return ["releases", "commits", "tags"].map((k) => ({ url: `https://github.com/${repo}/${k}.atom`, title: `${repo}: ${k}` }));
  }
  if (host.endsWith("wikipedia.org") && !u.search) {
    const site = host === "wikipedia.org" ? "en.wikipedia.org" : u.hostname.replace(".m.", ".");
    return one(`https://${site}/w/api.php?action=featuredfeed&feed=featured&feedformat=atom`, "Wikipedia: featured article of the day");
  }
  return [];
}

/** The feeds a page names in its head. */
export function linkedFeeds(html: string, pageUrl: string): Found[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const base = resolve(doc.querySelector("base[href]")?.getAttribute("href"), pageUrl) || pageUrl;
  const found = new Map<string, Found>();
  for (const l of Array.from(doc.querySelectorAll('link[rel~="alternate"][href]'))) {
    const type = (l.getAttribute("type") ?? "").toLowerCase();
    if (!/^application\/(rss\+xml|atom\+xml|feed\+json|json)$/.test(type)) continue;
    const url = resolve(l.getAttribute("href"), base);
    if (url && !url.includes("/wp-json/") && !found.has(url)) found.set(url, { url, title: (l.getAttribute("title") ?? "").trim() });
  }
  return [...found.values()];
}

const PLACES = ["feed/", "rss/", "atom.xml", "feed.xml", "rss.xml", "index.xml", "feed.atom", "index.rss", "rss/feed.xml"];

export function usualPlaces(pageUrl: string): string[] {
  const u = new URL(pageUrl);
  const folder = new URL(u.pathname.endsWith("/") ? u.pathname : u.pathname.replace(/[^/]*$/, ""), u).href;
  const roots = [...new Set([folder, u.origin + "/"])];
  return roots.flatMap((r) => PLACES.map((p) => r + p));
}

export interface FindOptions {
  get?: GetFeed;
  signal?: AbortSignal;
  /** Between two requests to one site (milliseconds). */
  pause?: number;
}

async function tryFeed(url: string, get: GetFeed, signal?: AbortSignal): Promise<{ found?: Found; page?: { html: string; url: string } }> {
  const answer = await get(url, {}, signal);
  if (answer.status !== 200) return {};
  try {
    const feed = parseFeed(answer.text, answer.url);
    return { found: { url: answer.moved ? answer.url : url, title: feed.title, feed } };
  } catch (e) {
    if (!(e instanceof NotAFeed)) throw e;
    return { page: { html: answer.text, url: answer.url } };
  }
}

/**
 * What can be followed at this address. One result can be followed at once; several are for the person to choose.
 * Throws an Error with a sentence when there is nothing.
 */
export async function findFeeds(typed: string, { get = getFeed, signal, pause = 1200 }: FindOptions = {}): Promise<Found[]> {
  const known = knownFeeds(typed);
  const address = addressOf(typed);
  const host = address ? new URL(address).hostname : "";
  if (/(^|\.)reddit\.com$|^redd\.it$/i.test(host)) throw new Error(REDDIT);
  if (/(^|\.)(youtube\.com|youtu\.be)$/i.test(host)) throw new Error(YOUTUBE);
  if (known.length > 1) return known;
  if (known.length === 1) {
    const { found } = await tryFeed(known[0].url, get, signal);
    if (found) return [{ ...found, title: found.title || known[0].title }];
  }
  if (!address) throw new Error(NOTHING);
  const wait = () => new Promise((done) => setTimeout(done, pause));
  const first = await tryFeed(address, get, signal);
  if (first.found) return [first.found];
  const page = first.page;
  if (page) {
    const linked = linkedFeeds(page.html, page.url);
    if (linked.length > 1) return linked;
    if (linked.length === 1) {
      await wait();
      const { found } = await tryFeed(linked[0].url, get, signal);
      if (found) return [found];
    }
  }
  for (const place of usualPlaces(page?.url ?? address)) {
    await wait();
    signal?.throwIfAborted();
    try {
      const { found } = await tryFeed(place, get, signal);
      if (found) return [found];
    } catch (e) {
      // One place that can't be reached says nothing about the next; a refusal or no server does.
      if (e instanceof AskError && (e.code === "no-server" || e.code === "blocked")) throw e;
    }
  }
  throw new Error(NOTHING);
}
