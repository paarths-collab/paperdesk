// Tables: Readwise's CSV, and plain tables of highlights, notes, cards, actions and reading sessions.
import { BOM, csv, dateOf, tagWord, titleOf, utcTime, type Bundle, type Link, type Out } from "./base";

/** The columns Readwise's upload page reads. A note that starts with a dot would turn into a tag there. */
export function readwiseCsv(b: Bundle, link: Link): string {
  const rows = b.groups.flatMap((g) => g.marks.map((m) => {
    const tags = m.tags.map((t) => `.${tagWord(t)}`).join(" ");
    const note = m.note.startsWith(".") ? ` ${m.note}` : m.note;
    return [m.text, titleOf(g.source), g.source?.author ?? "", g.source?.url || (g.source ? link(g.source.id) : ""), [tags, note].filter(Boolean).join(" "), Math.max(0, Math.round(m.start)), utcTime(m.created)];
  }));
  // Readwise takes words as they are, so no mark against formulas.
  return csv([["Highlight", "Title", "Author", "URL", "Note", "Location", "Date"], ...rows], false);
}

const table = (name: string, head: string[], rows: unknown[][]): Out => ({ name, data: BOM + csv([head, ...rows]), type: "text/csv;charset=utf-8" });
const day = (at: number) => (at ? dateOf(at) : "");

/** One table for each kind that has anything. */
export function tableFiles(b: Bundle, link: Link): Out[] {
  const all = <T,>(f: (g: Bundle["groups"][number]) => T[]) => b.groups.flatMap(f);
  const titles = new Map(b.groups.flatMap((g) => (g.source ? [[g.source.id, titleOf(g.source)] as const] : [])));
  const files = [
    table("highlights.csv", ["Highlight", "Note", "Item", "Author", "Address", "Section", "What it is", "Tags", "Date", "Link", "Id"],
      all((g) => g.marks.map((m) => [m.text, m.note, titleOf(g.source), g.source?.author ?? "", g.source?.url ?? "", m.section, m.label, m.tags.join(", "), day(m.created), g.source ? link(g.source.id, m.id) : "", m.id]))),
    table("notes.csv", ["Title", "Text", "Item", "Tags", "Created", "Changed", "Id"],
      all((g) => g.notes.map((n) => [n.title, n.md, g.source ? titleOf(g.source) : "", n.tags.join(", "), day(n.created), day(n.changed), n.id]))),
    table("cards.csv", ["Question", "Answer", "Kind", "Context", "Item", "Next time", "Times asked", "Times right", "Paused", "Id"],
      all((g) => g.cards.map((c) => [c.front, c.back, c.kind, c.context, g.source ? titleOf(g.source) : "", day(c.due), c.reviews, c.right, c.suspended ? "yes" : "", c.id]))),
    table("actions.csv", ["Action", "Done", "Due", "Repeats", "Reminder", "Item", "Created", "Id"],
      all((g) => g.actions.map((t) => [t.text, t.done ? "yes" : "", day(t.due), t.repeat, t.remind, g.source ? titleOf(g.source) : "", day(t.created), t.id]))),
    table("sessions.csv", ["Date", "Time", "What", "Minutes", "Words", "Item"],
      b.sessions.map((s) => [day(s.start), utcTime(s.start).slice(11, 16), s.kind, Math.round(s.ms / 6000) / 10, s.words, titles.get(s.docId) ?? ""])),
  ];
  // A table with only its head row says nothing.
  return files.filter((f) => (f.data as string).indexOf("\r\n") < (f.data as string).length - 2);
}
