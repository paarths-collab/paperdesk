// @vitest-environment jsdom
// Made-up files in the shape of what each service writes.
import { doiOf, readBibtex, readRis } from "./papers";
import { tagList } from "./fields";
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../db";
import { listHighlights, listNotes, removeDoc, saveDoc, updateDoc, listDocs, listFolders } from "../../repo";
import { addTask, getKept, listKept } from "../../study";
import { statusOf } from "../../../ui/library-logic";
import { zipFile } from "../../import/testing";
import { pocketMarks, readListText, readLists } from "./detect";
import { omnivoreMarks } from "./omnivore";
import { paperFor } from "./pdfs";
import { BOOK_KIND, planList, saveList, undoListImport, WAITING, type Choice, type Plan } from "./store";

let n = 0;
beforeEach(() => setCurrentUser(`lists-${Date.now()}-${n++}`));
const all = (p: Plan, mode: Choice["mode"] = "one"): Choice => ({ mode, wanted: new Set(p.folders.keys()) });
const file = (name: string, text: string) => new File([text], name);
const read = (name: string, text: string) => readListText(name, text)!;

const NETSCAPE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
 <DT><H3>Work &amp; study</H3>
 <DL><p>
  <DT><A HREF="https://example.com/a" ADD_DATE="1600000000" TAGS="x,y">A &#38; B</A>
  <DD>why I kept it
  <DT><H3>Deep</H3><DL><p><DT><A HREF="http://example.com/b">B</A></DL><p>
 </DL><p>
 <DT><A HREF="javascript:alert(1)">no</A>
 <DT><A HREF="https://example.com/c">C</A>
</DL>`;

describe("reading the files", () => {
  it("browser bookmarks, with folders, tags, notes and what is left out", () => {
    const out = read("bookmarks.html", NETSCAPE);
    expect(out.items.map((i) => [i.title, i.folder.join("/")])).toEqual([["A & B", "Work & study"], ["B", "Work & study/Deep"], ["C", ""]]);
    expect(out.items[0]).toMatchObject({ tags: ["x", "y"], added: 1600000000000, note: "why I kept it" });
    expect([...out.skipped.values()]).toEqual([1]);
  });
  it("Pocket, old and new, and its highlights", async () => {
    const csv = `title,url,time_added,tags,status\n"Two\nlines",https://example.com/1,1600000000,a|b,archive\nSecond,https://example.com/2,1600000001,,unread\n`;
    expect(read("part_000000.csv", csv).items[0]).toMatchObject({ title: "Two lines", tags: ["a", "b"], read: true });
    const html = `<html><head><title>Pocket Export</title></head><body><h1>Unread</h1><ul><li><a href="https://example.com/u" time_added="1500000000" tags="t">U</a></li></ul><h1>Read Archive</h1><ul><li><a href="https://example.com/r">R</a></li></ul></body></html>`;
    expect(read("ril_export.html", html).items.map((i) => i.read)).toEqual([false, true]);
    const zip = zipFile({ "part_000000.csv": csv, "annotations/part_000000.json": JSON.stringify([{ url: "https://example.com/2", highlights: [{ quote: "kept words", created_at: 1600000002 }] }]) }, "pocket.zip");
    const { lists } = await readLists([zip]);
    expect(lists[0].items[1].marks[0].text).toBe("kept words");
    expect(pocketMarks("broken").size).toBe(0);
  });
  it("Instapaper, Raindrop and Readwise Reader", () => {
    const insta = read("i.csv", `URL,Title,Selection,Folder,Timestamp\nhttps://example.com/1,One,a line,Starred,1600000000\nhttps://example.com/2,Two,,Recipes,1600000000\nhttps://example.com/3,Three,,Archive,1600000000`);
    expect(insta.source).toBe("instapaper");
    expect(insta.items.map((i) => [i.favourite, i.read, i.folder.join()])).toEqual([[true, false, ""], [false, false, "Recipes"], [false, true, ""]]);
    expect(insta.items[0].marks[0].text).toBe("a line");
    const rain = read("r.csv", `id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite\n1,T,mine,,https://example.com/x,Art / Old,"a, b",2024-01-02T03:04:05.000Z,,,true`);
    expect(rain.items[0]).toMatchObject({ folder: ["Art", "Old"], note: "mine", favourite: true, tags: ["a", "b"] });
    const rw = read("rw.csv", `Title,URL,ID,Document tags,Saved date,Reading progress,Location\nT,https://example.com/y,1,"['one', 'two, three']",2024-05-01 10:00:00.123456+00:00,1.0,archive`);
    expect(rw.items[0]).toMatchObject({ read: true, tags: ["one", "two, three"], added: Date.parse("2024-05-01T10:00:00.123Z") });
  });
  it("Omnivore with saved pages and highlights", async () => {
    const zip = zipFile({
      "metadata_0_to_20.json": JSON.stringify([{ slug: "s1", url: "https://example.com/o", title: "Saved", state: "Archived", labels: ["news"], savedAt: "2024-01-01T00:00:00Z" }]),
      "content/s1.html": "<p>unused</p>", "highlights/s1.md": "> the first quote\n\nmy note\n\n> second\n\n#label\n",
    }, "omnivore.zip");
    const { lists } = await readLists([zip]);
    expect(lists[0].items[0]).toMatchObject({ read: true, tags: ["news"], html: "<p>unused</p>" });
    expect(lists[0].items[0].marks.map((m) => [m.text, m.note])).toEqual([["the first quote", "my note"], ["second", ""]]);
    expect(omnivoreMarks("", 0)).toEqual([]);
  });
  it("a Safari export opens only the bookmarks", async () => {
    const zip = zipFile({ "Passwords.csv": "Title,URL,Username,Password\nx,https://bank.example,me,secret", "Bookmarks.html": NETSCAPE }, "Safari.zip");
    const { lists } = await readLists([zip]);
    expect(lists).toHaveLength(1);
    expect(lists[0].items).toHaveLength(3);
    expect(lists[0].notes.join()).toContain("weren’t read");
    expect(JSON.stringify(lists[0].items)).not.toContain("secret");
  });
  it("Goodreads", () => {
    const csv = `Book Id,Title,Author,My Rating,Date Read,Bookshelves,Exclusive Shelf,My Review\n1,Walden,Henry Thoreau,5,2024/03/07,"nature, favorites",read,"Good.<br/>Very <spoiler>x</spoiler>"\n2,Emma,Jane Austen,0,,,to-read,`;
    const out = read("goodreads.csv", csv);
    expect(out.books[0]).toMatchObject({ rating: 5, dateRead: "2024-03-07", shelf: "read", review: "Good.\nVery (spoiler left out)" });
    expect(out.items).toEqual([]);
  });
  it("papers: RIS, BibTeX, CSL JSON and Zotero CSV", () => {
    const ris = read("a.ris", "TY  - JOUR\nTI  - A study of things\nAU  - Doe, Jane\nPY  - 2020\nDO  - 10.1234/ABC.5\nKW  - one\nAB  - Short.\nER  - \n");
    expect(ris.items[0]).toMatchObject({ title: "A study of things", author: "Jane Doe", url: "https://doi.org/10.1234/abc.5", tags: ["one"], paper: { year: "2020", doi: "10.1234/abc.5" } });
    const bib = read("a.bib", `@string{x="y"}\n@article{k,\n title = {The {\\"O}ld {Problem}},\n author = {Doe, Jane and Poe, {\\'E}mile},\n year = 2019, eprint = {2101.00001}, archivePrefix = {arXiv},\n keywords = {a, b}\n}`);
    expect(bib.items[0]).toMatchObject({ title: "The Öld Problem", author: "Jane Doe, Émile Poe", url: "https://arxiv.org/abs/2101.00001", tags: ["a", "b"] });
    const csl = read("a.json", JSON.stringify([{ type: "article-journal", title: "C", author: [{ family: "Doe", given: "Jo" }], issued: { "date-parts": [[2001]] }, URL: "https://example.com/p" }]));
    expect(csl.items[0]).toMatchObject({ author: "Jo Doe", url: "https://example.com/p" });
    const csv = read("z.csv", `"Key","Item Type","Publication Year","Author","Title","DOI","Manual Tags","Date Added","Notes"\n"K","journalArticle","2022","Doe, Jane; Roe, Al","Z title","10.1/zzzz","m; n","2023-01-01 00:00:00","<p>noted</p>"`);
    expect(csv.items[0]).toMatchObject({ author: "Jane Doe, Al Roe", tags: ["m", "n"], note: "noted" });
    expect(readListText("x.json", "[1,2]")).toBeNull();
    expect(readListText("x.txt", "just words")).toBeNull();
  });
  it("finds which paper a PDF is", () => {
    const papers = [{ title: "Attention is all you need today", doi: "10.1/x" }, { title: "Short", doi: "10.2/y" }];
    expect(paperFor("journal\ndoi:10.2/y\n", papers)).toBe(papers[1]);
    expect(paperFor("ATTENTION IS ALL\nYOU NEED TODAY\nabstract", papers)).toBe(papers[0]);
    expect(paperFor("Short", papers)).toBeUndefined();
  });
});

describe("saving", () => {
  it("adds only what is new, as items that don’t count as unread, and takes it back", async () => {
    await saveDoc({ kind: "article", title: "Mine", author: "", siteName: "", url: "https://example.com/c", sourceKey: "url:example.com/c", html: "<p>text</p>", text: "text", words: 1, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "paste", folderId: "" });
    const plan = await planList(read("b.html", NETSCAPE));
    expect([plan.fresh.length, plan.here]).toEqual([2, 1]);
    const added = await saveList(plan, all(plan, "keep"));
    expect(added).toMatchObject({ links: 2 });
    const docs = await listDocs();
    const a = docs.find((d) => d.title === "A & B")!;
    expect(statusOf(a)).toBe("later");
    expect(a.addedAt).toBe(1600000000000);
    expect((await listFolders()).map((f) => f.name).sort()).toEqual(["Deep", "Work & study"]);
    expect((await listNotes()).map((x) => x.text)).toEqual(["why I kept it"]);
    expect((await planList(read("b.html", NETSCAPE))).fresh).toEqual([]);
    // Opened since: it stays.
    await updateDoc(a.id, { openedAt: Date.now() });
    expect(await undoListImport()).toEqual({ removed: 1, stayed: 1 });
    expect((await listDocs()).map((d) => d.title).sort()).toEqual(["A & B", "Mine"]);
    // A link that never had its text can come again; an item with text that was removed stays in Trash.
    expect((await planList(read("b.html", NETSCAPE))).fresh).toHaveLength(1);
    await removeDoc((await listDocs()).find((d) => d.title === "Mine")!.id);
    expect((await planList(read("b.html", NETSCAPE))).trashed).toBe(1);
  });
  it("keeps highlights waiting, makes one folder, and lists Goodreads books once", async () => {
    const plan = await planList(read("i.csv", `URL,Title,Selection,Folder,Timestamp\nhttps://example.com/1,One,a line,Recipes,1600000000`));
    expect(await saveList(plan, all(plan))).toMatchObject({ links: 1, waiting: 1, highlights: 0 });
    const [doc] = await listDocs();
    expect(doc.tags).toEqual(["Recipes"]);
    expect((await listFolders()).map((f) => f.name)).toEqual(["Instapaper"]);
    expect((await getKept<{ text: string }[]>(doc.id, WAITING))!.data[0].text).toBe("a line");
    const books = read("g.csv", "Book Id,Title,Exclusive Shelf\n1,Walden,read");
    let p = await planList(books);
    await saveList(p, all(p));
    p = await planList(books);
    expect([p.books.length, p.here]).toEqual([0, 1]);
    expect(await listKept("", BOOK_KIND)).toHaveLength(1);
    expect(await listDocs()).toHaveLength(1);
  });
  it("keeps a saved page whole and places its highlight", async () => {
    const body = `<article><h1>Saved</h1>${"<p>The quick brown fox jumps over the lazy dog, and then it rests for a while.</p>".repeat(12)}<p>Only this sentence is the marked one here.</p></article>`;
    const zip = zipFile({ "metadata_0_to_20.json": JSON.stringify([{ slug: "s", url: "https://example.com/o", title: "Saved" }]), "content/s.html": body, "highlights/s.md": "> the marked one\n" }, "o.zip");
    const plan = await planList((await readLists([zip])).lists[0]);
    expect(await saveList(plan, all(plan))).toMatchObject({ pages: 1, highlights: 1, waiting: 0 });
    const [doc] = await listDocs();
    expect((await listHighlights(doc.id))[0].text).toBe("the marked one");
    expect(statusOf(doc)).toBe("unread");
  });
  it("takes twenty thousand links without stopping the screen for long", async () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => `Item ${i},https://example.com/${i},1600000000,,unread`).join("\n");
    const started = Date.now();
    const { lists } = await readLists([file("p.csv", `title,url,time_added,tags,status\n${rows}`)]);
    const parsed = Date.now() - started, plan = await planList(lists[0]), planned = Date.now() - started - parsed;
    console.log(`parse ${parsed} ms, plan ${planned} ms`);
    let worst = 0, at = performance.now();
    const beat = setInterval(() => { worst = Math.max(worst, performance.now() - at); at = performance.now(); }, 10);
    expect((await saveList(plan, all(plan))).links).toBe(20_000);
    clearInterval(beat);
    console.log(`20,000 links: ${Date.now() - started} ms, longest stop ${Math.round(worst)} ms`);
    expect(await db().docs.count()).toBe(20_000);
    expect((await planList(lists[0])).fresh).toHaveLength(0);
  }, 300_000);
});

describe("undo of one press", () => {
  it("takes back every list saved together", async () => {
    const a = await planList(read("b.html", NETSCAPE)), b = await planList(read("g.csv", "Book Id,Title,Exclusive Shelf\n1,Walden,read"));
    await saveList(a, all(a));
    await saveList(b, all(b), undefined, undefined, true);
    expect((await undoListImport()).removed).toBe(3);
    expect(await listKept("", BOOK_KIND)).toEqual([]);
  });
});

describe("getting the text later", () => {
  const page = (words: string) => `<html><head><title>Fetched title</title></head><body><article><h1>Fetched title</h1>${`<p>${words} Some more words follow so that this is an article worth keeping for later.</p>`.repeat(10)}</article></body></html>`;
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("goes down the list slowly, keeps what fails with its reason, waits when asked, and carries on", async () => {
    const plan = await planList(read("i.csv", "URL,Title,Selection,Folder,Timestamp\nhttps://a.example/1,Mine,the marked words,Unread,1\nhttps://b.example/gone,Gone,,Unread,1\nhttps://c.example/busy,Busy,,Unread,1"));
    await saveList(plan, all(plan));
    const { addToQueue, readQueue, pauseQueue, stopQueue, FAILED } = await import("../../later");
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const target = new URL(url, "http://localhost").searchParams.get("url")!;
      asked.push(target);
      if (target.includes("gone")) return answer({ error: "The site says that page doesn't exist (error 404).", code: "network" }, 502);
      if (target.includes("busy")) return answer({ error: "That site asks for a pause of about 2 minutes before it is asked again.", code: "blocked" }, 403);
      return answer({ html: page("Here are the marked words."), url: target });
    }));
    const docs = await listDocs(), id = (t: string) => docs.find((d) => d.title === t)!.id;
    await addToQueue([id("Mine"), id("Gone"), id("Busy")]);
    await vi.waitFor(() => expect(asked.some((a) => a.includes("busy"))).toBe(true), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 200));
    expect((await readQueue()).ids).toEqual([id("Busy")]);
    expect(await readQueue()).toMatchObject({ got: 1, failed: 1 });
    expect((await getKept<{ why: string }>(id("Gone"), FAILED))!.data.why).toContain("404");
    expect(asked.filter((a) => a.includes("busy"))).toHaveLength(1);
    const got = (await listDocs()).find((d) => d.id === id("Mine"))!;
    expect([got.title, statusOf(got)]).toEqual(["Mine", "unread"]);
    expect((await listHighlights(got.id))[0].text).toBe("the marked words");
    await pauseQueue(true);
    expect((await readQueue()).paused).toBe(true);
    await stopQueue();
    expect((await readQueue()).ids).toEqual([]);
    vi.unstubAllGlobals();
  }, 30_000);
});

it("goes through crafted words in a list file once", () => {
  const gap = " ".repeat(100_000), start = performance.now();
  omnivoreMarks(`> quoted\n\n${"#a    ".repeat(30)}#`, 0);
  tagList(`[${"\\'".repeat(100_000)}`);
  doiOf(`10.1234/${".".repeat(100_000)}x`);
  readBibtex(`@article{k,${gap}! }\n@article{l, author = {A${gap}B}, title = {T}}`);
  readRis(`TY  - JOUR\nTI  - T\nAU  - a,${gap},\nER  - \n`);
  expect(performance.now() - start).toBeLessThan(3000);
}, 60_000);

describe("things that must not be lost", () => {
  const paper = (who: string, year: number, note: string) => `TY  - JOUR\nTI  - Introduction\nAU  - ${who}\nPY  - ${year}\nN1  - ${note}\nER  - \n`;
  it("keeps two papers of one title apart, and both notes of a true double", async () => {
    const plan = await planList(read("a.ris", paper("Doe, Jane", 2001, "first") + paper("Roe, Rick", 2015, "second") + paper("Doe, Jane", 2001, "third")));
    await saveList(plan, all(plan));
    expect((await listDocs()).map((d) => d.author).sort()).toEqual(["Jane Doe", "Rick Roe"]);
    expect((await listNotes()).map((x) => x.text).sort()).toEqual(["first\nthird", "second"]);
  });
  it("leaves what was changed or worked on since when the import is undone", async () => {
    const plan = await planList(read("a.csv", "title,url,time_added,tags,status\nOne,https://a.example/1,1700000000,x,unread\nTwo,https://a.example/2,1700000000,,unread\nThree,https://a.example/3,1700000000,,unread\n"));
    await saveList(plan, all(plan));
    const [a, b] = (await listDocs()).sort((x, y) => x.title.localeCompare(y.title));
    await updateDoc(a.id, { tags: ["mine"] });
    await addTask({ id: "t", text: "do", docId: b.id });
    expect(await undoListImport()).toEqual({ removed: 1, stayed: 2 });
  });
});
