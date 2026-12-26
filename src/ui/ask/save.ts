// An answer (or the passages alone) as a note, with the passages as quote cards that lead back to their places.
import { withNotes } from "../../lib/cited";
import { nameOf, type Found } from "../../lib/libraryAsk";
import { docToText, markdownToDoc, quotesInDoc, titleFromText, type PMNode } from "../../lib/notesMarkdown";
import { newNote, saveNote } from "../deps";
import { aiByline } from "../notesAi";
import { hrefFor } from "../router";
import type { Asked } from "./run";

export const hrefOf = (p: Found, place: [number, number] = [0, 0]): string =>
  p.kind === "highlight" ? hrefFor.highlight(p.docId, p.id) : p.kind === "note" ? hrefFor.notes(p.id)
    : hrefFor.passage(p.docId, { offset: p.start + place[0], snippet: p.text.slice(place[0]) });

const para = (text: string): PMNode => ({ type: "paragraph", content: [{ type: "text", text }] });
/** One passage as it stands in the note: a card with the words, and the way back to them. */
function card(p: Found, number: number): PMNode[] {
  const link: PMNode = { type: "paragraph", content: [{ type: "text", text: "Go to the passage", marks: [{ type: "link", attrs: { href: hrefOf(p) } }] }] };
  const quote: PMNode = { type: "quoteCard", attrs: { highlightId: p.kind === "highlight" ? p.id : "", docId: p.docId, color: "yellow", text: p.text.slice(0, 1500), note: "", title: nameOf(p) } };
  return [para(`[${number}] ${nameOf(p)}`), quote, ...(p.kind === "highlight" ? [] : [link])];
}

export async function saveAsNote(asked: Asked): Promise<string> {
  const { answer, finding: { passages } } = asked, used: number[] = [];
  const written = answer ? withNotes(answer, passages.length, (p) => { used.push(p); return ""; }) : "";
  const title = asked.compare ? `Comparing “${passages[0]?.item}” and “${passages.find((p) => p.docId !== passages[0]?.docId)?.item}”` : asked.q;
  const content: PMNode[] = [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: title }] },
    ...(answer ? [...((markdownToDoc(written) as PMNode).content ?? []), ...markdownToDoc(aiByline(asked.by)).content as PMNode[]] : []),
    ...(answer ? used.map((i) => passages[i]) : passages).flatMap((p, i) => card(p, i + 1)),
    { type: "paragraph" },
  ];
  const doc = { type: "doc", content }, text = docToText(doc), note = newNote();
  if (!(await saveNote({ ...note, title: titleFromText(title), doc, text, quotes: quotesInDoc(doc) }))) throw new Error("not saved");
  return note.id;
}
