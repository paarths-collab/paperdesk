// How practice is going, from the answers kept on the cards: how many are known, and how much was remembered week by week.
import { cardStage, dayStart, daysLater, retention } from "../../lib/recall";
import type { Card } from "../../lib/types";
import { cardsText } from "./wording";

export interface Week { start: number; asked: number; right: number }
/** The last weeks, oldest first and this one last. A week starts on Monday. */
export function weeks(cards: readonly Card[], now: number, n = 5): Week[] {
  const monday = (new Date(dayStart(now)).getDay() + 6) % 7;
  const out = Array.from({ length: n }, (_, i): Week => ({ start: daysLater(now, -monday - 7 * (n - 1 - i)), asked: 0, right: 0 }));
  for (const c of cards) for (const h of c.history) {
    const w = out.findLast((x) => h.at >= x.start);
    if (w) { w.asked++; if (h.grade !== "again") w.right++; }
  }
  return out;
}

/** "You know 24 flashcards, are learning 12, and 8 are new." */
export function stagesLine(cards: readonly Card[]): string {
  const n = { new: 0, learning: 0, remembered: 0 };
  for (const c of cards) n[cardStage(c)]++;
  if (n.new === cards.length) return `${cards.length === 1 ? "Your flashcard is" : `Your ${cardsText(cards.length)} are`} still new.`;
  const you = [n.remembered && `know ${cardsText(n.remembered)}`, n.learning && `are learning ${n.remembered ? n.learning.toLocaleString() : cardsText(n.learning)}`].filter(Boolean);
  const fresh = n.new ? `${n.new.toLocaleString()} ${n.new === 1 ? "is" : "are"} new` : "";
  return `You ${you.length > 1 && fresh ? `${you.join(", ")}, and ${fresh}` : [...you, fresh].filter(Boolean).join(" and ")}.`;
}
/** How much was remembered in the last month, in words anyone can picture. Forgetting is part of it. */
export function rememberedLine(cards: Card[], now: number): string {
  const share = retention(cards, now);
  if (share === null) return "Nothing was asked in the last month. Your flashcards are still here.";
  const of10 = Math.round(share * 10), much = share === 1 ? "everything" : of10 === 10 ? "nearly everything" : of10 === 0 ? "very little so far" : `about ${of10} in 10`;
  return `In the last month you remembered ${much}.${share < 1 ? " What slips away comes back sooner." : ""}`;
}
