// @vitest-environment jsdom
// Writing into a stored note without its editor, and the words kept aside when a page closed too soon.
import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { sendToNote } from "../reader/NotePicker";
import { rescueUnsaved } from "./noteAdd";
import { getNote, listNotes, newNote, removeNote, saveNote } from "./repo";
import type { Highlight, Note } from "./types";
import { keepUnsaved, readUnsaved } from "./unsavedNotes";

const docOf = (...lines: string[]) => ({ type: "doc", content: lines.map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })) });
const keep = (id: string, ...lines: string[]) => keepUnsaved(id, { doc: docOf(...lines), text: lines.join("\n"), quotes: [] });
const store = (n: Note, ...lines: string[]) => saveNote({ id: n.id, title: lines[0], doc: docOf(...lines), text: lines.join("\n") }) as Promise<Note>;
const MARK = { id: "h1", docId: "d1", text: "Sleep well", note: "", color: "yellow", start: 3 } as Highlight;
const later = () => new Promise((r) => setTimeout(r, 5));

beforeEach(async () => { localStorage.clear(); for (const n of await listNotes()) await removeNote(n.id); });

it("sends a quote to a note below the words that were kept for it", async () => {
  const n = await store(newNote(), "Shopping");
  await later();
  keep(n.id, "Shopping", "Written on the train");
  await sendToNote(n.id, MARK, { id: "d1", title: "On rest" });
  expect((await getNote(n.id))!.text).toBe("Shopping\nWritten on the train\n“Sleep well”\n— On rest");
  expect(readUnsaved(n.id)).toBeNull();
});

it("makes a note of a copy that has none, and leaves a deleted note deleted", async () => {
  keep("new-one", "Call the school about Friday");
  keep("notepad:d9", "For the article");
  const gone = await store(newNote(), "Old");
  await removeNote(gone.id);
  keep(gone.id, "Old", "more");
  await Promise.all([rescueUnsaved(), rescueUnsaved()]);
  expect((await listNotes()).map((n) => [n.id, n.title, n.docId]).sort()).toEqual([["new-one", "Call the school about Friday", ""], ["notepad:d9", "For the article", "d9"]]);
  expect(readUnsaved("new-one")).toBeNull();
  expect(await getNote(gone.id)).toBeUndefined();
});

it("finishes a save that a closing page cut off, so the list shows all of it", async () => {
  const n = await store(newNote(), "C");
  await later();
  keep(n.id, "Call the school");
  await rescueUnsaved();
  expect((await listNotes()).map((x) => [x.id, x.title, x.text])).toEqual([[n.id, "Call the school", "Call the school"]]);
  expect(readUnsaved(n.id)).toBeNull();
});

it("doesn't throw away words only because the note was written on since", async () => {
  const n = await store(newNote(), "Garden");
  keep(n.id, "Garden", "beans");
  await later();
  await store(n, "Garden", "peas");
  await sendToNote(n.id, MARK, { id: "d1", title: "On rest" });
  await rescueUnsaved();
  expect((await listNotes()).find((x) => x.title === "Recovered: Garden")?.text).toBe("Garden\nbeans");
  expect(readUnsaved(n.id)).toBeNull();
});
