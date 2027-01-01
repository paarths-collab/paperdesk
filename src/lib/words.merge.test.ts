// A saved word is a highlight row, but it is never read as a highlight: not by search, not by what is taken to
// other apps. Trash, the counts before deleting and "Delete for good" know it for what it is.
import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { saidTraces, tracesOf } from "./duplicates";
import { gather, KINDS } from "./export/base";
import { Shelf } from "./find/shelf";
import { deleteForGood, whatGoes } from "./forever";
import { DEFAULT_MEANINGS } from "./meanings";
import { allHighlights, listHighlights, listWords, putHighlight, removeDoc, removeHighlight, saveDoc } from "./repo";
import { listTrash } from "./trash";

let n = 0, docId = "";
const row = (id: string, start: number, over: object = {}) =>
  putHighlight({ id, docId, color: "yellow", note: "", start, end: start + 4, text: id, prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false, ...over });
beforeEach(async () => {
  setCurrentUser(`words-${Date.now()}-${n++}`);
  docId = (await saveDoc({
    kind: "article", title: "On rest", author: "", siteName: "", url: "https://example.com/rest", sourceKey: "url:rest", html: "<p>mark word rest</p>", text: "mark word rest",
    words: 3, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test",
  })).id;
  await row("mark", 0);
  await row("word", 5, { lookup: { meaning: "SECRETMEANING", sentence: "SECRETSENTENCE" } });
});

it("is not a highlight to the lists, to search or to exports", async () => {
  expect((await listHighlights(docId)).map((h) => h.id)).toEqual(["mark"]);
  expect((await allHighlights()).map((h) => h.id)).toEqual(["mark"]);
  expect((await listWords(docId)).map((h) => h.id)).toEqual(["word"]);
  const shelf = new Shelf();
  for await (const _ of shelf.read()) { /* read it all */ }
  expect(shelf.highlights.map((r) => r.row.id)).toEqual(["mark"]);
  const bundle = await gather({}, KINDS, DEFAULT_MEANINGS);
  expect(bundle.groups.flatMap((g) => g.marks.map((m) => m.text))).toEqual(["mark"]);
});

it("is counted as a saved word", async () => {
  expect(saidTraces(await tracesOf(docId))).toBe("1 highlight, 1 saved word");
  await removeDoc(docId);
  expect(await whatGoes([{ table: "docs", id: docId }])).toMatchObject({ highlights: 1, words: 1 });
});

it("is named in Trash, and nothing of its meaning is left after “Delete for good”", async () => {
  await removeHighlight("word");
  expect(await listTrash()).toEqual([expect.objectContaining({ id: "word", word: true })]);
  await deleteForGood([{ table: "highlights", id: "word" }]);
  const left = JSON.stringify(await Promise.all(db().tables.map((t) => t.toArray())));
  expect(left).not.toMatch(/SECRETMEANING|SECRETSENTENCE/);
});
