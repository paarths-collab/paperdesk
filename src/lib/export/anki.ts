// A text file Anki imports, with its header lines. Each card keeps its own id in the GUID column, so bringing a newer
// file in updates the cards and keeps what Anki has learned about them.
import { quizOf } from "../../ui/practice/grade";
import type { Card } from "../types";
import { escapeHtml, tagWord, titleOf, type Bundle, type Source } from "./base";

/** Anki translates the names of its two card types, so they can be changed. */
export interface AnkiNames { basic: string; cloze: string; deck: string }
export const ANKI_NAMES: AnkiNames = { basic: "Basic", cloze: "Cloze", deck: "Paperdesk" };

const field = (s: string) => (/^#|["\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const lines = (s: string) => escapeHtml(s).replace(/\r\n|\r|\n/g, "<br>");
const html = (s: string) => lines(s.trim());
/** A gap's answer can't hold the signs that end it or start a hint. */
const inGap = (s: string) => s.replace(/}}/g, "} }").replace(/::/g, ": :");

/** The two fields of a card, and whether it is a gap card. */
export function ankiFields(c: Card, source: Source | null): { cloze: boolean; front: string; back: string } {
  const from = source ? `<br><small>${html(titleOf(source))}</small>` : "";
  if (c.kind === "cloze" && /\{\{.+?\}\}/.test(c.front)) {
    let n = 0;
    const front = c.front.split(/\{\{(.+?)\}\}/).map((part, i) => (i % 2 ? `{{c${++n}::${inGap(html(part))}}}` : lines(part).replace(/{{/g, "{ {").replace(/}}/g, "} }"))).join("");
    return { cloze: true, front, back: (c.context && c.context !== c.back ? html(c.context) : "") + from };
  }
  const quiz = c.kind === "quiz" ? quizOf(c) : null;
  const front = quiz ? `${html(quiz.question)}<ul>${quiz.options.map((o) => `<li>${html(o)}</li>`).join("")}</ul>` : html(c.front);
  const back = quiz ? html([quiz.right, quiz.why].filter(Boolean).join("\n")) : html(c.back);
  const context = c.kind === "word" && c.context ? `<br><br><i>${html(c.context)}</i>` : "";
  return { cloze: false, front, back: back + context + from };
}

export function ankiTsv(b: Bundle, names: AnkiNames = ANKI_NAMES): string {
  const rows: string[] = [];
  const deck = names.deck.trim() || ANKI_NAMES.deck;
  for (const g of b.groups) for (const c of g.cards) {
    const f = ankiFields(c, g.source);
    if (!f.front) continue;
    const tags = ["paperdesk", ...(g.source?.tags ?? []).map(tagWord), c.kind === "word" ? "word" : ""].filter(Boolean).join(" ");
    rows.push([`paperdesk-${c.id}`, (f.cloze ? names.cloze : names.basic).trim() || (f.cloze ? ANKI_NAMES.cloze : ANKI_NAMES.basic), deck, f.front, f.back, tags].map(field).join("\t"));
  }
  // No space after a colon: Anki ignores such a line without saying so.
  return ["#separator:tab", "#html:true", "#if matches:update current", "#guid column:1", "#notetype column:2", "#deck column:3", "#tags column:6", ...rows, ""].join("\n");
}
