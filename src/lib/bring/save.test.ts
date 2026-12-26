// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, setCurrentUser } from "../db";
import { sanitizeArticle } from "../extract/sanitize";
import { getDoc, listDocs, listHighlights, putHighlight, removeDoc, removeHighlight, saveDoc, setPosition, updateDoc } from "../repo";
import { listCards } from "../study";
import { cardsFromHighlights } from "./cards";
import { booksFor, putIntoBook, takeOutOfBook } from "./inbook";
import { planBooks, saveBooks, saveWords, undoImport, changes } from "./save";
import { detectAll } from "./testing";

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

describe("putting highlights into the book itself", () => {
  const own = () => saveDoc({
    kind: "book", title: "Emma: A Novel", author: "Jane Austen", siteName: "", url: "", sourceKey: "file:emma", words: 100, leadImage: "", published: "", summary: "", genre: "Fiction", tags: [], userSet: {}, previewOnly: false, extractor: "epub",
    html: `<h2>Chapter 1</h2><p>Emma Woodhouse, handsome, clever, and <em>rich</em>, with a comfortable home.</p><p>Filler.</p><p>“${SECOND}”</p>`, text: "x",
  });

  it("finds each quote in the book, keeps the rest, and can take them out again", async () => {
    const { docIds: [id] } = await bring(entry(10, FIRST) + entry(30, SECOND) + entry(50, "Words that are not in that edition at all."));
    const book = await own();
    expect((await booksFor(id)).map((d) => d.id)).toEqual([book.id]);
    const out = await putIntoBook(id, book.id);
    expect([out.found, out.of]).toEqual([2, 3]);
    await anchored(book.id);
    expect(await listHighlights(id)).toHaveLength(3);
    expect((await putIntoBook(id, book.id)).found).toBe(0);
    await takeOutOfBook(id, out.ids);
    expect(await listHighlights(book.id)).toEqual([]);
    expect((await putIntoBook(id, book.id)).found).toBe(2);
  });
});
