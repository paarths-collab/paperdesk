// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../db";
import { sanitizeArticle } from "../extract/sanitize";
import { allHighlights, getDoc, listDocs, listHighlights, putHighlight, removeDoc, removeHighlight, saveDoc, setPosition, updateDoc } from "../repo";
import { addCard, keep, listCards } from "../study";
import { listTrash, restoreFromTrash } from "../trash";
import { cardsFromHighlights } from "./cards";
import { booksFor, inBook, putIntoBook, takeOutOfBook } from "./inbook";
import { keyOf, mergeMarks } from "./match";
import { broughtOf, planBooks, saveBooks, saveWords, changes, type Brought } from "./save";
import { lastImportSaid, undoImport } from "./undo";
import { detectAll } from "./testing";
import { mendPages } from "./mend";
import type { Stored } from "./match";
import { synchronize } from "../syncEngine";
import { COLLECTIONS, type SyncRequest } from "../syncProtocol";
import { packRow } from "../wire";

beforeEach(() => setCurrentUser(`bring-${crypto.randomUUID()}`));

const entry = (at: number, text: string, type = "Highlight") => `Emma (Austen, Jane)\n- Your ${type} on Location ${at}-${at + 1} | Added on Monday, March 5, 2024 2:12:00 PM\n\n${text}\n==========\n`;
const FIRST = "Emma Woodhouse, handsome, clever, and rich, with a comfortable home.";
const SECOND = "She was the youngest of the two daughters of a most affectionate father.";
const THIRD = "Her mother had died too long ago for her to have more than an indistinct remembrance.";

const books = (text: string) => detectAll("My Clippings.txt", text).books;
const bring = async (text: string) => saveBooks(await planBooks(books(text)));
const body = async (id: string) => new DOMParser().parseFromString(sanitizeArticle((await getDoc(id))!.html), "text/html").body.textContent!;
/** Every highlight must sit exactly on its own words. */
async function anchored(id: string) {
  const text = await body(id);
  for (const h of await listHighlights(id)) expect(text.slice(h.start, h.end)).toBe(h.text);
}

describe("saving a book’s highlights", () => {
  it("makes one readable item with a real highlight on each quote", async () => {
    const out = await bring(entry(10, FIRST) + entry(12, "Mine <b>&amp;</b>", "Note").replace("Location 12-13", "Location 11") + entry(30, SECOND));
    expect(out.highlights).toBe(2);
    const doc = (await getDoc(out.docIds[0]))!;
    expect(doc).toMatchObject({ kind: "book", title: "Emma", author: "Austen, Jane", extractor: "kindle", siteName: "Kindle", summary: "2 highlights and 1 note from Kindle." });
    expect(doc.html).toContain("Your highlights from this book, not the book itself.");
    expect(doc.html).toContain("Mine &lt;b&gt;&amp;amp;&lt;/b&gt;");
    expect((await listHighlights(doc.id)).map((h) => [h.text, h.note])).toEqual([[FIRST, "Mine <b>&amp;</b>"], [SECOND, ""]]);
    await anchored(doc.id);
  });

  it("adds only what is new, and keeps what the person did where they did it", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(50, THIRD));
    const [first, third] = await listHighlights(id);
    await putHighlight({ ...first, note: "My own note", color: "purple" });
    await removeHighlight(third.id);
    await updateDoc(id, { title: "Emma, my copy" });
    // A highlight the person made on the page itself, on the place line of the later quote.
    const text = await body(id), at = text.indexOf("Location 50");
    await putHighlight({ ...first, id: "own", start: at, end: at + 11, text: "Location 50", prefix: "", suffix: "", note: "look here" });
    await setPosition({ docId: id, offset: text.indexOf(THIRD), snippet: THIRD.slice(0, 40), updatedAt: Date.now() });

    const plans = await planBooks(books(entry(10, FIRST) + entry(30, SECOND) + entry(50, THIRD)));
    expect([plans[0].title, changes(plans[0])]).toEqual(["Emma, my copy", 1]);
    await saveBooks(plans);

    expect((await listDocs()).length).toBe(1);
    const after = await listHighlights(id);
    expect(after.map((h) => h.text)).toEqual([FIRST, SECOND, "Location 50"]);
    expect(after[0]).toMatchObject({ note: "My own note", color: "purple" });
    expect(after[2].note).toBe("look here");
    await anchored(id);
    const place = (await db().positions.get(id))!;
    expect((await body(id)).slice(place.offset).startsWith(THIRD)).toBe(true);
    expect((await db().revisions.where("[table+rowId]").equals(["docs", id]).count())).toBeGreaterThan(0);
    expect(changes((await planBooks(books(entry(10, FIRST) + entry(30, SECOND))))[0])).toBe(0);
  });

  it("fills in words the limit had kept back, once they come", async () => {
    const limit = "<You have reached the clipping limit for this item>";
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, limit));
    expect((await getDoc(id))!.html).toContain("limit kept these words back");
    await bring(entry(30, SECOND));
    expect((await getDoc(id))!.html).not.toContain("limit kept these words back");
    expect((await listHighlights(id)).map((h) => h.text)).toEqual([FIRST, SECOND]);
    await anchored(id);
  });

  it("takes a whole import back", async () => {
    await bring(entry(10, FIRST));
    await undoImport();
    expect(await listDocs()).toEqual([]);

    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(50, THIRD));
    const html = (await getDoc(id))!.html;
    await bring(entry(30, SECOND));
    await cardsFromHighlights([id]);
    await undoImport();
    expect((await getDoc(id))!.html).toBe(html);
    expect((await listHighlights(id)).map((h) => h.text)).toEqual([FIRST, THIRD]);
    await anchored(id);
    // Only the cards of what was taken back are gone.
    expect((await listCards()).map((c) => c.docId)).toEqual([id, id]);
    expect(changes((await planBooks(books(entry(30, SECOND))))[0])).toBe(1);
  });

  it("does not bring a removed item back unless it is asked for", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST));
    await removeDoc(id);
    const [plan] = await planBooks(books(entry(10, FIRST) + entry(30, SECOND)));
    expect(plan.known?.removed).toBe(true);
    await saveBooks([plan]);
    expect((await listDocs()).map((d) => d.id)).toEqual([id]);
    expect(await listHighlights(id)).toHaveLength(2);
    await anchored(id);
  });

  it("brings a removed item’s summary up to date, also when another device had added to what is remembered", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST));
    await removeDoc(id);
    const record = (await broughtOf(id))!;
    await keep(id, "bring", "", { ...record, marks: mergeMarks(record.marks, books(entry(30, SECOND))[0].marks).marks });
    await bring(entry(10, FIRST) + entry(30, SECOND) + entry(50, THIRD));
    expect((await getDoc(id))!.summary).toBe("3 highlights from Kindle.");
  });

  it("makes cards from the book’s own words, and word cards without doubles", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, SECOND));
    const made = await cardsFromHighlights([id]);
    expect(made).toBeGreaterThan(0);
    expect(await cardsFromHighlights([id])).toBe(0);
    for (const c of await listCards(id)) expect(c.front.replace(/[{}]/g, "")).toBeTruthy();
    const words = [{ word: "vexation", book: "Emma", created: 0 }, { word: "Vexation", book: "Emma", created: 0 }];
    expect(await saveWords(words)).toBe(1);
    expect(await saveWords(words)).toBe(0);
  });
});

describe("undo takes back only what the import made", () => {
  it("keeps what was written since, on a highlight the import touched and on one it didn’t", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(50, THIRD));
    await bring(entry(10, FIRST) + entry(11, "From the reader", "Note") + entry(30, SECOND) + entry(50, THIRD));
    const [first, , third] = await listHighlights(id);
    expect(first.note).toBe("From the reader");
    await putHighlight({ ...first, note: "My long thought" });
    await putHighlight({ ...third, note: "second thought" });
    const out = await undoImport();
    expect((await listHighlights(id)).map((h) => [h.text, h.note])).toEqual([[FIRST, "My long thought"], [THIRD, "second thought"]]);
    expect(out.notes).toBe(1);
    expect((await getDoc(id))!.summary).toBe("2 highlights from Kindle.");
    await anchored(id);
  });

  it("keeps a new highlight that was written on or made into a card, and its book", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, SECOND) + entry(50, THIRD));
    const [first, second] = await listHighlights(id);
    await putHighlight({ ...first, note: "Mine" });
    await addCard({ kind: "basic", front: "Q", back: "A", context: "", docId: id, highlightId: second.id, source: "me" });
    const out = await undoImport();
    expect((await listHighlights(id)).map((h) => h.text)).toEqual([FIRST, SECOND]);
    expect(out).toMatchObject({ highlights: 2, items: ["Emma"] });
    expect((await getDoc(id))!.html).not.toContain("indistinct");
    await anchored(id);
    // The one that was taken back is new again.
    expect(changes((await planBooks(books(entry(10, FIRST) + entry(30, SECOND) + entry(50, THIRD))))[0])).toBe(1);
  });

  it("puts an untouched new book in Trash, whole: it can be brought back, and comes in only once", async () => {
    const file = entry(10, FIRST) + entry(30, SECOND);
    const { docIds: [id] } = await bring(file);
    await cardsFromHighlights([id]);
    await undoImport();
    expect(await listDocs()).toEqual([]);
    expect(await allHighlights()).toEqual([]);
    expect(await listCards()).toEqual([]);
    expect((await listTrash()).map((x) => x.table).filter((t) => t !== "cards")).toEqual(["docs"]);
    await restoreFromTrash("docs", id);
    expect(await listHighlights(id)).toHaveLength(2);
    await anchored(id);

    await removeDoc(id);
    await bring(file);
    expect((await listDocs()).map((d) => d.id)).toEqual([id]);
  });

  it("finds the book again when the same file comes after an undo", async () => {
    const file = entry(10, FIRST) + entry(30, SECOND);
    const { docIds: [id] } = await bring(file);
    await undoImport();
    const [plan] = await planBooks(books(file));
    expect(plan.known).toMatchObject({ removed: true, record: { undone: true } });
    expect((await saveBooks([plan])).docIds).toEqual([id]);
    expect(await listHighlights(id)).toHaveLength(2);
    expect((await listDocs()).length).toBe(1);
    await anchored(id);
  });

  it("says what it would take away", async () => {
    await bring(entry(10, FIRST) + entry(30, SECOND));
    expect(await lastImportSaid()).toMatchObject({ titles: ["Emma"], highlights: 2, words: 0 });
  });
});

describe("undo after another device’s version was joined in", () => {
  /** What sync brings of the other device's import: its marks in the memory, its highlights, and the page made again. */
  async function arrives(id: string, ...theirs: Partial<Stored>[]) {
    const record = (await broughtOf(id))!;
    const more = theirs.map((m, i): Stored => ({ ...record.marks[0], place: `Location ${70 + i}`, range: [70 + i, 70 + i], order: 70 + i, note: "", hl: `bh-their-${i}`, ...m }));
    const marks = mergeMarks(record.marks, []).marks;
    for (const m of more) {
      const at = marks.findIndex((k) => k.hl === m.hl);
      if (at < 0) marks.push(m); else marks[at] = m;
      if (m.text) await putHighlight({ id: m.hl!, docId: id, color: "yellow", note: m.note ?? "", start: 0, end: m.text.length, text: m.text, prefix: "", suffix: "", section: "", created: 0, updatedAt: Date.now(), deleted: false });
    }
    await keep(id, "bring", "", { ...record, marks });
    await mendPages(db(), [id]);
  }
  const words = async (id: string) => (await broughtOf(id))!.marks.map((m) => m.text || m.note);

  it("forgets only what it took back, and the same file brings that once", async () => {
    const file = entry(10, FIRST) + entry(30, SECOND);
    const { docIds: [id] } = await bring(file);
    await arrives(id, { text: THIRD });
    await undoImport();
    expect(await words(id)).toEqual([THIRD]);
    expect(await body(id)).not.toContain(FIRST);
    expect((await getDoc(id))!.summary).toBe("1 highlight from Kindle.");
    await anchored(id);
    await bring(file);
    expect((await listHighlights(id)).map((h) => h.text).sort()).toEqual([FIRST, SECOND, THIRD].sort());
    expect(await words(id)).toHaveLength(3);
    await anchored(id);
  });

  it("keeps an item brought back from Trash for what the other device added to it, and only that", async () => {
    const file = entry(10, FIRST) + entry(30, SECOND);
    const { docIds: [id] } = await bring(file);
    await undoImport();
    await bring(file);
    await arrives(id, { text: THIRD });
    await undoImport();
    expect((await listDocs()).map((d) => d.id)).toEqual([id]);
    expect(await words(id)).toEqual([THIRD]);
    expect((await listHighlights(id)).map((h) => h.text)).toEqual([THIRD]);
    await anchored(id);
    await bring(file);
    expect((await listHighlights(id)).map((h) => h.text).sort()).toEqual([FIRST, SECOND, THIRD].sort());
    await anchored(id);
  });

  it("puts an item brought back from Trash there again when nothing came to it", async () => {
    const file = entry(10, FIRST) + entry(30, SECOND);
    const { docIds: [id] } = await bring(file);
    await undoImport();
    await bring(file);
    await undoImport();
    expect(await listDocs()).toEqual([]);
    await bring(file);
    expect(await listHighlights(id)).toHaveLength(2);
    await anchored(id);
  });

  it("keeps what the other device brought to an item that was there, and takes back its own", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST));
    const own = entry(10, FIRST) + entry(30, SECOND) + entry(31, "my thought", "Note").replace("Location 31-32", "Location 200");
    await bring(own);
    await arrives(id, { text: THIRD });
    await undoImport();
    expect(await words(id)).toEqual([FIRST, THIRD]);
    expect(await body(id)).not.toContain("my thought");
    expect((await listHighlights(id)).map((h) => h.text).sort()).toEqual([FIRST, THIRD].sort());
    await anchored(id);
    await bring(own);
    expect(await listHighlights(id)).toHaveLength(3);
    expect(await words(id)).toHaveLength(4);
  });

  it("gives words that had been kept back their place again, and leaves what the other device made longer", async () => {
    const limit = "<You have reached the clipping limit for this item>";
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, limit));
    await bring(entry(30, SECOND));
    const first = (await broughtOf(id))!.marks[0];
    await arrives(id, { ...first, text: `${FIRST} And longer.` });
    await undoImport();
    expect(await words(id)).toEqual([`${FIRST} And longer.`, ""]);
    expect(await body(id)).toContain("limit kept these words back");
    expect((await listHighlights(id)).map((h) => h.text)).toEqual([`${FIRST} And longer.`]);
    await anchored(id);
  });
});

describe("the same thing is one thing", () => {
  const clip = (title: string, at: number, text: string, type = "Highlight") => `${title}\n- Your ${type} on Location ${at}-${at + 1} | Added on Monday, March 5, 2024 2:12:00 PM\n\n${text}\n==========\n`;

  it("gives the same ids on two devices that haven’t synced", async () => {
    const ids = async () => {
      await setCurrentUser(`bring-${crypto.randomUUID()}`);
      const { docIds } = await bring(entry(10, FIRST));
      await bring(entry(10, FIRST) + entry(30, SECOND));
      return [docIds[0], ...(await listHighlights(docIds[0])).map((h) => h.id)];
    };
    expect(await ids()).toEqual(await ids());
  });

  it("doesn’t bring back under the same id what the person removed", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST));
    await bring(entry(10, FIRST) + entry(30, SECOND));
    const second = (await listHighlights(id))[1];
    await undoImport();
    await bring(entry(30, SECOND));
    expect((await listHighlights(id))[1].id).not.toBe(second.id);
    expect((await db().highlights.get(second.id))!.deleted).toBe(true);
  });

  it("makes one plan of two names joined by hand, however much each has grown", async () => {
    const one = "The Fellowship (Tolkien)", other = "Fellowship of the Ring, The (JRR Tolkien)";
    const first = books(clip(one, 10, FIRST) + clip(other, 30, SECOND));
    const keys = first.map((b) => keyOf(b));
    const { docIds: [id] } = await saveBooks(await planBooks([{ ...first[0], marks: mergeMarks(first[0].marks, first[1].marks).marks }], [keys]));
    const grown = books(clip(one, 10, FIRST) + clip(one, 50, THIRD) + clip(other, 30, SECOND) + clip(other, 70, "new words from the other name"));
    const plans = await planBooks(grown);
    expect(plans).toHaveLength(1);
    await saveBooks(plans);
    expect((await listHighlights(id)).map((h) => h.text)).toEqual([FIRST, SECOND, THIRD, "new words from the other name"]);
    await anchored(id);
    expect((await planBooks(grown)).map(changes)).toEqual([0]);
  });

  it("asks when one title says more than the other, and keeps two books until told", async () => {
    await bring(clip("Dune (A Writer)", 10, FIRST));
    const [plan] = await planBooks(books(clip("Dune: House Atreides (A Writer)", 30, SECOND)));
    expect([plan.known, plan.maybe?.title]).toEqual([undefined, "Dune"]);
    const [joined] = await planBooks([plan.book], [[...plan.keys, plan.maybe!.key]]);
    expect(joined.known?.doc.title).toBe("Dune");
  });

  it("still knows a book saved with the older kind of key", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST));
    await keep(id, "bring", "", { ...(await broughtOf(id))!, keys: ["emma|austen"] });
    expect((await planBooks(books(entry(10, FIRST))))[0].known?.doc.id).toBe(id);
  });
});

describe("a note changed in the shop’s app", () => {
  const file = (note: string) => entry(10, FIRST) + (note ? entry(11, note, "Note") : "");
  const note = async (id: string) => (await listHighlights(id))[0].note;

  it("replaces ours while ours is as it was imported, and an older file doesn’t bring the old one back", async () => {
    const { docIds: [id] } = await bring(file("first thought"));
    await bring(file("A whole new conclusion"));
    expect(await note(id)).toBe("A whole new conclusion");
    expect((await getDoc(id))!.html).toContain("A whole new conclusion");
    expect((await planBooks(books(file("first thought")))).map(changes)).toEqual([0]);
  });

  it("stands under ours when both changed, and leaves ours alone when only ours did", async () => {
    const { docIds: [id] } = await bring(file("first thought"));
    await putHighlight({ ...(await listHighlights(id))[0], note: "my words" });
    await bring(file("first thought") + entry(30, SECOND));
    expect(await note(id)).toBe("my words");
    await bring(file("their words"));
    expect(await note(id)).toBe("my words\ntheir words");
  });
});

describe("colour, date and tags", () => {
  it("gives a colour that means nothing, keeps an unknown date unknown, and writes the tags", async () => {
    const csv = 'Highlight,Book Title,Book Author,Amazon Book ID,Note,Color,Tags,Location Type,Location,Highlighted at\nwords here,Emma,Jane Austen,,,,"a,b",order,1,\n';
    const { docIds: [id] } = await saveBooks(await planBooks(detectAll("r.csv", csv).books));
    const [h] = await listHighlights(id);
    expect(h).toMatchObject({ color: "slate", created: 0, tags: ["a", "b"] });
    await putHighlight({ ...h, note: "edited" });
    expect((await listHighlights(id))[0].created).toBe(0);
  });
});

describe("putting highlights into the book itself", () => {
  const own = (over: Partial<Parameters<typeof saveDoc>[0]> = {}) => saveDoc({
    kind: "book", title: "Emma: A Novel", author: "Jane Austen", siteName: "", url: "", sourceKey: "file:emma", words: 100, leadImage: "", published: "", summary: "", genre: "Fiction", tags: [], userSet: {}, previewOnly: false, extractor: "epub",
    html: `<h2>Chapter 1</h2><p>Emma Woodhouse, handsome, clever, and <em>rich</em>, with a comfortable home.</p><p>Filler.</p><p>“${SECOND}”</p>`, text: "x", ...over,
  });

  it("leaves highlights where they are when their book isn’t on this device, and doesn’t call it Trash", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, SECOND));
    const first = await own();
    await putIntoBook(id, first.id);
    // Too long to sync, or not here yet: the highlights arrived and the book didn't.
    await db().docs.delete(first.id);
    expect(await inBook(id)).toMatchObject({ n: 2, away: 0, elsewhere: 2, rest: 0, book: undefined });
    const other = await own({ sourceKey: "file:emma2" });
    expect(await putIntoBook(id, other.id)).toMatchObject({ found: 0, of: 0 });
    await takeOutOfBook(id);
    expect((await listHighlights(first.id)).map((h) => h.docId)).toEqual([first.id, first.id]);
    expect(await listHighlights(id)).toEqual([]);
  });

  it("finds each quote in the book, keeps the rest, and can take them out again", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, SECOND) + entry(50, "Words that are not in that edition at all."));
    const book = await own();
    expect((await booksFor(id)).map((d) => d.id)).toEqual([book.id]);
    const out = await putIntoBook(id, book.id);
    expect([out.found, out.of]).toEqual([2, 3]);
    await anchored(book.id);
    // Each is there once: in the book, or still in the list.
    expect((await listHighlights(id)).map((h) => h.text)).toEqual(["Words that are not in that edition at all."]);
    expect((await putIntoBook(id, book.id)).found).toBe(0);
    await takeOutOfBook(id);
    expect(await listHighlights(id)).toHaveLength(3);
    await anchored(id);
    expect(await listHighlights(book.id)).toEqual([]);
    expect((await putIntoBook(id, book.id)).found).toBe(2);
  });

  it("puts a highlight into the book over a saved word, which marks nothing", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST));
    const book = await own();
    const text = new DOMParser().parseFromString((await getDoc(book.id))!.html, "text/html").body.textContent!, at = text.indexOf("comfortable");
    await putHighlight({ id: "w", docId: book.id, color: "yellow", note: "", start: at, end: at + 11, text: "comfortable", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false, lookup: { meaning: "At ease.", sentence: "" } });
    expect(await putIntoBook(id, book.id)).toMatchObject({ found: 1, of: 1 });
    expect(await listHighlights(book.id)).toHaveLength(1);
  });

  it("still has them when the book is removed: back to the list, or into a better copy", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, SECOND));
    const first = await own();
    await putIntoBook(id, first.id);
    await removeDoc(first.id);
    expect(await inBook(id)).toMatchObject({ n: 2, away: 2, book: undefined });
    await takeOutOfBook(id);
    expect(await listHighlights(id)).toHaveLength(2);
    await anchored(id);

    await restoreFromTrash("docs", first.id);
    await putIntoBook(id, first.id);
    await removeDoc(first.id);
    // A copy that only has one of the two: that one goes there, the other comes back to the list.
    const second = await own({ sourceKey: "file:emma2", html: `<p>${SECOND}</p>` });
    expect(await putIntoBook(id, second.id)).toMatchObject({ found: 1, of: 2 });
    expect((await listHighlights(second.id)).map((h) => h.text)).toEqual([SECOND.slice(0, -1)]); // the words, without the full stop
    expect((await listHighlights(id)).map((h) => h.text)).toEqual([FIRST]);
    expect(await inBook(id)).toMatchObject({ n: 1, away: 0, rest: 1, book: { id: second.id } });
    await anchored(id);
    await anchored(second.id);
  });
});

describe("two devices that brought in different versions of the file", () => {
  it("makes the page again after sync has joined them, so that every highlight has its words", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, SECOND));
    const mine = (await db().kept.toArray()).find((k) => k.kind === "bring")!;
    const data = mine.data as Brought;
    // What the other device remembers and made, from the longer file: it arrives by sync.
    const more = { ...data.marks[1], text: THIRD, place: "Location 50", range: [50, 51] as [number, number], order: 50, hl: "bh-third" };
    const theirs = { ...mine, data: { ...data, marks: [...data.marks, more] }, updatedAt: mine.updatedAt + 1 };
    await putHighlight({ ...(await listHighlights(id))[0], id: "bh-third", start: 900, end: 900 + THIRD.length, text: THIRD, prefix: "", suffix: "" });
    // jsdom's Blob can't be read as a stream, which packing a row for sync needs.
    vi.stubGlobal("Blob", (await import("node:buffer")).Blob);
    let sent = false;
    await synchronize(db(), async (request: SyncRequest) => {
      if (request.action === "push") return { library: "one", revisions: request.writes.map((_, i) => i + 2) };
      const changes = sent ? [] : [{ ...(await packRow(theirs)), table: "kept", id: theirs.id, v: "other", rev: 1 }];
      sent = true;
      return { library: "one", changes, more: false, collections: [...COLLECTIONS] };
    });
    vi.unstubAllGlobals();
    expect(await body(id)).toContain(THIRD);
    expect((await getDoc(id))!.summary).toBe("3 highlights from Kindle.");
    expect(await listHighlights(id)).toHaveLength(3);
    await anchored(id);
  });
});

describe("only where the words are found without doubt", () => {
  const book = (html: string) => saveDoc({
    kind: "book", title: "Emma", author: "Jane Austen", siteName: "", url: "", sourceKey: `file:${crypto.randomUUID()}`, words: 100, leadImage: "", published: "", summary: "", genre: "Fiction", tags: [], userSet: {}, previewOnly: false, extractor: "epub", html, text: "x",
  });
  const long = "The evening was quiet and the lamp was low when the letter from Highbury arrived at last";
  const where = async (bookId: string) => (await listHighlights(bookId)).map((h) => [h.text, h.start]);
  const html = `<p>She felt freedom. Freedom was hers. ${"filler. ".repeat(3)}</p><p>${FIRST}</p><p>Freedom again. ${long}.</p><p>${THIRD}</p><p>The lamp was low.</p>`;
  const plain = () => new DOMParser().parseFromString(html, "text/html").body.textContent!;

  it("goes in reading order, looks for the whole quote first, and leaves what could be anywhere", async () => {
    // The file has them in the order they were made: a late one first.
    const { docIds: [id] } = await bring(entry(120, "the lamp was low") + entry(10, FIRST) + entry(40, long) + entry(5, "freedom") + entry(60, THIRD));
    const target = await book(html);
    const out = await putIntoBook(id, target.id);
    // "freedom" stands twice before the first one, and nothing says which; "the lamp was low" fits after the third once.
    expect([out.found, out.of]).toEqual([4, 5]);
    // The words are marked, without the full stop after them.
    const expected = [FIRST.slice(0, -1), long, THIRD.slice(0, -1)].map((q) => [q, plain().indexOf(q)]);
    expect(await where(target.id)).toEqual([...expected, ["The lamp was low", plain().lastIndexOf("The lamp was low")]]);
    expect((await listHighlights(id)).map((h) => h.text)).toEqual(["freedom"]);
  });

  it("leaves a lone repeated word alone on a second run, and keeps the first run’s signposts", async () => {
    const { docIds: [id] } = await bring(entry(50, long));
    const target = await book(html);
    await putIntoBook(id, target.id);
    await bring(entry(40, "freedom") + entry(50, long) + entry(90, "lamp was low"));
    expect(await putIntoBook(id, target.id)).toMatchObject({ found: 1, of: 2 });
    expect((await where(target.id)).map(([t]) => t)).toEqual([long, "lamp was low"]);
  });

  it("offers to take them out whenever they are there, with their cards, and undo takes them too", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(60, THIRD));
    await cardsFromHighlights([id]);
    const target = await book(html);
    await putIntoBook(id, target.id);
    expect(await inBook(id)).toMatchObject({ n: 2, rest: 0, book: { id: target.id } });
    expect((await listCards()).every((c) => c.docId === target.id)).toBe(true);
    await takeOutOfBook(id);
    expect(await inBook(id)).toBeNull();
    expect(await listHighlights(target.id)).toEqual([]);
    expect((await listCards()).every((c) => c.docId === id)).toBe(true);
    await anchored(id);
    await putIntoBook(id, target.id);
    await undoImport();
    expect(await listHighlights(target.id)).toEqual([]);
    expect(await allHighlights()).toEqual([]);
    await restoreFromTrash("docs", id);
    await anchored(id);
    expect(await listHighlights(id)).toHaveLength(2);
  });

  it("finds words that follow a heading with no space between, and no parts of words", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(20, "rest"));
    const target = await book(`<h2>Chapter 1</h2><p>${FIRST}</p><p>A forest.</p>`);
    expect(await putIntoBook(id, target.id)).toMatchObject({ found: 1, of: 2 });
    expect((await listHighlights(target.id))[0].start).toBe("Chapter 1".length);
  });

  it("takes out the copies an older version made", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST));
    const target = await book(html);
    const [h] = await listHighlights(id);
    await putHighlight({ ...h, id: "copy", docId: target.id });
    await keep(id, "bring", "", { ...(await broughtOf(id))!, into: { docId: target.id, marks: [h.id] } });
    expect(await inBook(id)).toMatchObject({ n: 1 });
    await takeOutOfBook(id);
    expect(await listHighlights(target.id)).toEqual([]);
    expect(await listHighlights(id)).toHaveLength(1);
  });
});
