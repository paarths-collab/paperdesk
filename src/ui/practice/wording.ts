// The short sentences of the Practice screen: how many cards, where they are from, when they come back, how it went.
import { colorFor, shortLabelOf, type Meanings } from "../../lib/meanings";
import { canonColor } from "../../lib/palette";
import type { Card } from "../../lib/types";
import { dayStart } from "../../lib/recall";
import type { Item, Tally, Which } from "./sitting";

export const cardsText = (n: number) => `${n.toLocaleString()} ${n === 1 ? "flashcard" : "flashcards"}`;
export const inDays = (days: number) => (days <= 0 ? "later today" : days === 1 ? "tomorrow" : `in ${days} days`);
export const nextLine = (n: { days: number; count: number }) => (n.count === 1 ? `The next one comes ${inDays(n.days)}.` : `The next ${n.count} come ${inDays(n.days)}.`);
/** The same in a few words, beside "Flashcards" on Home. */
export const nextShort = (n: { days: number; count: number }) => `next ${n.count === 1 ? "one" : n.count} ${inDays(n.days)}`;
/** What it takes to make a card while reading, with the button as it is called in this person's menu. */
export function howToMake(meanings: Meanings, colors: readonly string[]): string {
  const menu = colors.map(canonColor), color = colorFor("new", meanings, menu);
  const mark = color && menu.includes(color) ? `mark something and choose “${shortLabelOf(color, meanings)}”` : "select words and choose “Flashcard”";
  return `To make a flashcard, ${mark}, or look up a word and add it to your words.`;
}
/** When one card is asked again. */
export const whenText = (c: Pick<Card, "due" | "suspended">, now: number) =>
  c.suspended ? "not asked for now" : c.due <= now ? "ready to practise" : inDays(Math.round((dayStart(c.due) - dayStart(now)) / 86_400_000));

/** Cut between words where that is possible. */
const clip = (s: string, n = 56) => (s.length > n ? `${s.slice(0, n + 1).replace(/\s+\S*$/, "").slice(0, n).replace(/[\s,;:–—-]+$/, "")}…` : s);
export const named = (title: string, n?: number) => `“${clip(title.trim() || "Untitled", n)}”`;

/** Where today's cards are from: "From “Why we sleep” and 2 more. 3 are words." */
export function fromLine(cards: readonly Pick<Card, "docId" | "kind">[], items: Record<string, Item>): string {
  const counts = new Map<string, number>();
  for (const c of cards) if (items[c.docId]) counts.set(c.docId, (counts.get(c.docId) ?? 0) + 1);
  const own = cards.some((c) => !c.docId), ids = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!), n = cards.length;
  const more = ids.length - 1 + (own ? 1 : 0), words = cards.filter((c) => c.kind === "word").length;
  const from = !ids.length ? (own ? "Written by you." : "") : !more ? `From ${named(items[ids[0]].title)}.`
    : more > 1 ? `From ${named(items[ids[0]].title)} and ${more} more.` : `From ${named(items[ids[0]].title, 40)} and ${own ? "your own" : named(items[ids[1]].title, 40)}.`;
  const kinds = !words ? "" : words === n ? (n === 1 ? "It’s a word." : "All words.") : words === 1 ? "One is a word." : `${words}\u00a0are\u00a0words.`; // kept on one line
  return `${from} ${kinds}`.trim();
}
/** What was chosen, when not everything is asked. */
export const onlyLine = (w: Which, items: Record<string, Item>) => {
  const what = w.only === "words" ? "Only words" : w.only === "missed" ? "Only what you missed in the last week" : "Only", from = w.docId ? ` from ${named(items[w.docId]?.title ?? "")}` : "";
  return w.ids ? "Only the flashcards about one idea." : `${what}${from}.`;
};

/** How it went, without a telling-off: what slipped away simply comes back soon. */
export function doneLine({ asked: n, right }: Pick<Tally, "asked" | "right">): string {
  if (!right) return n === 1 ? "1 flashcard. It comes back soon." : `${cardsText(n)}. They come back soon, and get easier each time.`;
  return n === 1 ? "1 flashcard, remembered." : right === n ? `${cardsText(n)}, all remembered.` : `${cardsText(n)}, ${right} remembered.`;
}
