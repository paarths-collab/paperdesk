import { ReaderError, type ReaderErrorCode } from "../lib/types";

/** What to tell the person for each error code, in plain English. */
export const ERROR_MESSAGES: Record<ReaderErrorCode, string> = {
  blocked:
    "This site turned Paperdesk away (it blocks automatic downloads or asked for a login). Open the page in your browser and use Capture from my browser, or copy the article and use Paste.",
  robots:
    "This site asks apps like Paperdesk not to download its pages, so Paperdesk didn’t. Open it in your browser and use Capture from my browser, or use Paste.",
  "not-public": "That address is a private or local one, so Paperdesk can’t open it. Check the link.",
  "not-html": "That link isn’t a web page (it may be a PDF or another file). Download the file, then use Upload a file.",
  "too-big": "That page is too large for Paperdesk to download. Try Capture from my browser, or copy the article and use Paste.",
  timeout: "The site took too long to answer. Try again in a moment, or use Paste.",
  network: "Paperdesk couldn’t reach that site. Check the link and your connection, then try again.",
  "no-article": "Paperdesk got the page but couldn’t find an article in it. Copy the article from the site and use Paste instead.",
  "no-server": "Adding by link needs the Paperdesk server, which isn’t reachable right now. Paste the article instead.",
  quota: "This device’s storage is full, so Paperdesk couldn’t save. Remove saved pictures or old voice recordings, or free up space, then try again.",
  unauthorized: "Enable Private API access in Settings, or use the local app at localhost.",
  "bad-url": "That doesn’t look like a web address. Check the link: it should start with https://",
};

function codeOf(err: unknown): ReaderErrorCode | null {
  if (err instanceof ReaderError) return err.code;
  // Errors from another copy of the module (or plain objects) still carry a code.
  const c = (err as { code?: unknown } | null)?.code;
  return typeof c === "string" && c in ERROR_MESSAGES ? (c as ReaderErrorCode) : null;
}

export function errorCode(err: unknown): ReaderErrorCode | null {
  return codeOf(err);
}

/** A part of the app that is loaded when it is needed didn't come: no connection, or a newer version has replaced it. */
const PART_MISSING = /dynamically imported module|importing a module script|unable to preload css/i;

const isSentence = (m: string) => m.length >= 20 && m.length <= 400 && /\s/.test(m) && /[.!?…)]$/.test(m) && !/^(?:[A-Z][a-z]+)?Error\b|\b(?:undefined|null|NaN)\b|at \S+:\d+/.test(m);

/** A plain-English sentence for any error. */
export function messageFor(err: unknown): string {
  const code = codeOf(err);
  if (code) {
    // The specific message (password-protected PDF, 404, too large…) says more than the generic one for its code.
    // Only a real sentence qualifies; raw text such as "403" falls back to the plain-English one.
    const specific = err instanceof Error ? err.message.trim() : "";
    return isSentence(specific) ? specific : ERROR_MESSAGES[code];
  }
  if ((err as { name?: string } | null)?.name === "QuotaExceededError") return ERROR_MESSAGES.quota;
  const m = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (PART_MISSING.test(m)) return "A part of Paperdesk couldn’t be loaded. Check your connection, reload the page, then try again.";
  return m || "Something went wrong. Please try again.";
}
