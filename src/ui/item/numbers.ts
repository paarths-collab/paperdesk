// What can be counted about one item, and what to read next. Pure functions; the callers load the rows.
import type { Card, Doc, Session, Task } from "../../lib/types";
import { newestUnread } from "../home/logic";

export interface Numbers { marks: number; cards: number; actions: number; asked: number; right: number }
export function numbersOf(marks: number, cards: readonly Card[], tasks: readonly Task[], sessions: readonly Session[]): Numbers {
  return { marks, cards: cards.length, actions: tasks.length, asked: sessions.reduce((n, s) => n + s.asked, 0), right: sessions.reduce((n, s) => n + s.right, 0) };
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "You marked 3 passages, made 2 flashcards and added 1 action." "" when there is nothing to count. */
export function saidNumbers({ marks, cards, actions, asked, right }: Numbers): string {
  const done = [marks && `marked ${some(marks, "passage")}`, cards && `made ${some(cards, "flashcard")}`, actions && `added ${some(actions, "action")}`,
    asked && `answered ${right} of ${some(asked, "question")} right`].filter(Boolean) as string[];
  if (!done.length) return "";
  return `You ${done.length > 1 ? `${done.slice(0, -1).join(", ")} and ${done[done.length - 1]}` : done[0]}.`;
}

/** The next thing in the reading list: something unread from the same folder, else what was added last. */
export function nextToRead(docs: readonly Doc[], done: Pick<Doc, "id" | "folderId">): Doc | undefined {
  const others = docs.filter((d) => d.id !== done.id);
  return (done.folderId ? newestUnread(others.filter((d) => d.folderId === done.folderId)) : undefined) ?? newestUnread(others);
}
