// Links in a letter. A link to read loses what only tells the sender who is reading; a link that does something
// (unsubscribe, confirm, sign in) stays exactly as it is, and Paperdesk never opens one by itself. Nothing here asks
// the sender's server anything: even looking at where a link leads counts there as a click.

const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_.*|_hs.*|hsCtaTracking|mkt_tok|vero_.*|oly_.*|ck_subscriber_id|ref|ref_src|ref_url|s_cid|igshid)$/i;
/** Substack adds these to every link; some sign the reader in. */
const PERSONAL = ["token", "isFreemail", "freeSignupEmail", "r", "publication_id", "post_id", "triedRedirect"];
export const ACTION = /unsubscribe|unsub\b|opt[-_ ]?out|disable_email|confirm|verify|activate|preferences|manage|log[-_ ]?in|sign[-_ ]?in|magic|subscribe|vf-/i;

const web = (s: string): URL | null => {
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; }
};
const base64 = (s: string): string => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
};

/** Where a wrapped link leads, when the address itself says so; else null. */
export function unwrapOnce(href: string): string | null {
  const u = web(href);
  if (!u) return null;
  let m: RegExpExecArray | null;
  try {
    if (u.hostname === "substack.com" && (m = /^\/redirect\/2\/([\w-]+)/.exec(u.pathname))) return web((JSON.parse(base64(m[1])) as { e?: string }).e ?? "")?.href ?? null;
    if (/^click\.convertkit-mail\d*\.com$/.test(u.hostname) && (m = /\/([A-Za-z0-9_+=-]+)$/.exec(u.pathname))) return web(base64(m[1]))?.href ?? null;
  } catch { return null; }
  return null;
}

export const isActionLink = (href: string, words = "", listed: readonly string[] = []): boolean => {
  const inner = unwrapOnce(href) ?? href, u = web(inner);
  return listed.includes(href) || listed.includes(inner) || ACTION.test(words) || (!!u && ACTION.test(u.pathname));
};

/** The link as it is kept: "" when it isn't one to a web page or an address. */
export function cleanLink(href: string, words = "", listed: readonly string[] = []): string {
  if (/^mailto:/i.test(href)) return href;
  if (!web(href)) return "";
  if (isActionLink(href, words, listed)) return href;
  let now = href, wrapped = 0;
  for (let next: string | null; wrapped < 5 && (next = unwrapOnce(now)); wrapped++) now = next;
  const u = web(now)!;
  const personal = wrapped > 0 || /(^|\.)substack\.com$/.test(u.hostname) || u.searchParams.has("publication_id");
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k) || (personal && PERSONAL.includes(k))) u.searchParams.delete(k);
  return u.href;
}
