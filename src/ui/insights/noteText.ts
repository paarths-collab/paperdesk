// A day's note as a plain box of text, and back into the document the notes editor reads: the date as its first
// line (a note takes its title from there) and a paragraph for each line.
import type { Note } from "../../lib/types";

interface Node { type?: string; text?: string; marks?: unknown[]; content?: Node[] }
const plain = (n: Node): string | null => {
  if (n.type === "text") return n.marks?.length ? null : n.text ?? "";
  if (n.type === "hardBreak") return "\n";
  if (n.type !== "paragraph" && n.type !== "heading") return null;
  const parts = (n.content ?? []).map(plain);
  return parts.includes(null) ? null : parts.join("");
};

/** What was written under the date, or null when the note holds more than a box of text can (lists, bold, pictures…). */
export function bodyOf(note: Pick<Note, "doc">): string | null {
  const lines = ((note.doc as Node).content ?? []).map(plain);
  return lines.includes(null) ? null : lines.slice(1).join("\n");
}
export const noteDoc = (title: string, body: string) => ({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: title }] },
    ...body.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  ],
});
