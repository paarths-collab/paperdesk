// What is shown, to take elsewhere: Markdown grouped by item with a link back to each passage, or a table (CSV).
import { passageWords } from "../../lib/highlightWords";
import type { Meanings } from "../../lib/meanings";
import { dayKey } from "../../lib/recall";
import { hrefFor } from "../router";
import { kindOf, type HlRow } from "./model";

/** The whole address of a passage, so the link also works from another program. */
export const linkTo = (r: HlRow, base = location.origin + location.pathname) => (r.docGone ? "" : base + hrefFor.highlight(r.h.docId, r.h.id));

const quote = (s: string) => s.trim().split(/\n+/).map((l) => `> ${l}`).join("\n");

export function toMarkdown(rows: HlRow[], meanings: Meanings, base?: string): string {
  const items = new Map<string, HlRow[]>();
  for (const r of rows) {
    const list = items.get(r.h.docId);
    if (list) list.push(r); else items.set(r.h.docId, [r]);
  }
  const out: string[] = [];
  for (const list of items.values()) {
    out.push(`## ${list[0].title}`, "");
    for (const r of [...list].sort((a, b) => a.h.start - b.h.start)) {
      const { h } = r, link = linkTo(r, base);
      const about = [kindOf(h.color, meanings).label, h.section, ...(h.tags ?? []).map((t) => `#${t}`), link && `[Open](${link})`].filter(Boolean).join(" · ");
      out.push(quote(passageWords(h)), "");
      if (h.note.trim()) out.push(h.note.trim(), "");
      out.push(about, "");
    }
  }
  return out.join("\n").trim() + "\n";
}

/** A cell as spreadsheets read it. Text that would run as a formula is kept as text. */
export function cell(s: string): string {
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const COLUMNS = ["Highlight", "Note", "Item", "Section", "What it is", "Tags", "Date", "Link"];
/** With the mark that tells Excel the file is UTF-8. */
export function toCsv(rows: HlRow[], meanings: Meanings, base?: string): string {
  const lines = rows.map((r) => [passageWords(r.h), r.h.note, r.title, r.h.section ?? "", kindOf(r.h.color, meanings).label, (r.h.tags ?? []).join(", "), r.h.created ? dayKey(r.h.created) : "", linkTo(r, base)].map(cell).join(","));
  return `\ufeff${[COLUMNS.join(","), ...lines].join("\r\n")}\r\n`;
}
