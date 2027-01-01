// The rules of "Save to Paperdesk" that need no browser: which addresses it accepts, what kind of page this is,
// and who may be given a page. Kept apart from the rest so that they can be tested (src/ui/extension.test.ts).

/** Ways to go on after saving, as Paperdesk names them in ?then=. Without one, Paperdesk shows the page first. */
export const WAYS = ["later", "read", "listen", "sentence"];

/** How long a page waits to be fetched: long enough to sign in to Paperdesk in between. */
export const KEEP_FOR = 10 * 60_000;

const LOCAL = new Set(["localhost", "127.0.0.1"]);

export function originOf(address) {
  try { return new URL(address).origin; } catch { return ""; }
}

/** The address of a Paperdesk as somebody types it → { origin }, or { problem } in words for them. */
export function checkAddress(typed) {
  const text = String(typed ?? "").trim();
  if (!text) return { problem: "Type the address of your Paperdesk." };
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? "" : /^(localhost|127\.0\.0\.1)(?=[:/]|$)/i.test(text) ? "http://" : "https://";
  let url;
  try { url = new URL(scheme + text); } catch { return { problem: "That doesn’t look like a web address." }; }
  if (url.username || url.password) return { problem: "Leave the name and password out of the address." };
  if (url.protocol === "http:" && !LOCAL.has(url.hostname)) return { problem: "Use an address that starts with https://. Plain http only works for a Paperdesk on this computer (localhost)." };
  if (!/^https?:$/.test(url.protocol) || !url.hostname || url.hostname.startsWith("[")) return { problem: "That doesn’t look like a web address." };
  return { origin: url.origin };
}

/** The one site the browser is asked to allow. Without the port: Firefox has none in these, so whoever answers is checked by its whole origin. */
export function sitePattern(origin) {
  const url = new URL(origin);
  return `${url.protocol}//${url.hostname}/*`;
}

/** The one-time key of a hand-over: 192 random bits, made of letters that can stand in an address. */
export function newKey() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll("+", "-").replaceAll("/", "_");
}
export const isKey = (key) => typeof key === "string" && /^[\w-]{32}$/.test(key);

/** Where Paperdesk picks up a page. */
export const captureAddress = (origin, key, then) =>
  `${origin}/#/capture?from=extension&key=${key}${WAYS.includes(then) ? `&then=${then}` : ""}`;
export const itemAddress = (origin, id) => `${origin}/#/read/${encodeURIComponent(id)}`;

/**
 * May this sender have the page of this hand-over (and report on it)? Only our own script, in the page itself (not
 * in a frame), on exactly the Paperdesk that was set up, in the very tab that was opened for it, and in time.
 */
export function mayHave(order, sender, { id, origin, now = Date.now() }) {
  return !!order && !!origin && now < order.until && sender.id === id && sender.frameId === 0
    && sender.tab?.id === order.tab && originOf(sender.url) === origin;
}

/**
 * What the person is looking at, as far as saving goes: a "page"; "paperdesk" itself; a "pdf", which has to be
 * uploaded; a "file" on this computer; the browser's "reader" view of a page; "locked": a site where the browser lets
 * no extension read, which is also how Firefox shows a PDF; or "closed": the browser's own pages, pictures and so on.
 * `seen` is what readable pages told about themselves (lookAtPage), or null.
 */
export function kindOf(address = "", seen, origin) {
  if (seen?.paperdesk || (origin && originOf(address) === origin)) return "paperdesk";
  if (seen?.pdf || /^application\/pdf/i.test(seen?.type ?? "") || /^[^?#]+\.pdf([?#]|$)/i.test(address)) return "pdf";
  if (/^file:/i.test(address)) return "file";
  if (/^(about:reader\?|read:)/i.test(address)) return "reader";
  if (!seen) return /^https?:/i.test(address) ? "locked" : "closed";
  return /^(text\/(html|plain|markdown)|application\/xhtml\+xml)/i.test(seen.type) ? "page" : "closed";
}
