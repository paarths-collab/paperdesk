// @vitest-environment jsdom
// Every format is made from one small library with awkward words in it, and read back.
import "fake-indexeddb/auto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { calendarOf } from "../calendar";
import { Blob as FileBlob } from "node:buffer";
import { parseCsv as readCsv } from "../bring/csv";
import { db, setCurrentUser } from "../db";
import { openZip } from "../import/zip";
import { DEFAULT_MEANINGS } from "../meanings";
import { putHighlight, removeDoc, saveDoc, saveNote, newNote, type NewDoc } from "../repo";
import { addCard, addTask, putFile } from "../study";
import { ankiTsv } from "./anki";
import { cell, gather, KINDS, safeName, type Bundle, type Link } from "./base";
import { epubOf } from "./epub";
import { everythingSize, everythingZip } from "./everything";
import { logseqPage, notionCsv, obsidianNote, plainPage, readingHtml } from "./markdown";
import { readwiseCsv, tableFiles } from "./tables";
import { filesFor, packed, readingTime, TARGETS } from "./targets";
import { todoistFiles } from "./todoist";
import { crc32 } from "./zip";
import { bibtex, ris } from "./zotero";

let n = 0;
beforeEach(() => setCurrentUser(`take-${Date.now()}-${n++}`));
const link: Link = (d, h) => `https://paper.example/#/read/${d}${h ? `?h=${h}` : ""}`;
const newDoc = (over: Partial<NewDoc> = {}): NewDoc => ({
  kind: "article", title: 'Focus: "deep" work \\ 50% [draft] #1', author: "Jane Doe", siteName: "Example", url: "https://example.com/a?b=1&c=2",
  sourceKey: `k${n++}`, html: "<h1>One</h1><p id=\"p1\">Small <b>sounds</b> matter &amp; <a href=\"#two\">more</a>.</p><h2 id=\"two\">Two</h2><p>हिन्दी और עברית 😀<br>next</p>",
  text: "Small sounds matter.", words: 8, leadImage: "", published: "2026-03-05", summary: "", genre: "", tags: ["machine learning", "2026"], userSet: {}, previewOnly: false, extractor: "test", lang: "en", ...over,
});
const HARD = '=cmd() says "hello", twice\n#hash [[link]] ==x== TODO:: 1 < 2 }} ::';

async function library() {
  const doc = await saveDoc(newDoc());
  const twin = await saveDoc(newDoc());
  for (const [d, id, text, note] of [[doc, "h1", HARD, ".habit हिन्दी 😀"], [doc, "h2", "A second one.", ""], [twin, "h3", "In the twin.", ""]] as const) {
    await putHighlight({ id, docId: d.id, color: id === "h1" ? "blue" : "yellow", note, start: id === "h2" ? 50 : 1, end: 60, text, prefix: "", suffix: "", section: "Two", tags: ["a b"], created: Date.UTC(2026, 0, 2, 3, 4, 5), updatedAt: 1, deleted: false });
  }
  await saveNote({ ...newNote(), title: "Loose note", text: "Loose words", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Loose words" }] }] } });
  await addCard({ id: "c1", front: "#What is {{spaced}} repetition}}?", back: "spaced", kind: "cloze", docId: doc.id });
  await addCard({ id: "c2", front: 'Say "what"\t<now>', back: "line one\nline two", docId: doc.id });
  await addTask({ id: "t1", text: "=walk, then; rest", docId: doc.id, repeat: "weekdays", remind: "08:30" });
  await addTask({ id: "t2", text: "No date" });
  return { doc, twin };
}
const everything = () => gather({}, KINDS, DEFAULT_MEANINGS);

describe("what goes", () => {
  it("leaves out the Trash, and keeps to an item or to some highlights", async () => {
    const { doc, twin } = await library();
    let all: Bundle = await everything();
    expect(all.groups.map((g) => g.source?.id ?? "").sort()).toEqual([doc.id, twin.id, ""].sort());
    await removeDoc(twin.id);
    all = await everything();
    expect(JSON.stringify(all)).not.toContain("In the twin.");
    const one = await gather({ docId: doc.id }, ["highlights"], DEFAULT_MEANINGS);
    expect(one.groups).toHaveLength(1);
    expect(one.groups[0].marks.map((m) => m.id)).toEqual(["h1", "h2"]);
    expect(one.groups[0].cards).toEqual([]);
    const some = await gather({ highlightIds: ["h2"] }, KINDS, DEFAULT_MEANINGS);
    expect(some.groups.flatMap((g) => g.marks.map((m) => m.text))).toEqual(["A second one."]);
  });
});

describe("names and cells", () => {
  it("makes names every system takes, and never the same twice", () => {
    const used = new Set<string>();
    expect(safeName('a/b\\c: "d"? <e> | [f] #g.', used)).toBe("a-b-c d e f g");
    expect([safeName("CON"), safeName("con.txt"), safeName("..."), safeName(".hidden")]).toEqual(["_CON", "_con.txt", "Untitled", "hidden"]);
    expect([safeName("Same", used), safeName("same", used)]).toEqual(["Same", "same 2"]);
    expect(new TextEncoder().encode(safeName("ह".repeat(200))).length).toBeLessThanOrEqual(160);
  });
  it("keeps formulas as words and quotes what a table needs", () => {
    expect(cell("=cmd()")).toBe("'=cmd()");
    expect(cell('a "b", c')).toBe('"a ""b"", c"');
    expect(cell("=1", false)).toBe("=1");
  });
});

describe("Markdown", () => {
  it("writes each app's own kind", async () => {
    const { doc } = await library();
    const g = (await gather({ docId: doc.id }, KINDS, DEFAULT_MEANINGS)).groups[0];
    const o = obsidianNote(g, link);
    expect(o.startsWith('---\ntitle: "Focus: \\"deep\\" work \\\\ 50% [draft] #1"\n')).toBe(true);
    expect(o).toContain('  - "machine-learning"\n  - "y2026"');
    expect(o).toContain("> [!info] New knowledge");
    expect(o).toContain("\\[\\[link\\]\\]");
    expect(o).toContain("\n^h-h1\n");
    const l = logseqPage(g, link);
    expect(l).toContain("source:: https://example.com/a?b=1&c=2");
    expect(l).toContain("[\\[link]]");
    expect(l).toContain("\\#hash");
    expect(l).not.toMatch(/^---/);
    const p = plainPage(g, link);
    expect(p).not.toContain("[!");
    expect(p).toContain("Author: Jane Doe");
    const rows = readCsv(notionCsv(await everything(), link));
    expect(rows[0].slice(0, 4)).toEqual(["Name", "Type", "Author", "URL"]);
    expect(rows.find((r) => r[6].includes("hello"))![6]).toBe(`'${HARD}`);
    expect(readingHtml(await everything())).toContain("1 &lt; 2");
  });
});

describe("Anki", () => {
  it("writes header lines, own ids, gap cards, and quotes what needs it", async () => {
    await library();
    const out = ankiTsv(await everything(), { basic: "Einfach", cloze: "Lückentext", deck: "Read::Me" });
    expect(out.split("\n").slice(0, 7)).toEqual(["#separator:tab", "#html:true", "#if matches:update current", "#guid column:1", "#notetype column:2", "#deck column:3", "#tags column:6"]);
    expect(out).toContain("paperdesk-c1\tLückentext\tRead::Me\t\"#What is {{c1::spaced}} repetition} }?\"");
    expect(out).toContain("paperdesk-c2\tEinfach\tRead::Me\t\"Say &quot;what&quot;\t&lt;now&gt;\"");
    expect(out).toContain("line one<br>line two");
    expect(out).toContain("machine-learning y2026");
  });
});

describe("Todoist, calendar, Readwise, Zotero, tables", () => {
  it("writes Todoist's fourteen columns and splits after 300", async () => {
    await library();
    const all = await everything();
    const rows = readCsv(todoistFiles(all, "Europe/Berlin")[0].data as string);
    expect(rows.every((r) => r.length === 14)).toBe(true);
    const walk = rows.find((r) => r[1] === "=walk, then; rest")!;
    expect([walk[3], walk[7], walk[9]]).toEqual(["4", "every weekday at 08:30", "Europe/Berlin"]);
    all.groups[0].actions = Array.from({ length: 650 }, (_, i) => readingTime("", "", i));
    all.groups.splice(1);
    expect(todoistFiles(all, "UTC").map((f) => readCsv(f.data as string).length - 1)).toEqual([300, 300, 50]);
  });
  it("puts several actions into one calendar with one time zone", async () => {
    const out = calendarOf([{ task: readingTime("20:00", "daily") }, { task: readingTime("07:00", "weekly"), from: "A, B" }], { zone: "Europe/Berlin", now: Date.UTC(2026, 2, 1) });
    expect(out.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(out.match(/BEGIN:VTIMEZONE/g)).toHaveLength(1);
    expect(out).toContain("RRULE:FREQ=DAILY");
    expect(out.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
  it("writes Readwise's columns with UTC dates and a whole number as place", async () => {
    await library();
    const rows = readCsv(readwiseCsv(await everything(), link));
    expect(rows[0]).toEqual(["Highlight", "Title", "Author", "URL", "Note", "Location", "Date"]);
    const first = rows.find((r) => r[0] === HARD)!;
    expect(first[4]).toBe(".a-b  .habit हिन्दी 😀");
    expect([first[5], first[6]]).toEqual(["1", "2026-01-02 03:04:05"]);
  });
  it("writes RIS one line a field and escaped BibTeX", async () => {
    await library();
    const all = await everything();
    const r = ris(all);
    expect(r).toContain("TY  - ELEC\r\n");
    expect(r).toContain("AU  - Doe, Jane\r\n");
    expect(r.split("\r\n").every((l) => !l || /^[A-Z][A-Z0-9] {2}- /.test(l))).toBe(true);
    expect(bibtex(all)).toContain('work \\textbackslash{} 50\\% [draft] \\#1');
  });
  it("makes a table for each kind that has anything, formulas kept as words", async () => {
    await library();
    const files = tableFiles(await everything(), link);
    expect(files.map((f) => f.name)).toEqual(["highlights.csv", "notes.csv", "cards.csv", "actions.csv"]);
    expect(files[3].data as string).toContain("\"'=walk, then; rest\"");
  });
  it("has something for every place, and nothing for an empty library", async () => {
    const o = { format: "", anki: { basic: "Basic", cloze: "Cloze", deck: "P" }, link };
    for (const t of TARGETS) expect(filesFor(t.id, await everything(), o)).toEqual([]);
    await library();
    for (const t of TARGETS.filter((x) => x.id !== "ereader")) expect(filesFor(t.id, await everything(), o).length, t.id).toBeGreaterThan(0);
  });
});

/** The zip as `unzip` and Python's own reader see it. */
async function unzipped(blob: Blob): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "take-")), file = join(dir, "a.zip");
  writeFileSync(file, new Uint8Array(await blob.arrayBuffer()));
  execFileSync("unzip", ["-tqq", file]);
  return execFileSync("python3", ["-I", "-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None\nfor i in z.infolist(): print(i.filename, i.compress_type)", file]).toString();
}

describe("zip, EPUB and everything", () => {
  it("has the right checksum", () => expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926));
  it("puts several files into one folder of a zip", async () => {
    await library();
    const out = await packed(filesFor("obsidian", await everything(), { format: "", anki: { basic: "", cloze: "", deck: "" }, link }), "Paperdesk Obsidian");
    expect(out.name).toMatch(/^Paperdesk Obsidian .*\.zip$/);
    const list = await unzipped(out.blob);
    expect(list.match(/\.md /g)).toHaveLength(3);
    expect(list).toContain("#1 2.md".replace("#", ""));
  });
  it("makes an EPUB with chapters, working links and well-formed pages", async () => {
    const { doc } = await library();
    const epub = await epubOf(doc, (await gather({ docId: doc.id }, ["highlights"], DEFAULT_MEANINGS)).groups[0].marks);
    expect((await unzipped(epub)).split("\n")[0]).toBe("mimetype 0");
    const zip = await openZip(epub);
    const read = async (name: string) => new TextDecoder().decode(await zip.bytes(name));
    for (const name of zip.names.filter((x) => /\.(xhtml|opf|ncx|xml)$/.test(x))) {
      expect(new DOMParser().parseFromString(await read(name), "application/xml").querySelector("parsererror"), name).toBeNull();
    }
    expect(await read("OEBPS/c1.xhtml")).toContain('href="c2.xhtml#two"');
    expect(await read("OEBPS/nav.xhtml")).toContain("Your highlights");
    expect(await read("OEBPS/content.opf")).toContain("<dc:language>en</dc:language>");
  });
  it("keeps what sets out a formula", async () => {
    const doc = await saveDoc(newDoc({ html: '<p><math display="block"><mrow><mfrac linethickness="0"><mi>n</mi><mi>k</mi></mfrac></mrow></math></p>' }));
    const zip = await openZip(await epubOf(doc)), page = new TextDecoder().decode(await zip.bytes("OEBPS/c1.xhtml"));
    expect(page).toContain('linethickness="0"');
    expect(page).toContain('display="block"');
  });
  it("takes pictures that are in the text, and says the words of those that aren't here", async () => {
    const doc = await saveDoc(newDoc({ html: '<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="dot"><img src="https://elsewhere.example/x.png" alt="far away"></p>' }));
    const zip = await openZip(await epubOf(doc));
    expect(zip.names).toContain("OEBPS/pictures/1.png");
    expect(new TextDecoder().decode(await zip.bytes("OEBPS/c1.xhtml"))).toContain("[Picture: far away]");
  });
  it("makes the readable copy of everything, originals included", async () => {
    const { doc, twin } = await library();
    await putFile({ docId: doc.id, name: "book?.pdf", type: "application/pdf", blob: new FileBlob(["%PDF-1.4"]) as unknown as Blob });
    await removeDoc(twin.id);
    expect((await everythingSize()).items).toBe(1);
    const zip = await openZip(await everythingZip(DEFAULT_MEANINGS, link));
    expect(zip.names).toContain("paperdesk/originals/book.pdf");
    expect(zip.names.filter((x) => x.startsWith("paperdesk/items/"))).toHaveLength(1);
    expect(zip.names).toContain("paperdesk/notes/Loose note.md");
    expect(zip.names).toContain("paperdesk/tables/cards.csv");
    const item = new TextDecoder().decode(await zip.bytes(zip.names.find((x) => x.startsWith("paperdesk/items/"))!));
    expect(item).toContain("## Text\n\nSmall sounds matter.");
    expect(item).not.toContain("In the twin");
    expect(await db().docs.count()).toBe(2);
  });
});
