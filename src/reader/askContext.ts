// What Ask AI sends with a question: the picked passage first, then the goal, then the article.
// The server spends one size budget in this order (worker/ai.ts), so whatever comes first always arrives whole.

export interface AskPassage {
  text: string;
  section?: string;
  /** Where it starts in the article's text. It may be out of date: the nearest copy of the words is used. */
  start?: number;
}

export interface AskContextInput {
  title: string;
  article: string;
  passage?: AskPassage | null;
  /** Only for questions about the goal. */
  goal?: string;
  /** Follow-ups: the passage the conversation is about. It isn't sent again, but its part of the article is. */
  near?: AskPassage | null;
}

export interface AskContextItem { label: string; title: string; text: string }

/** The article text sent when no passage is picked (the server trims further if it must). */
const ARTICLE_MAX = 100_000;
const PASSAGE_MAX = 12_000;
const GOAL_MAX = 4_000;
/** Everything together when there is a passage: what the server has room for after the longest question and conversation. */
const TOTAL_MAX = 40_000;

/** A piece of the text that never starts or ends in the middle of a character such as an emoji. */
const cut = (s: string, from: number, to: number) => s.slice(from, to).replace(/^[\uDC00-\uDFFF]/, "").replace(/[\uD800-\uDBFF]$/, "");

/** Where the passage is in the article: at its saved place, or the copy nearest to it. -1 if it isn't there. */
function find(article: string, p: AskPassage): number {
  if (!p.text) return -1;
  const start = p.start ?? 0;
  const before = article.lastIndexOf(p.text, start);
  const after = article.indexOf(p.text, start);
  if (before < 0 || after < 0) return Math.max(before, after);
  return start - before < after - start ? before : after;
}

export function askContext({ title, article, passage, goal, near }: AskContextInput): AskContextItem[] {
  const items: AskContextItem[] = [];
  if (passage) items.push({ label: "Selected passage", title: passage.section || "", text: cut(passage.text, 0, PASSAGE_MAX) });
  if (goal) items.push({ label: "My reading goal", title: "", text: cut(goal, 0, GOAL_MAX) });

  const about = passage ?? near;
  if (!about) return [...items, { label: "Article", title, text: cut(article, 0, ARTICLE_MAX) }];

  const room = TOTAL_MAX - items.reduce((n, i) => n + i.text.length, 0);
  if (article.length <= room) return [...items, { label: "Article", title, text: article }];
  const at = find(article, about);
  if (at < 0) return [...items, { label: "The start of the article", title, text: cut(article, 0, room) }];
  const middle = at + Math.min(about.text.length, PASSAGE_MAX) / 2;
  const from = Math.max(0, Math.min(article.length - room, Math.round(middle - room / 2)));
  return [...items, { label: "Part of the article, around the selected passage", title, text: cut(article, from, from + room) }];
}
