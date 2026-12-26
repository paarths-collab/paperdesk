// What of an item may be passed on to others: to a feed, a message or a file for another app. A letter's address on
// the web and the links in it can say who it was sent to, and an unsubscribe link acts for them.
import { isActionLink } from "./mail/links";
import type { Doc } from "./types";

type Item = Pick<Doc, "url" | "extractor" | "sourceKey">;
export const isLetter = (d: Item): boolean => d.extractor === "mail" || !!d.sourceKey?.startsWith("mail:");

/** The item's address, or "" for a letter. */
export const sharedUrl = (d: Item): string => (isLetter(d) ? "" : d.url);

/** A letter's links keep only what carries nothing: no address with a question after it, none that does something. */
export function dropPersonalLinks(d: Item, body: Element): void {
  if (!isLetter(d)) return;
  for (const a of body.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href")!;
    if (!href.startsWith("#") && (!/^https?:/i.test(href) || /[?=]/.test(href) || isActionLink(href, a.textContent ?? ""))) a.removeAttribute("href");
  }
}
