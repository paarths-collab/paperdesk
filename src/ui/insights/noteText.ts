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
/** What was typed here and what was written elsewhere since `base`, the last text both had. Nothing of either is
 *  dropped: what can't be told apart stands one under the other. */
export function joinBodies(base: string, theirs: string, mine: string): string {
  if (!mine.trim() || mine === base || mine === theirs) return theirs;
  if (!theirs.trim() || mine.startsWith(theirs)) return mine;
  const added = base && theirs.startsWith(base) && mine.startsWith(base) ? mine.slice(base.length).trim() : mine;
  return `${theirs}\n${added}`;
}
/** Lines added under a note that holds more than a box of text can, which stays as it is. */
export function addedTo(note: Pick<Note, "doc">, body: string) {
  return { type: "doc", content: [...((note.doc as Node).content ?? []), ...noteDoc("", body).content.slice(1)] };
}
export const noteDoc = (title: string, body: string) => ({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: title }] },
    ...body.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  ],
});
