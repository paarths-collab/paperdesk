// Ids made from what a thing is, so that the same file brought in on two devices before they have synced makes the
// same rows, and sync sees one thing where there is one.
import type { Stored } from "./match";
import { same } from "./text";

/** Two FNV-1a runs with their own starts: not for secrets, only to tell some thousands of things apart. */
function hash(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}-${text.length.toString(36)}`;
}

export const MADE = "bh-";

/** An item: the shop it came from and the book it is. */
export const itemId = (source: string, key: string): string => `${MADE}item-${hash(`${source}|${key}`)}`;

/** A highlight: its item, the shop's own name for it or its place, and its words. Never where it lies on our page. */
export const highlightId = (docId: string, m: Stored): string =>
  `${MADE}${hash(`${docId}|${m.kind}|${m.id ?? (m.range ? m.range.join("-") : m.place)}|${same(m.text)}`)}`;
