// "Capture from my browser": the page you're looking at is sent to Paperdesk's #/capture screen. Four ways in, each
// with its own check, and nothing is taken that didn't come through one of them:
//
// Bookmarklet (computer browsers): opens `${origin}/#/capture` in a new window. That window tells its opener
// "reader-ready"; the bookmarklet checks the message really came from Paperdesk (event.origin and event.source)
// and answers with { type: "reader-capture", html, url, title }, addressed to Paperdesk's origin only.
// Paperdesk accepts the page only from the window that opened it, and only when the page's own address has the
// same origin as the sender, so another site can't pose as a page it isn't.
//
// Browser extension (extension/README.md): opens #/capture?from=extension&key=<one-time key>. Its script on this page
// answers for that key only, from this very window (acceptHandOver). Only this way may save at once (?then=): the
// person already pressed Save in the extension.
//
// iPhone/iPad Shortcut: the Shortcut copies the page (with a "reader-url" comment on the first line) and
// opens #/capture?from=clipboard, where "Paste captured page" reads it back.
//
// Share menu (Android, public/manifest.webmanifest): opens /?share-url=…, which becomes #/capture?from=share
// (sharedRoute). Any site could open such an address, so nothing is fetched or saved until the person presses.

export interface CapturedPage {
  html: string;
  url: string;
  title: string;
}

/** What was captured: a whole page, a part of one, or only a link (then `html` is empty). */
export interface Captured extends CapturedPage {
  part: "page" | "selection" | "link";
  /** `html` is plain text, as it is: a text file, or words from another app. */
  plain?: boolean;
  /** It came from the share menu, which can bring the words of a page too. */
  shared?: boolean;
}

export const MAX_CAPTURE = 20 * 1024 * 1024; // characters

/** The bookmarklet, as a javascript: URL. Kept small and dependency-free; runs on any page. */
export function bookmarkletCode(origin: string): string {
  const O = JSON.stringify(origin);
  const src = `(function(){var O=${O};var d=document,m={type:"reader-capture",html:d.documentElement.outerHTML,url:location.href,title:d.title};` +
    `var w=window.open(O+"/#/capture","_blank");` +
    // Popup blocked, or the site cut the link between the windows: copy the page instead (still inside the click).
    `if(!w||w.closed){var t="<!-- reader-url: "+location.href+" -->\\n"+m.html;` +
    `(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){alert("This site wouldn't let Paperdesk open a window, so the page was copied instead. Open Paperdesk, go to Capture and press Paste captured page.")},function(){alert("This site blocks Paperdesk's capture. Copy the article and use Paste in Paperdesk instead.")});return}` +
    `function h(e){if(e.origin===O&&e.source===w&&e.data==="reader-ready"){removeEventListener("message",h);w.postMessage(m,O)}}` +
    `addEventListener("message",h)})();`;
  return "javascript:" + encodeURIComponent(src).replace(/%20/g, " ");
}

/** The JavaScript for the Shortcut's "Run JavaScript on Web Page" step. */
export const SHORTCUT_SCRIPT = 'completion("<!-- reader-url: " + location.href + " -->\\n" + document.documentElement.outerHTML);';

const httpOrigin = (url: string): string | null => {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
};

export const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** Accept a captured page only from the window that opened us, sent by a page whose address matches the
 *  sender's origin. Returns the page, or null for anything else. */
export function acceptCapture(
  e: { origin: string; source: unknown; data: unknown },
  opener: unknown,
): CapturedPage | null {
  if (!opener || e.source !== opener) return null;
  const d = e.data as Partial<CapturedPage> & { type?: unknown };
  if (!d || typeof d !== "object" || d.type !== "reader-capture") return null;
  if (typeof d.html !== "string" || !d.html.trim() || d.html.length > MAX_CAPTURE) return null;
  if (typeof d.url !== "string") return null;
  const origin = httpOrigin(d.url);
  if (!origin || origin !== e.origin) return null;
  return { html: d.html, url: d.url, title: typeof d.title === "string" ? d.title.slice(0, 500) : "" };
}

/** The extension's one-time key: 192 random bits (newKey in extension/shared.js). */
export const isHandOverKey = (key: string) => /^[\w-]{32}$/.test(key);

/**
 * What the extension's script on this page answered for our key: the page, or "gone" when it has none for it (any
 * more). Null for everything else: another window or site, another key, or something that isn't a page. The script
 * runs in this window, so a message from any other one, whatever it claims, isn't it.
 */
export function acceptHandOver(
  e: { origin: string; source: unknown; data: unknown },
  key: string,
  here: { window: unknown; origin: string },
): Captured | "gone" | null {
  if (e.source !== here.window || e.origin !== here.origin || !isHandOverKey(key)) return null;
  const d = e.data as { type?: unknown; key?: unknown; page?: Partial<Record<keyof Captured, unknown>> } | null;
  if (!d || typeof d !== "object" || d.key !== key) return null;
  if (d.type === "paperdesk-gone") return "gone";
  const p = d.type === "paperdesk-page" ? d.page : null;
  if (!p || typeof p !== "object" || typeof p.url !== "string" || !httpOrigin(p.url)) return null;
  const title = typeof p.title === "string" ? p.title.slice(0, 500) : "";
  if (p.part === "link") return { part: "link", url: p.url, title, html: "" };
  if (p.part !== "page" && p.part !== "selection") return null;
  if (typeof p.html !== "string" || !p.html.trim() || p.html.length > MAX_CAPTURE) return null;
  return { part: p.part, url: p.url, title, html: p.html, plain: p.plain === true };
}

/** A page copied by the Shortcut (or the bookmarklet's backup): "<!-- reader-url: … -->" then the HTML. */
export function parseClipboardCapture(text: string): CapturedPage | null {
  const t = (text || "").trim();
  if (!t || t.length > MAX_CAPTURE) return null;
  let url = "";
  let html = t;
  const m = /^<!--\s*reader-url:\s*(\S+)\s*-->\s*/.exec(t);
  if (m) {
    url = httpOrigin(m[1]) ? m[1] : "";
    html = t.slice(m[0].length);
  }
  if (!/^<|<(html|body|article|p)\b/i.test(html)) return null; // not a web page
  if (!url) {
    // Fall back to the page's own idea of its address.
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const c = doc.querySelector('link[rel="canonical"]')?.getAttribute("href") || doc.querySelector('meta[property="og:url"]')?.getAttribute("content") || "";
      if (httpOrigin(c)) url = c;
    } catch { /* no address then */ }
  }
  const title = (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] || "").trim();
  return { html, url, title };
}

// ── The phone's share menu ───────────────────────────────────────────

/** "/?share-url=…&share-text=…" → "#/capture?from=share&url=…&text=…", or null when nothing was shared. */
export function sharedRoute(search: string): string | null {
  const from = new URLSearchParams(search), to = new URLSearchParams({ from: "share" });
  if (![...from.keys()].some((name) => /^share-(title|text|url)$/.test(name))) return null;
  for (const name of ["title", "text", "url"]) {
    const value = from.get(`share-${name}`)?.trim();
    if (value) to.set(name, value);
  }
  return `#/capture?${to}`;
}

/** The first web address in some words, without the full stop or bracket after it. */
export function linkIn(words: string): string {
  const found = /\b(?:https?:\/\/|www\.)[^\s<>"“”«»]+/i.exec(words)?.[0] ?? "";
  let link = found.replace(/[.,;:!?'’”»…\]]+$/, "");
  // "(see https://…/Paper)" closes a bracket that isn't the link's; "…/Paper_(craft)" does.
  while (link.endsWith(")") && link.split("(").length < link.split(")").length) link = link.slice(0, -1).replace(/[.,;:!?'’”»…\]]+$/, "");
  const full = (/^www\./i.test(link) ? `https://${link}` : link).replace(/#?:~:text=.*$/, ""); // Chrome's link to the very words
  return httpOrigin(full) ? full : "";
}

/** Words shared around a link are worth offering on their own from this many. */
const ENOUGH_WORDS = 12;
/**
 * What another app shared: the link in it (Android puts it anywhere: in the text, sometimes in the title), and the
 * words, when there is no link or when they are more than a title.
 */
export function sharedThings(params: URLSearchParams): { link?: Captured; words?: Captured } {
  const title = (params.get("title") || "").trim(), text = (params.get("text") || "").trim();
  const url = linkIn(params.get("url") || "") || linkIn(text) || linkIn(title);
  const words = text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ").replace(/[ \t]+/g, " ").trim();
  const name = linkIn(title) ? "" : title;
  const link: Captured | undefined = url ? { part: "link", url, title: name || (words.length <= 200 ? words.replace(/\s+/g, " ") : ""), html: "", shared: true } : undefined;
  if (!url) return words || name ? { words: { part: "page", url, title: words && name, html: words || name, plain: true } } : {};
  if (!words) return { link };
  return words.split(/\s+/).length < ENOUGH_WORDS ? { link } : { link, words: { part: "selection", url, title: name, html: words, plain: true } };
}

/** A button for somebody's own page: it opens the page in the reader's Paperdesk, whose address it asks for once.
 *  There is no central Paperdesk to send people to. */
export const readInButton = (): string =>
  `<button onclick="var k='paperdesk',h=localStorage.getItem(k)||prompt('Your Paperdesk address (https://…)');if(h&&/^https:\\/\\/[^/]+/.test(h)){h=h.match(/^https:\\/\\/[^/]+/)[0];localStorage.setItem(k,h);window.open(h+'/#/add?url='+encodeURIComponent(location.href),'_blank')}">Read in Paperdesk</button>`;
