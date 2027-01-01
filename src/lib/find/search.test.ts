import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APART_FROM } from "../content";
import { db, setCurrentUser } from "../db";
import { createFolder, markOpened, newArticleNote, newNote, putHighlight, removeDoc, saveDoc, saveNote, updateDoc, type NewDoc } from "../repo";
import { addCard, addTask } from "../study";
import { restoreFromTrash } from "../trash";
import type { Doc, Highlight } from "../types";
import { distance } from "./hints";
import { find, findHints, findLately, findNames, findOverview, holdSearch, type Found, type Question } from "./index";
import { forget } from "./engine";
import { search } from "./search";
import { Shelf } from "./shelf";

const LIMITS = { items: 20, inside: 20, highlights: 20, notes: 20, cards: 20 };
const doc = (title: string, text: string, more: Partial<NewDoc> = {}): NewDoc => ({
  kind: "article", title, author: "", siteName: "", url: "", sourceKey: "t:" + title, html: `<p>${text.split("\n\n").join("</p><p>")}</p>`, text,
  words: text.split(/\s+/).length, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...more,
});
const mark = (h: Partial<Highlight> & { id: string; docId: string; text: string }) =>
  putHighlight({ color: "yellow", note: "", start: 0, end: h.text.length, prefix: "", suffix: "", created: Date.now(), updatedAt: Date.now(), deleted: false, ...h });
const show = (pieces: { text: string; mark: boolean }[]) => pieces.map((p) => (p.mark ? `[${p.text}]` : p.text)).join("");
const question = (q: string, more: Partial<Question> = {}): Question => ({ q, scope: {}, limits: LIMITS, ...more });
/** Everything that is told, the last one being complete. */
async function all(q: string, more?: Partial<Question>): Promise<Found[]> {
  const told: Found[] = [];
  await find(question(q, more), (f) => told.push(f), new AbortController().signal);
  return told;
}
const last = async (q: string, more?: Partial<Question>) => (await all(q, more)).at(-1)!;
const FILL = "Nothing happens in these words at all. ";

beforeEach(() => { forget(); setCurrentUser(`find-${crypto.randomUUID()}`); });
afterEach(() => { vi.restoreAllMocks(); setCurrentUser(null); });

describe("items", () => {
  it("come by title first, then author, then labels, and say why when it isn't in either", async () => {
    await saveDoc(doc("A walk", "x", { tags: ["Harbour"] }));
    await saveDoc(doc("Boats", "x", { author: "Ann Harbour" }));
    await saveDoc(doc("The old harbour", "x"));
    await saveDoc(doc("Harbour", "x"));
    const { items } = await last("harbour");
    expect(items.hits.map((h) => show(h.title))).toEqual(["[Harbour]", "The old [harbour]", "Boats", "A walk"]);
    expect(show(items.hits[2].author)).toBe("Ann [Harbour]");
    expect(items.hits.map((h) => show(h.label))).toEqual(["", "", "", "[Harbour]"]);
    expect(items.total).toBe(4);
  });
  it("are found by the first letter alone, which isn't looked for in texts", async () => {
    await saveDoc(doc("Harbour", "tea"));
    const found = await last("h");
    expect([found.items.total, found.inside.total]).toEqual([1, 0]);
    expect((await last("t")).inside.total).toBe(0);
  });
});

describe("what is on the screen", () => {
  const few = { ...LIMITS, items: 2, inside: 2 };
  beforeEach(async () => { for (const title of ["Lamp", "The lamp", "Old brass lamp", "A very old and very heavy brass lamp"]) await saveDoc(doc(title, "Tea.")); });
  const titles = (f: Found) => f.items.hits.map((h) => h.doc.title);
  const ids = async () => new Map((await last("lamp")).items.hits.map((h) => [h.doc.title, h.id]));

  it("stays where it is, with better ones after it, and nothing is left out at the end", async () => {
    expect(titles(await last("lamp", { limits: few }))).toEqual(["Lamp", "The lamp"]);
    const id = await ids(), keep = { items: [id.get("Old brass lamp")!, id.get("The lamp")!] };
    expect(titles(await last("lamp", { limits: few, keep }))).toEqual(["Old brass lamp", "The lamp", "Lamp"]);
  });
  it("goes when it isn't found any more", async () => {
    const id = await ids(), keep = { items: [id.get("Old brass lamp")!, id.get("Lamp")!] };
    await removeDoc(id.get("Old brass lamp")!);
    expect(titles(await last("lamp", { limits: few, keep }))).toEqual(["Lamp", "The lamp"]);
  });
  it("only grows when more is asked for, also inside one item", async () => {
    const { id } = await saveDoc(doc("Log", Array.from({ length: 30 }, (_, i) => `${i % 3 ? "Oil the lamp" : "The lamp oil"}, day ${i}.\n\n${FILL.repeat(10)}`).join("\n\n")));
    const places = async (inside: number) => (await last("lamp oil", { scope: { item: id }, limits: { ...LIMITS, inside } })).inside.hits[0].places.map((p) => p.at);
    const [some, more] = [await places(12), await places(24)];
    expect([some.length, more.length]).toEqual([12, 24]);
    expect(more.slice(0, 12)).toEqual(some);
  });
});

describe("inside items", () => {
  it("puts the words as they were typed before words close together, before words far apart", async () => {
    await saveDoc(doc("Far", `Deep water.\n\n${FILL.repeat(20)}\n\nHard work.`));
    await saveDoc(doc("Near", "Work can go deep."));
    await saveDoc(doc("Phrase", "It is deep work."));
    await saveDoc(doc("Half", "Only deep here."));
    const { inside } = await last("deep work");
    expect(inside.hits.map((h) => [h.doc.title, h.places[0].rank])).toEqual([["Phrase", 3], ["Near", 2], ["Far", 1]]);
    expect(show(inside.hits[0].places[0].text)).toBe("It is [deep work].");
  });
  it("shows the best three of an item and counts the rest", async () => {
    const parts = Array.from({ length: 9 }, (_, i) => `Lamp number ${i} is lit.\n\n${FILL.repeat(10)}`);
    const { id } = await saveDoc(doc("Lamps", parts.join("\n\n") + "\n\nThe lamp room is up the stairs."));
    const { inside } = await last("lamp room");
    expect(inside.hits[0]).toMatchObject({ id, total: 1 });
    const many = (await last("lamp")).inside.hits[0];
    expect([many.places.length, many.total]).toEqual([3, 10]);
    const whole = (await last("lamp", { scope: { item: id }, limits: { ...LIMITS, inside: 50 } })).inside.hits[0];
    expect(whole.places).toHaveLength(10);
    expect(whole.places.map((p) => p.at)).toEqual([...whole.places.map((p) => p.at)].sort((a, b) => a - b)); // in reading order
  });
  it("names the section, and shows what comes after a heading that has the words", async () => {
    const html = `<p>Before the lamp.</p><h2>The lamp room</h2><p>It is up the stairs. Mind your head.</p><h2>The boat</h2><p>A lamp hangs on it.</p>`;
    await saveDoc(doc("House", "Before the lamp.\n\nThe lamp room\n\nIt is up the stairs. Mind your head.\n\nThe boat\n\nA lamp hangs on it.", { html }));
    const [hit] = (await last("lamp room")).inside.hits;
    expect(hit.places.map((p) => [show(p.section), show(p.text)])).toEqual([["The [lamp room]", "It is up the stairs. Mind your head."]]);
    const page = "Before the lamp.The lamp roomIt is up the stairs. Mind your head.The boatA lamp hangs on it.";
    const boat = (await last('"lamp hangs"')).inside.hits[0].places[0];
    expect([show(boat.section), boat.words]).toEqual(["The boat", "A lamp hangs on it."]);
    expect(Math.abs(boat.at - page.indexOf(boat.words))).toBeLessThan(10); // the reader looks for the words close to it
  });
  it("takes words that are only in the title, but never the title alone", async () => {
    await saveDoc(doc("A history of tea", `The leaves came by ship. ${FILL}`, { author: "Ann Lee" }));
    const { inside, items } = await last("lee tea ship");
    expect(show(inside.hits[0].places[0].text)).toContain("The leaves came by [ship].");
    expect(items.total).toBe(0);
    expect((await last("ann tea")).inside.total).toBe(0);
  });
  it("finds Hindi and words with accents", async () => {
    await saveDoc(doc("आदत", "हर दिन थोड़ा पढ़ने से मन शांत रहता है।"));
    await saveDoc(doc("Drinks", "The Café opens at nine."));
    expect(show((await last("पढने मन")).inside.hits[0].places[0].text)).toBe("हर दिन थोड़ा [पढ़ने] से [मन] शांत रहता है।");
    expect((await last("cafe")).inside.total).toBe(1);
  });
});

describe("what you made", () => {
  let id = "", other = "";
  beforeEach(async () => {
    ({ id } = await saveDoc(doc("The lighthouse", "A lamp on a rock.", { author: "Ann Lee", genre: "Fiction" })));
    ({ id: other } = await saveDoc(doc("Tea", "Hot.", { genre: "Food" })));
    await mark({ id: "h1", docId: id, text: "A lamp on a rock", created: 5 });
    await mark({ id: "h2", docId: id, color: "coral", text: "on a rock", note: "why a lamp?", created: 9 });
    await mark({ id: "h3", docId: other, color: "coral", text: "Hot", created: 7 });
    await saveNote({ ...newNote(), id: "n1", title: "Lamps", text: "Lamps\nBuy oil for the lamp." });
    await saveNote({ ...newNote(), id: "n2", title: "Notes on it", text: "Notes on it\nThe keeper is lonely.", docId: id });
    await addCard({ id: "c1", kind: "cloze", front: "The {{lamp}} is on a rock", back: "lamp", docId: id });
    await addTask({ id: "t1", text: "Buy a lamp" });
  });
  it("is found by its own words, with the colours counted", async () => {
    const found = await last("lamp");
    expect(found.highlights.hits.map((h) => [h.id, show(h.text), show(h.note), h.title])).toEqual([["h2", "on a rock", "why a [lamp]?", "The lighthouse"], ["h1", "A [lamp] on a rock", "", "The lighthouse"]]);
    expect(found.colors).toEqual({ yellow: 1, coral: 1 });
    expect(found.notes.hits.map((n) => [show(n.title), show(n.text)])).toEqual([["[Lamps]", "Buy oil for the [lamp]."]]);
    expect(found.cards.hits.map((c) => [c.type, show(c.front), show(c.back)]).sort()).toEqual([["card", "The [lamp] is on a rock", ""], ["task", "Buy a [lamp]", ""]]);
  });
  it("shows a highlight over two paragraphs with its words apart", async () => {
    await mark({ id: "h4", docId: id, text: "before the walk.Always stretch", words: "before the walk.\nAlways stretch" });
    expect((await last("stretch")).highlights.hits.map((h) => show(h.text))).toEqual(["before the walk.\nAlways [stretch]"]);
  });
  it("can be looked at for one colour, one item, one genre", async () => {
    const coral = await last("lamp", { scope: { meaning: "coral" } });
    expect([coral.items.total, coral.inside.total, coral.highlights.total, coral.notes.total, coral.cards.total]).toEqual([0, 0, 1, 0, 0]);
    expect(coral.colors).toEqual({ yellow: 1, coral: 1 }); // the other colours can still be chosen
    expect((await last("", { scope: { meaning: "coral" } })).highlights.hits.map((h) => h.id)).toEqual(["h2", "h3"]);
    const one = await last("", { scope: { item: id } });
    expect([one.within, one.items.total, one.highlights.total, one.notes.total, one.cards.total]).toEqual(["The lighthouse", 0, 2, 1, 1]);
    expect((await last("lamp", { scope: { genre: "Food" } })).highlights.total).toBe(0);
    expect((await last("", { scope: { author: "ann lee" } })).items.hits.map((h) => h.id)).toEqual([id]);
  });
  it("goes with an item that is moved to Trash, and comes back with it", async () => {
    await removeDoc(id);
    let found = await last("lamp");
    expect([found.inside.total, found.highlights.total, found.cards.total, found.notes.total]).toEqual([0, 0, 1, 1]); // the action and the note stand on their own
    await restoreFromTrash("docs", id);
    found = await last("lamp");
    expect([found.inside.total, found.highlights.total, found.cards.total]).toEqual([1, 2, 2]);
  });
});

describe("the shelf", () => {
  it("looks inside long items, which are read last, and in folders with the folders in them", async () => {
    const outer = await createFolder("Books"), inner = await createFolder("Old", outer.id);
    const long = await saveDoc(doc("Long", `${FILL.repeat(APART_FROM / 30)}The lamp is here. ${FILL}`, { folderId: inner.id }));
    await saveDoc(doc("Short", "A lamp."));
    expect((await db().docs.get(long.id))!.apart).toBe(true);
    const found = await last("lamp");
    expect(found.inside.hits.map((h) => h.doc.title).sort()).toEqual(["Long", "Short"]);
    expect([found.looked, found.of]).toEqual([2, 2]);
    const inFolder = await last("lamp", { scope: { folder: outer.id } });
    expect([inFolder.inside.hits.map((h) => h.id), inFolder.within, inFolder.of]).toEqual([[long.id], "Books", 1]);
    expect((await last("lamp", { scope: { folder: "unfiled" } })).inside.hits.map((h) => h.doc.title)).toEqual(["Short"]);
    expect((await last("old")).folders.map((f) => [show(f.name), f.path, f.n])).toEqual([["[Old]", "Books / Old", 1]]);
    expect((await last("old", { scope: { folder: outer.id } })).folders).toEqual([]);
  });
  it("hears of changes: a new item, new words, a new title", async () => {
    const { id } = await saveDoc(doc("One", "A lamp."));
    expect((await last("lamp")).inside.total).toBe(1);
    await saveDoc(doc("Two", "Another lamp."));
    expect((await last("lamp")).inside.total).toBe(2);
    await updateDoc(id, { title: "Lamp", text: "Nothing.", html: "<p>Nothing.</p>" });
    const found = await last("lamp");
    expect([found.items.hits.map((h) => h.id), found.inside.hits.map((h) => h.doc.title)]).toEqual([[id], ["Two"]]);
  });
  it("gives everything, whoever asks and however many ask at the same time", async () => {
    for (let i = 0; i < 130; i++) await saveDoc(doc(`Item ${i}`, i % 2 ? "A lamp." : "Dark."));
    const several = await Promise.all([last("lamp"), last("dark"), last("lamp"), findNames()]);
    expect(several.slice(0, 3).map((f) => (f as Found).inside.total)).toEqual([65, 65, 65]);
    expect((several[3] as { items: unknown[] }).items).toHaveLength(130);
    // A change while a search is going on: neither of them waits for ever.
    const going = last("lamp");
    await saveDoc(doc("One more", "A lamp."));
    expect([65, 66]).toContain((await going).inside.total);
    expect((await last("lamp")).inside.total).toBe(66);
  });
  it("tells what it has on the way when it takes long, then all of it", async () => {
    for (let i = 0; i < 90; i++) await saveDoc(doc(`Item ${i}`, "A lamp."));
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 5));
    const told = await all("lamp");
    expect(told.length).toBeGreaterThan(2);
    expect(told.map((f) => f.done)).toEqual([...told.slice(1).map(() => false), true]);
    expect(told.at(-1)!.inside.total).toBe(90);
    expect(told[0].inside.total).toBeLessThan(90);
    expect(told.every((f, i) => !i || f.looked >= told[i - 1].looked)).toBe(true);
  });
  it("tells every name before what is inside, so that nothing has to move down for it", async () => {
    const { id } = await createFolder("Lamps");
    for (let i = 0; i < 90; i++) await saveDoc(doc(i < 5 ? `Lamp ${i}` : `Item ${i}`, "A lamp.", { folderId: i < 5 ? id : "" })); // the first ones are read last
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 5));
    const told = await all("lamp"), below = told.filter((f) => f.inside.total);
    expect(below.length).toBeGreaterThan(2);
    expect(below.map((f) => [f.items.total, f.folders[0].n])).toEqual(below.map(() => [5, 5]));
    expect(told.filter((f) => f.items.total).every((f) => f.folders.length === 1)).toBe(true);
  });
  it("stops when nobody wants to know any more", async () => {
    for (let i = 0; i < 90; i++) await saveDoc(doc(`Item ${i}`, "A lamp."));
    const shelf = new Shelf(), stop = new AbortController(), told = vi.fn();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 5));
    const read = vi.spyOn(shelf, "doc");
    const going = search(shelf, question("lamp"), (f) => { told(f); stop.abort(); }, stop.signal);
    await going;
    expect(told).toHaveBeenCalledTimes(1);
    expect(told.mock.calls[0][0].done).toBe(false);
    expect(read.mock.calls.length).toBeLessThan(90);
    await find(question("lamp"), told, AbortSignal.abort());
    expect(told).toHaveBeenCalledTimes(1);
  });
  it("reads again what there is no room for", async () => {
    for (let i = 0; i < 5; i++) await saveDoc(doc(`Item ${i}`, `A lamp. ${FILL}`));
    const shelf = new Shelf(), told: Found[] = [], look = () => search(shelf, question("lamp"), (f) => told.push(f), new AbortController().signal);
    Reflect.set(shelf, "room", 250);
    await look(); await look();
    expect([...shelf.items.values()].filter((item) => item.kept)).toHaveLength(2);
    expect(told.filter((f) => f.done).map((f) => [f.inside.total, f.looked, f.of])).toEqual([[5, 5, 5], [5, 5, 5]]);
  });
  it("copes with an empty library", async () => {
    expect(await last("lamp")).toMatchObject({ done: true, looked: 0, of: 0, items: { total: 0 }, inside: { total: 0 } });
    expect(await findOverview()).toEqual({ items: 0, reading: [], genres: [], tags: [], authors: [] });
    expect([await findNames(), await findLately()]).toEqual([{ items: [], notes: [], folders: [] }, []]);
  });
  it("can be told that a screen is open, and that it closed", async () => {
    await saveDoc(doc("One", `${FILL.repeat(APART_FROM / 30)}lamp`));
    const close = holdSearch();
    expect((await last("lamp")).inside.total).toBe(1);
    close(); close();
  });
});

describe("looking around", () => {
  it("counts genres, tags and authors, the most common first, and gives what is under way", async () => {
    await saveDoc(doc("a", "x", { genre: "Food", tags: ["tea", "Slow"], author: "Ann Lee" }));
    await saveDoc(doc("b", "x", { genre: "Fiction", tags: ["tea"], author: "ann lee" }));
    const { id } = await saveDoc(doc("c", "x", { genre: "Fiction" }));
    await updateDoc(id, { progress: 0.4, openedAt: 5 } as Partial<Doc>);
    const o = await findOverview();
    expect(o.items).toBe(3);
    expect(o.genres).toEqual([{ name: "Fiction", n: 2 }, { name: "Food", n: 1 }]);
    expect(o.tags).toEqual([{ name: "tea", n: 2 }, { name: "Slow", n: 1 }]);
    expect(o.authors).toEqual([expect.objectContaining({ n: 2 })]);
    expect(o.reading.map((d) => d.id)).toEqual([id]);
  });
  it("knows every name there is to jump to", async () => {
    const outer = await createFolder("Books"), inner = await createFolder("Old", outer.id);
    const { id } = await saveDoc(doc("The lighthouse", "x", { author: "Ann Lee", kind: "book" })), gone = await saveDoc(doc("Gone", "x"));
    await saveNote({ ...newNote(), id: "n1", title: "Shopping", text: "Shopping\nTea" });
    await saveNote({ ...newArticleNote(id), title: "Thoughts", text: "Thoughts" });
    await removeDoc(gone.id);
    const { items, notes, folders } = await findNames();
    expect(items).toEqual([{ id, title: "The lighthouse", author: "Ann Lee", kind: "book", openedAt: 0 }]);
    expect(notes.map((n) => [n.title, n.about]).sort()).toEqual([["Shopping", ""], ["Thoughts", "The lighthouse"]]);
    expect(folders).toEqual([{ id: outer.id, name: "Books", path: "Books" }, { id: inner.id, name: "Old", path: "Books / Old" }]);
  });
  it("knows at once what was opened last", async () => {
    const [a, b, , gone] = [await saveDoc(doc("a", "x")), await saveDoc(doc("b", "x")), await saveDoc(doc("never", "x")), await saveDoc(doc("gone", "x"))];
    for (const [d, at] of [[b, 30], [gone, 20], [a, 10]] as const) await markOpened(d.id, at);
    await removeDoc(gone.id);
    expect((await findLately()).map((d) => [d.title, d.openedAt]).sort()).toEqual([["a", 10], ["b", 30]]);
  });
});

describe("when nothing is found", () => {
  const hints = async (q: string, scope = {}) => (await findHints(question(q, { scope }), new AbortController().signal)).map((h) => [h.why, h.q]);
  beforeEach(async () => {
    await saveDoc(doc("On attention", "Attention wanders. The testing effect is strong. Kierkegaard wrote about dread.", { genre: "Psychology" }));
    await saveDoc(doc("Tea", "Tea takes four minutes.", { genre: "Food" }));
  });
  it("suggests the word as it is spelled in the library", async () => {
    expect(await hints("atention")).toEqual([["spelling", "Attention"]]);
    expect(await hints("kirkegaard dread")).toEqual([["spelling", "Kierkegaard dread"]]);
    expect(await hints("tesitng effect")).toEqual([["spelling", "testing effect"]]);
    expect(await hints("atention minutes")).toEqual([["fewer", "Attention"], ["fewer", "minutes"]]); // they never go together
  });
  it("suggests fewer words, no quotation marks, or the whole library, each only when that finds something", async () => {
    expect(await hints("attention minutes")).toEqual([["fewer", "attention"], ["fewer", "minutes"]]);
    expect(await hints("attention minutes tea")).toEqual([["fewer", "minutes tea"], ["fewer", "attention"]]);
    expect(await hints('"effect testing"')).toEqual([["quotes", "effect testing"]]);
    expect(await hints("minutes", { genre: "Psychology" })).toEqual([["everywhere", "minutes"]]);
    expect(await hints("zzzzzz")).toEqual([]);
    expect(await hints("")).toEqual([]);
  });
  it("measures how far two words are apart", () => {
    expect([distance("tea", "tea", 2), distance("atention", "attention", 2), distance("tesitng", "testing", 2), distance("lamp", "harbour", 2), distance("abc", "xyz", 2)]).toEqual([0, 1, 1, 3, 3]);
  });
});

describe("the language of what is found", () => {
  it("is told with highlights, cards and actions, and a note's by its own words", async () => {
    const d = await saveDoc(doc("सुबह की सैर", "पढ़ना एक आदत है।", { lang: "hi" }));
    await mark({ id: "h1", docId: d.id, text: "पढ़ना एक आदत है।" });
    await addCard({ docId: d.id, front: "आदत क्या है?", back: "पढ़ना" });
    await saveNote({ ...newArticleNote(d.id), title: "आदत", text: "My own words about it" });
    const found = await last("आदत");
    expect(found.highlights.hits[0].lang).toBe("hi");
    expect(found.cards.hits[0]).toMatchObject({ lang: "hi", aboutLang: "hi" });
    expect(found.notes.hits[0].aboutLang).toBe("hi");
    expect(found.notes.hits[0].lang).toBeUndefined(); // mostly English words
  });
});
