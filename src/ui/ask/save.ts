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

/** One passage as it stands in the note: a card with the words, and the way back to them. Its number and name are part of
 * the card, so that they go with it when the item is kept away from AI. Words a note quoted from an item get a card of
 * that item's own, for the same reason. */
function card(p: Found, number: number): PMNode[] {
  const link: PMNode = { type: "paragraph", content: [{ type: "text", text: "Go to the passage", marks: [{ type: "link", attrs: { href: hrefOf(p) } }] }] };
  const named = (name: unknown) => `[${number}] ${String(name ?? "").replace(/^\[\d+\] /, "")}`;
  const words = p.quoted ? p.own! : p.text;
  const mine: PMNode = { type: "quoteCard", attrs: { highlightId: p.kind === "highlight" ? p.id : "", docId: p.docId, color: "yellow", text: words.slice(0, 1500), note: "", title: named(nameOf(p)) } };
  const quoted = (p.quoted ?? []).map((attrs): PMNode => ({ type: "quoteCard", attrs: { ...attrs, title: named(attrs?.title) } }));
  return [...(words ? [mine] : []), ...quoted, ...(p.kind === "highlight" ? [] : [link])];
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
