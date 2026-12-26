// Doubles: found when they are the same thing, and left alone when they only look a little alike.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { findDoubles, findGroups, pairKey, saidProgress, saidTraces, tracesOf } from "./duplicates";
import { putHighlight, removeDoc, saveDoc, updateDoc } from "./repo";
import { addCard } from "./study";
import { restoreFromTrash } from "./trash";
import type { NewDoc } from "./repo";

beforeEach(() => setCurrentUser(`doubles-${crypto.randomUUID()}`));
/** Words that hardly repeat, different for each seed. */
const prose = (words: number, seed: number) => {
  let a = seed * 0x9e3779b1;
  const random = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const sound = () => "bdfgklmnprstvz"[Math.floor(random() * 14)] + "aeiou"[Math.floor(random() * 5)];
  return Array.from({ length: words }, () => (random() < 0.4 ? ["the", "of", "and", "a", "in", "is", "it"][Math.floor(random() * 7)] : sound() + sound() + (random() < 0.5 ? sound() : ""))).join(" ");
};
let n = 0;
const item = (o: Partial<NewDoc>): NewDoc => {
  const text = o.text ?? prose(400, ++n);
  return { kind: "article", title: `Item ${n}`, author: "", siteName: "", url: "", sourceKey: `t:${++n}`, html: "", text, words: text.split(/\s+/).length, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...o };
};
const save = (o: Partial<NewDoc>) => saveDoc(item(o));
/** A book: its row in the library only has the first lines and the number of words. */
const book = (o: Partial<NewDoc>) => item({ kind: "book", text: prose(24_000, ++n), html: "x".repeat(120_000), ...o });
/** Is `b` told to be a double of `a`, once `a` is in the library? */
const why = async (a: Partial<NewDoc>, b: Partial<NewDoc>) => { const saved = await save(a); const [d] = await findDoubles(item(b)); expect(d?.doc.id ?? saved.id).toBe(saved.id); return d?.why ?? ""; };
/** The same words, with every so many of them changed. */
const edited = (text: string, every: number) => text.split(" ").map((w, i) => (i % every === every - 1 ? "changed" : w)).join(" ");

describe("the same thing", () => {
  it("is known by its file or its address", async () => {
    expect(await why({ sourceKey: "file:abc" }, { sourceKey: "file:abc" })).toBe("same");
    // A saved web page that says where it is from, and the link itself.
    expect(await why({ sourceKey: "url:sea.example/tides", url: "https://sea.example/tides" }, { sourceKey: "file:1", url: "http://www.sea.example/tides/?utm_source=x" })).toBe("same");
  });
  it("isn't found in Trash, and an item isn't its own double", async () => {
    const d = await save({ sourceKey: "file:abc" });
    expect(await findDoubles(d)).toEqual([]);
    await removeDoc(d.id);
    expect(await findDoubles(item({ sourceKey: "file:abc" }))).toEqual([]);
  });
  it("is told before what only looks alike", async () => {
    const text = prose(300, 77), like = await save({ title: "Tides", author: "Ann Lee", text }), same = await save({ title: "Other", sourceKey: "file:abc" });
    expect((await findDoubles(item({ title: "Tides", author: "Ann Lee", text, sourceKey: "file:abc" }))).map((d) => [d.doc.id, d.why])).toEqual([[same.id, "same"], [like.id, "title"]]);
  });
});

describe("the same title and author", () => {
  const emma = { title: "Emma", author: "Jane Austen" };
  it.each<[string, Partial<NewDoc>, Partial<NewDoc>]>([
    ["in two editions", emma, { title: "EMMA (Penguin Classics)", author: "Austen, Jane, 1775-1817" }],
    ["with an initial", { title: "The Hobbit", author: "J. R. R. Tolkien" }, { title: "Hobbit, The", author: "John Tolkien" }],
    ["with the number written out", { title: "Dune, Part Two", author: "Frank Herbert" }, { title: "Dune vol. II", author: "Frank Herbert" }],
    ["with accents and signs", { title: "L’Étranger", author: "Albert Camus" }, { title: "L'Etranger", author: "ALBERT CAMUS" }],
    ["in Hindi", { title: "गोदान", author: "प्रेमचंद" }, { title: "गोदान [हिन्दी]", author: "मुंशी प्रेमचंद" }],
  ])("%s", async (_, a, b) => { expect(await why(book(a), book(b))).toBe("title"); });

  it("with a subtitle, when they are about as long", async () => {
    const a = { title: "Frankenstein", author: "Mary Shelley" }, b = { title: "Frankenstein; Or, The Modern Prometheus", author: "Mary Wollstonecraft Shelley" };
    expect(await why(book(a), book(b))).toBe("title");
    // A guide to a book has its name and author too, but not its length.
    expect(await why(book({ title: "Middlemarch", author: "George Eliot", words: 316_000 }), book({ title: "Middlemarch: Notes and Questions", author: "George Eliot", words: 30_000 }))).toBe("");
  });
  it("of a story with another preface", async () => {
    const story = prose(6000, 50), it = { title: "The Yellow Wallpaper", author: "Charlotte Perkins Gilman" };
    expect(await why({ ...it, text: story }, { ...it, text: `${prose(1500, 51)} ${story}` })).toBe("title");
  });
  it("with the site's name after it", async () => {
    const text = prose(500, 9);
    expect(await why({ title: "Why the sea is salt", siteName: "The Tide", url: "https://tide.example/a", text }, { title: "Why the sea is salt | The Tide", siteName: "The Tide", url: "https://tide.example/b", text: edited(text, 9) })).toBe("title");
  });

  it.each<[string, Partial<NewDoc>, Partial<NewDoc>]>([
    ["another author", emma, { title: "Emma", author: "Alexander McCall Smith" }],
    ["the next part", { title: "The History of the Sea, Part 1", author: "Ann Lee" }, { title: "The History of the Sea, Part 2", author: "Ann Lee" }],
    ["the next volume", { title: "Capital, Volume I", author: "Karl Marx" }, { title: "Capital, Volume II", author: "Karl Marx" }],
    ["another edition", { title: "Biology (10th Edition)", author: "Jane B. Reece" }, { title: "Biology (11th Edition)", author: "Jane B. Reece" }],
    ["another book of the series", { title: "The Lord of the Rings: The Two Towers", author: "J. R. R. Tolkien" }, { title: "The Lord of the Rings: The Return of the King", author: "J. R. R. Tolkien" }],
    ["another vowel in Hindi", { title: "काल", author: "अज्ञेय" }, { title: "काली", author: "अज्ञेय" }],
  ])("but not %s", async (_, a, b) => { expect(await why(book(a), book(b))).toBe(""); });

  it("but not another issue of the same column", async () => {
    const column = { title: "Letters to the editor", author: "The Editors", siteName: "The Tide", url: "https://tide.example/may" };
    expect(await why({ ...column, text: prose(400, 1) }, { ...column, url: "https://tide.example/june", text: `${prose(12, 1)} ${prose(400, 2)}` })).toBe("");
  });
});

describe("nearly the same text", () => {
  const text = prose(900, 5);
  it("under another title, or on another site", async () => {
    expect(await why({ title: "How the tides work", url: "https://a.example/1", text }, { title: "Pasted text", siteName: "Pasted", text: `Share this story ${edited(text, 40)}` })).toBe("text");
  });
  it("only when most of it is the same", async () => {
    expect(await why({ text }, { text: `${prose(400, 5)} ${prose(500, 6)}`, title: "Another" })).toBe("");
    expect(await why({ text }, { text: prose(900, 8), title: "Another" })).toBe("");
    // The beginning of something, with much more after it.
    expect(await why({ text }, { text: `${text} ${prose(2000, 9)}`, title: "Another" })).toBe("");
  });
  it("but not when the title gives another number", async () => {
    expect(await why({ title: "Contract v1", text }, { title: "Contract v2", text: edited(text, 60) })).toBe("");
  });
  it("and not from a few words", async () => {
    expect(await why({ title: "Milk", text: "Buy some milk today" }, { title: "Shopping", text: "Buy some milk today" })).toBe("");
  });
  it("of long books, from the first lines and the size", async () => {
    const b = book({ title: "The Harbour Years" });
    expect(await why(b, { ...b, title: "Harbour years complete", sourceKey: "file:2" })).toBe("text");
    const c = book({ title: "Sea Tales" });
    expect(await why(c, { ...c, title: "Sea Tales retold", sourceKey: "file:3", words: c.words * 2 })).toBe("");
  });
  it("in writing without spaces", async () => {
    const zh = Array.from({ length: 300 }, (_, i) => String.fromCodePoint(0x4e00 + ((i * 7919) % 5000))).join("");
    expect(await why({ title: "海", text: zh, words: 300 }, { title: "大海", text: `${zh}新`, words: 301 })).toBe("text");
  });
  it("but an AI summary isn't the page", async () => {
    expect(await why({ kind: "web-summary", title: "Tides", url: "https://a.example/1", sourceKey: "" }, { title: "Tides", url: "https://a.example/1" })).toBe("");
  });
});

describe("the whole library", () => {
  it("in groups, without the pairs that are known to differ", async () => {
    const text = prose(500, 31), a = await save({ title: "Tides", author: "Ann Lee", text }), b = await save({ title: "Tides", author: "Lee, Ann", text: edited(text, 25) }), c = await save({ title: "On tides", text: edited(text, 30) });
    const e1 = await saveDoc(book({ title: "Emma", author: "Jane Austen" })), e2 = await saveDoc(book({ title: "Emma: A Novel", author: "Jane Austen" }));
    await saveDoc(book({ title: "Emma", author: "Alexander McCall Smith" }));
    await save({}); await save({});
    const groups = await findGroups(new Set());
    expect(groups.map((g) => [g.docs.map((d) => d.id).sort(), g.why])).toEqual([[[e1.id, e2.id].sort(), "title"], [[a.id, b.id, c.id].sort(), "text"]]);
    const not = new Set([pairKey(e2.id, e1.id), pairKey(a.id, c.id), pairKey(b.id, c.id)]);
    expect((await findGroups(not)).map((g) => g.docs.map((d) => d.id).sort())).toEqual([[a.id, b.id].sort()]);
  });
  it("notices what changed since it last looked", async () => {
    const a = await save({ title: "Tides", author: "Ann Lee" }), b = await save({ title: "Moon", author: "Ann Lee", text: a.text });
    expect(await findGroups(new Set())).toHaveLength(1);
    await removeDoc(b.id);
    expect(await findGroups(new Set())).toHaveLength(0);
    await restoreFromTrash("docs", b.id);
    expect(await findGroups(new Set())).toHaveLength(1);
    await updateDoc(b.id, { title: "Moon, part 2" });
    await updateDoc(a.id, { title: "Tides, part 1" });
    expect(await findGroups(new Set())).toHaveLength(0);
  });
  it("is quick for 2,000 items, and at once the second time", async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => ({ ...item({ title: `Report about ${prose(3, i)}`, author: `Writer ${i % 90}`, siteName: "The Tide", text: prose(250, i % 1990) }), id: `d${i}`, addedAt: i, openedAt: 0, progress: 0, done: false, updatedAt: i + 1, deleted: false, folderId: "" }));
    await db().docs.bulkPut(rows);
    const t0 = performance.now(), groups = await findGroups(new Set()), t1 = performance.now();
    await findDoubles(item({ title: "Nothing like it" }));
    const t2 = performance.now();
    expect(groups).toHaveLength(10);
    // Generous: about 1 s here, most of it the test database.
    expect(t1 - t0).toBeLessThan(15_000);
    expect(t2 - t1).toBeLessThan((t1 - t0) / 3);
  }, 60_000);
});

describe("what an item has", () => {
  it("is counted and said in a few words", async () => {
    const d = await save({});
    expect(saidTraces(await tracesOf(d.id))).toBe("");
    const mark = (id: string, note = "") => putHighlight({ id, docId: d.id, start: 0, end: 5, text: "words", prefix: "", suffix: "", color: "yellow", note, created: 1, updatedAt: 1, deleted: false } as never);
    await mark("h1"); await mark("h2", "Look up"); await mark("h3");
    await addCard({ front: "Q", back: "A", docId: d.id });
    expect(saidTraces(await tracesOf(d.id))).toBe("3 highlights, 1 note, 1 flashcard");
    expect([saidProgress({ progress: 0.402, done: false }), saidProgress({ progress: 0.001, done: false }), saidProgress({ progress: 1, done: true })]).toEqual(["40% read", "", "finished"]);
  });
});

