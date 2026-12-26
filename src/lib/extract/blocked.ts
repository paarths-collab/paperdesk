// Bot checks and block pages that arrive with a normal-looking HTML body.
import { countWords, flat } from "./text";

const TITLE = /^(just a moment|attention required|security (verification|check(point)?)|human verification|vercel security checkpoint|access denied|access to this page has been denied|accès restreint|acceso restringido|zugriff verweigert|request blocked|you have been blocked|your access has been blocked|pardon our interruption|are you a (robot|human)|robot check|bot (check|verification)|please verify|verify you are human|ddos-guard|one more step|captcha)/i;

// Text that only block and challenge pages show (Cloudflare, DataDome, PerimeterX/HUMAN, Akamai, Imperva, AWS WAF, Vercel).
const TEXT = [
  /checking (if the site connection is secure|your browser before accessing)/i,
  /enable javascript and cookies to continue/i,
  /please enable js and disable any ad ?blocker/i,
  /verify (that )?you are (a )?human|verifying you are human|confirm you are (a )?human/i,
  /press (&|and) hold/i,
  /your access has been blocked|you have been blocked|this website is using a security service to protect itself/i,
  /cloudflare ray id|performance (&|and) security by cloudflare/i,
  /incapsula incident id|request unsuccessful\. incapsula/i,
  /unusual traffic from your (computer|network)/i,
  /access to this page has been denied/i,
  /reference #\d+\.[0-9a-f]+/i,
  /vercel security checkpoint/i,
  /accès restreint|acceso restringido/i,
];
// Markup that only appears on challenge pages (not the analytics scripts normal pages carry).
const MARKUP = [
  /<script[^>]+src=["'][^"']*captcha-delivery\.com/i,
  /id=["']px-captcha["']/i,
  /id=["']challenge-(form|running|stage|error-text)["']/i,
  /window\._cf_chl_opt/i,
  /cf-browser-verification|cf-error-details/i,
  /AwsWafIntegration|awswaf\.com\/.*challenge/i,
  /_Incapsula_Resource/i,
];

/** Visible words in the page body (scripts and styles left out). */
function visibleText(doc: Document): string {
  const body = doc.body;
  if (!body) return "";
  const clone = body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("script, style, noscript, template, svg").forEach((n) => n.remove());
  return flat(clone.textContent);
}

/**
 * True for Cloudflare "Just a moment" / "Attention Required", DataDome or PerimeterX captchas, other bot
 * checks, and tiny pages that are nothing but a few links. Normal pages that merely load a challenge
 * script (Cloudflare's /cdn-cgi/challenge-platform on Wired, say) are not flagged. `own`: the page came from the
 * person's browser or from a file, not from the app fetching it.
 */
export function isBlockPage(doc: Document, html: string, own = false): boolean {
  const text = visibleText(doc);
  const words = countWords(text);
  if (words > 600) return false;
  const title = flat(doc.title);
  const head = html.slice(0, 300000);
  // A page from the person's own browser is one they have read: a title such as "Just a moment on the pier" is not enough
  // there, unless hardly anything stands under it.
  if (TITLE.test(title) && (!own || words < 60)) return true;
  if (words < 300 && TEXT.some((re) => re.test(text))) return true;
  if (words < 300 && MARKUP.some((re) => re.test(head))) return true;
  // Tiny link-only pages ("Click here to continue", a redirect stub). JS-rendered pages with a <noscript>
  // or og:description fallback are left for the extractor.
  if (words > 0 && words < 40) {
    const linkText = flat(Array.from(doc.body?.querySelectorAll("a") || []).map((a) => a.textContent || "").join(" "));
    if (linkText && countWords(linkText) >= words * 0.8 && !doc.querySelector("p")) return true;
  }
  return false;
}
