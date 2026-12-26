// @vitest-environment jsdom
// Made-up files in the shape of what each app writes, with words from books long out of copyright.
import { describe, expect, it } from "vitest";
import { fileOf, para, run, zipFile } from "../import/testing";
import { readFiles, readPasted } from "./detect";
import { joinBooks } from "./match";
import { detectAll } from "./testing";

const marks = (name: string, text: string) => detectAll(name, text).books[0]?.marks ?? [];

describe("Google Play Books", () => {
  const cell = (inner: string) => `<w:tc>${inner}</w:tc>`;
  const fill = (hex: string) => `<w:shd w:fill="${hex}" w:val="clear"/>`;
  const entry = (quote: string, note: string, date: string, page: string, hex = "93e3ed") =>
    `<w:tbl><w:tr>${cell(`<w:tbl><w:tr>${cell(para(""))}${cell((quote ? para(run(quote, fill(hex))) : "") + (note ? para(run(note)) : "") + para(run(date)))}${cell(`<w:p><w:hyperlink r:id="rId8">${run(page)}</w:hyperlink></w:p>`)}</w:tr></w:tbl>`)}</w:tr></w:tbl>`;
  const head = `<w:tbl><w:tr>${cell(para(""))}${cell(para(run("Moby Dick"), "Heading1") + para(run("Herman Melville")))}</w:tr></w:tbl>`;
  const list = para(run("Loomings"), "Heading2") + entry("Call me Ishmael.", "The first line", "June 16, 2015", "15") + entry("", "", "June 17, 2015", "20") + entry("Highlighted text cannot be displayed", "Kept anyway", "16 de junio de 2015", "31");
  const body = head + para(run("All your annotations"), "Heading1") + list + para(run("Annotations by colour"), "Heading1") + para(run("Blue"), "Heading2") + entry("Call me Ishmael.", "", "June 16, 2015", "15");
  const rels = `<Relationships><Relationship Id="rId8" Target="http://play.google.com/books/reader?id=LEr4BAAAAEAJ&amp;pg=GBS.PA15"/></Relationships>`;

  it("reads the Word document by its shape and keeps only the fullest list", async () => {
    const file = zipFile({ "word/document.xml": `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}</w:body></w:document>`, "word/_rels/document.xml.rels": rels }, "Notes from _Moby Dick_.docx");
    const { read, bookFiles } = await readFiles([file]);
    expect(bookFiles).toEqual([]);
    expect(read.books[0]).toMatchObject({ title: "Moby Dick", author: "Herman Melville", url: "https://play.google.com/books/reader?id=LEr4BAAAAEAJ" });
    expect(read.books[0].marks).toMatchObject([
      { kind: "highlight", text: "Call me Ishmael.", note: "The first line", color: "blue", chapter: "Loomings", place: "Page 15" },
      { kind: "bookmark" },
      { kind: "highlight", text: "", cut: "limit", note: "Kept anyway", place: "Page 31" },
    ]);
  });

  it("reads the web page download, with colours from its style sheet", () => {
    const html = `<html><head><style>.c3{background-color:#fde096}.c4{color:#000}</style></head><body><table><tr><td></td><td><h1>Emma</h1><p>Jane Austen</p></td></tr></table><h2>Volume I</h2><table><tr><td><table><tr><td></td><td><p><span class="c3">handsome, clever, and rich</span></p><p><span class="c4">May 2, 2020</span></p></td><td><p><a href="http://play.google.com/books/reader?id=abcdef123456">5</a></p></td></tr></table></td></tr></table></body></html>`;
    expect(marks("notes.html", html)).toMatchObject([{ text: "handsome, clever, and rich", color: "yellow", chapter: "Volume I", place: "Page 5" }]);
  });

  it("reads the Markdown download", () => {
    const md = `| ![Cover Image][image1] | *Emma* Jane Austen |\n| :---- | :---- |\n\n# All your annotations\n\n# 2 notes/highlights\n\n## *Volume I*\n\n|  ![][image2] *handsome, clever* My note January 29, 2025 [20](http://play.google.com/books/reader?id=abcdef123456)  |\n| ----- |\n\n|  ![][image3] April 16, 2025 [224](http://play.google.com/books/reader?id=abcdef123456)  |\n| ----- |\n`;
    expect(marks("Notes from _Emma_.md", md)).toMatchObject([{ text: "handsome, clever", note: "My note", chapter: "Volume I", place: "Page 20" }, { kind: "bookmark" }]);
  });

  it("reads Google Takeout, says its words are cut short, and passes books on", async () => {
    const page = `<html><body><div class="header"><h1>The Sea</h1><div class="author">A. Writer</div></div><a class="meta-entry" href="https://play.google.com/store/books/details?id=TNGdipl01">View</a><div class="annotations"><h2>My notes</h2><div class="annotation"><div class="book-text">It was the best of times...</div><div class="annotation-text">Mine</div><div class="last-modified-date">Last modified on<br/>Jan 12, 2024, 9:41:00 AM<br/>Pacific Time</div></div></div><div class="annotations"><h2>My bookmarks</h2><div class="annotation"><div class="book-text">Chapter 7</div><div class="last-modified-date">x</div></div></div></body></html>`;
    const takeout = zipFile({ "Takeout/Play Books/The Sea/The Sea.html": page, "Takeout/Play Books/Own/Own.pdf": "%PDF-1.4" }, "takeout.zip");
    const { read, bookFiles } = await readFiles([takeout]);
    expect(read.books[0].marks).toMatchObject([{ text: "It was the best of times...", note: "Mine", cut: "short" }]);
    expect(read.books[0].url).toBe("https://play.google.com/books/reader?id=TNGdipl01");
    expect(read.notes.join(" ")).toMatch(/cuts highlighted words short/);
    expect(bookFiles.map((f) => f.name)).toEqual(["Own.pdf"]);
  });
});

describe("Kobo’s other files", () => {
  it("reads an .annot file", () => {
    const xml = `\n<annotationSet xmlns="http://ns.adobe.com/digitaleditions/annotations" xmlns:dc="http://purl.org/dc/elements/1.1/"><publication><dc:title>Emma</dc:title><dc:creator>Jane Austen</dc:creator></publication>
<annotation><dc:identifier>urn:uuid:2</dc:identifier><dc:date>2026-06-10T03:15:03Z</dc:date><target><fragment start="a" end="b" progress="0.5" color="1"><text>clever</text></fragment></target><content><dc:date>2025-06-03T07:26:09Z</dc:date><text>Yes</text></content></annotation>
<annotation><target><fragment start="a" end="b" progress="0.1" color="0"><text>handsome</text></fragment></target></annotation></annotationSet>`;
    const out = detectAll("Emma.epub.annot", xml);
    expect(out.books[0]).toMatchObject({ title: "Emma", author: "Jane Austen" });
    expect(out.books[0].marks).toMatchObject([{ text: "clever", note: "Yes", color: "pink", place: "50% through", id: "urn:uuid:2" }, { text: "handsome", color: "yellow" }]);
  });

  it("reads the reader’s own text file, and leaves other text alone", () => {
    const file = "Emma\n\nhandsome, clever,\nand rich\nNote: Lucky her\n\na comfortable home\n";
    expect(marks("Emma.txt", file)).toMatchObject([{ text: "handsome, clever, and rich", note: "Lucky her" }, { text: "a comfortable home" }]);
    expect(detectAll("shopping.txt", "Things\n\nmilk\n").notes[0]).toMatch(/isn’t a highlights file/);
  });
});

describe("Apple Books", () => {
  const html = `<h3>NOTES FROM</h3><h1 class="booktitle">Walden</h1><h2>Henry David Thoreau</h2><div class="annotation"><div class="annotationheader"><div class="annotationdate">April 20, 2025</div><div class="annotationchapter">Economy</div></div><div class="annotationcontent"><div class="annotationselectionMarker green"></div><p class="annotationrepresentativetext">The mass of men lead lives of quiet desperation.</p><p class="annotationnote">Still true</p></div></div>`;
  const plain = "NOTES FROM\n\nZero Hour\n\nA Writer\n\nJanuary 5, 2021\nPreface\nEvery moment happens only once\n\nJanuary 6, 2021\nOne\nThe next will not\n\nAll Excerpts From\nA Writer. “Zero Hour.” Apple Books.";

  it("reads the pasted mail as HTML when the clipboard has it", () => {
    const read = readPasted(html, "NOTES FROM\nWalden");
    expect(typeof read).not.toBe("string");
    if (typeof read === "string") return;
    expect(read.books[0].marks).toMatchObject([{ text: "The mass of men lead lives of quiet desperation.", note: "Still true", color: "mint", chapter: "Economy" }]);
  });

  it("reads the plain text of a mail of notes", () => {
    expect(marks("notes.txt", plain)).toMatchObject([{ text: "Every moment happens only once", chapter: "Preface" }, { text: "The next will not", chapter: "One" }]);
  });

  it("reads one shared passage, in any of its quotation marks", () => {
    const shared = "‘Simplify, simplify.’\n\nExcerpt From\nWalden\nHenry David Thoreau\nhttps://books.apple.com/gb/book/walden/id1\nThis material may be protected by copyright.";
    const out = detectAll("shared.txt", shared);
    expect(out.books[0]).toMatchObject({ title: "Walden", author: "Henry David Thoreau", url: "https://books.apple.com/gb/book/walden/id1" });
    expect(out.books[0].marks[0].text).toBe("Simplify, simplify.");
  });
});

describe("Readwise, Hypothesis and Zotero", () => {
  it("reads Readwise’s table, cleans Markdown and knows Kindle books by their Amazon number", () => {
    const csv = 'Highlight,Book Title,Book Author,Amazon Book ID,Note,Color,Tags,Location Type,Location,Highlighted at,Document tags\n"**Call** me [Ishmael](http://x), _indeed_.",Moby Dick,Herman Melville,B000FC1ABC,First,yellow,,location,62,2024-03-05 14:12:00+00:00,\nplain words,An Article,Someone,,,,,order,0,,\n';
    const out = detectAll("readwise-data.csv", csv);
    expect(out.books.map((b) => [b.source, b.url])).toEqual([["kindle", "https://read.amazon.com/?asin=B000FC1ABC"], ["readwise", ""]]);
    expect(out.books[0].marks[0]).toMatchObject({ text: "Call me Ishmael, indeed.", note: "First", color: "yellow", place: "Location 62", created: Date.UTC(2024, 2, 5, 14, 12) });
    expect(out.books[1].marks[0].place).toBe("");
  });

  it("reads Hypothesis JSON with the words around each quote, and leaves replies out", () => {
    const json = JSON.stringify({ export_date: "x", annotations: [
      { id: "a", uri: "https://example.org/walden.html", text: "**Yes**", created: "2024-01-01T10:00:00+00:00", document: { title: ["Walden"] }, target: [{ selector: [{ type: "TextQuoteSelector", exact: "Simplify", prefix: "detail. ", suffix: ", simplify" }, { type: "TextPositionSelector", start: 90 }] }] },
      { id: "b", uri: "https://example.org/walden.html", references: ["a"], text: "reply", target: [] },
    ] });
    const out = detectAll("walden.json", json);
    expect(out.books[0]).toMatchObject({ title: "Walden", url: "https://example.org/walden.html" });
    expect(out.books[0].marks).toMatchObject([{ text: "Simplify", note: "Yes", prefix: "detail. ", order: 90 }]);
    expect(out.notes).toContain("One reply to someone else was left out.");
  });

  it("reads Hypothesis CSV", () => {
    const csv = 'Created at,Author,Page,URL,Group,Type,Quote/description,Comment,Tags\n2024-01-01 10:00,jane,3,https://example.org/a.pdf,Public,Annotation,"Simplify, simplify",Good,';
    expect(marks("a.csv", csv)).toMatchObject([{ text: "Simplify, simplify", note: "Good", place: "Page 3" }]);
  });

  it("reads a Zotero note, as HTML or Markdown", () => {
    const html = `<div class="zotero-notes"><div class="zotero-note"><h1>Annotations<br>(12/25/2026)</h1><p><span class="highlight">“First passage.”</span> <span class="citation">(<a href="zotero://select/x">Woolf, 1925, p. 14</a>)</span> (<a href="zotero://open-pdf/x">pdf</a>) My comment.</p></div></div>`;
    const out = detectAll("Note.html", html);
    expect(out.books[0]).toMatchObject({ title: "Notes on Woolf, 1925", author: "Woolf" });
    expect(out.books[0].marks).toMatchObject([{ text: "First passage.", note: "My comment.", place: "Page 14" }]);
    const md = "# Annotations  \n(12/25/2026)\n\n“Second passage.” ([Woolf, 1925, p. xii](zotero://select/x)) ([pdf](zotero://open-pdf/x?page=2)) And \\*this\\*.";
    expect(marks("Note.md", md)).toMatchObject([{ text: "Second passage.", note: "And *this*.", place: "Page xii" }]);
  });
});

describe("files that are something else", () => {
  it.each([
    ["bookmarks.html", "<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL></DL>", /list of saved links/],
    ["goodreads.csv", "Book Id,Title,Author,Exclusive Shelf\n1,Emma,Jane Austen,read", /list of saved links/],
    ["notebook.html", '<html><body><div id="kp-notebook-annotations"></div></body></html>', /can’t use this page yet/],
    ["notes.txt", `Emma\nHighlight\nwords\n${"-".repeat(35)}\n`, /Tolino/],
    ["x.json", "{ broken", /damaged/],
  ])("says what %s is", (name, text, said) => {
    expect(detectAll(name, text).notes[0]).toMatch(said);
    expect(detectAll(name, text).books).toEqual([]);
  });

  it("takes several files at once and hands books to the ordinary import", async () => {
    const clippings = fileOf("Emma (Jane Austen)\n- Your Highlight on Location 1-2 | Added on Monday, March 5, 2024\n\nhandsome\n==========\n", "My Clippings.txt");
    const { read, bookFiles } = await readFiles([clippings, fileOf("%PDF-1.4", "own.pdf"), fileOf(new Uint8Array([0, 1, 2, 3]), "photo.bin"), zipFile({ mimetype: "application/epub+zip", "META-INF/container.xml": "<x/>" }, "book.epub")]);
    expect(read.books).toHaveLength(1);
    expect(bookFiles.map((f) => f.name)).toEqual(["own.pdf", "book.epub"]);
    expect(read.notes[0]).toMatch(/photo\.bin/);
  });
});

describe("nothing is left out without a word", () => {
  it("brings the tags over from Readwise and Hypothesis, without Readwise’s own commands", () => {
    const csv = 'Highlight,Book Title,Book Author,Amazon Book ID,Note,Color,Tags,Location Type,Location,Highlighted at,Document tags\nwords,Emma,Jane Austen,,,,"quotes,favourite,.yellow",order,1,,classics\n';
    const out = detectAll("readwise-data.csv", csv);
    expect(out.books[0].marks[0].tags).toEqual(["quotes", "favourite"]);
    expect(out.notes.join(" ")).toMatch(/Tags on whole books/);
    const json = JSON.stringify({ annotations: [{ id: "a", uri: "https://example.org/a", tags: ["law", "to read"], target: [{ selector: [{ type: "TextQuoteSelector", exact: "Words" }] }] }] });
    expect(detectAll("a.json", json).books[0].marks[0].tags).toEqual(["law", "to read"]);
  });

  it("reads Readwise’s table as a spreadsheet saved it again, with its dates", () => {
    const csv = 'Highlight;Book Title;Book Author;Amazon Book ID;Note;Color;Tags;Location Type;Location;Highlighted at\r\n"plain; words";Emma;Jane Austen;;;;;order;1;30/01/2011 04:56\r\n';
    const [mark] = marks("readwise-data.csv", csv);
    expect(mark.text).toBe("plain; words");
    expect(new Date(mark.created).getFullYear()).toBe(2011);
  });

  it("reads every passage of two Apple Books shares pasted together", () => {
    const share = (q: string) => `‘${q}’\n\nExcerpt From\nWalden\nHenry David Thoreau\nhttps://books.apple.com/gb/book/walden/id1\nThis material may be protected by copyright.\n`;
    expect(marks("shared.txt", `${share("Simplify, simplify.")}\n${share("The mass of men.")}`).map((m) => m.text)).toEqual(["Simplify, simplify.", "The mass of men."]);
  });

  it("keeps the person’s own paragraphs in a Zotero note, and each work apart", () => {
    const p = (words: string, cite: string, item: string) => `<p><span class="highlight">“${words}”</span> <span class="citation">(<a href="zotero://select/library/items/${item}">${cite}</a>)</span></p>`;
    const html = `<div class="zotero-notes"><div class="zotero-note"><h1>Annotations<br>(12/25/2026)</h1>${p("A room.", "Woolf, 1925, p. 1", "AAAA")}<p>My own thought.</p></div><div class="zotero-note">${p("Endless forms.", "Darwin, 1859, p. 2", "BBBB")}</div></div>`;
    const { books } = detectAll("Note.html", html);
    expect(books.map((b) => [b.title, b.marks.map((m) => m.text || m.note)])).toEqual([["Notes on Woolf, 1925", ["A room.", "My own thought."]], ["Notes on Darwin, 1859", ["Endless forms."]]]);
    const md = "“A room.” ([Woolf, 1925, p. 1](zotero://select/library/items/AAAA))\n\nMy own thought.\n\n---\n\n“Another.” ([Woolf, 1927, p. 3](zotero://select/library/items/CCCC))";
    expect(detectAll("Note.md", md).books.map((b) => b.title)).toEqual(["Notes on Woolf, 1925", "Notes on Woolf, 1927"]);
  });

  it("reads a pasted Apple Books quote whose title begins with a quotation mark", () => {
    const share = (q: string) => `“${q}”\n\nExcerpt From\n“Surely You’re Joking, Mr. Feynman!”\nRichard P. Feynman\nhttps://books.apple.com/x\nThis material may be protected by copyright.\n`;
    for (const said of [share("I got to be a physicist."), `${share("One.")}\n${share("Two.")}`]) {
      const { books } = detectAll("shared.txt", said);
      expect(books).toHaveLength(1);
      expect(books[0]).toMatchObject({ title: "Surely You’re Joking, Mr. Feynman!", author: "Richard P. Feynman", url: "https://books.apple.com/x" });
    }
  });

  it("keeps a Zotero list item’s own words beside its paragraphs, and those further in", () => {
    const html = `<div class="zotero-note"><ul><li>outer<ul><li><p>inner</p></li><li>more</li></ul></li><li>bare<p>beside it</p></li></ul></div>`;
    expect(detectAll("n.html", html, "zotero").books[0].marks.map((m) => m.note)).toEqual(["outer", "inner", "more", "bare", "beside it"]);
  });

  it("keeps the lists and subheadings of a Zotero note, also past a line across", () => {
    const cite = `<span class="citation">(<a href="zotero://select/library/items/AAAA">Woolf, 1925, p. 1</a>)</span>`;
    const html = `<div class="zotero-note"><p><span class="highlight">“A room.”</span> ${cite}</p><p>Own para</p><h2>My own heading</h2><ul><li>list thought<ul><li>under it</li></ul></li><li><p>in a paragraph</p></li></ul></div>`;
    const said = (name: string, text: string) => detectAll(name, text).books.map((b) => b.marks.map((m) => m.text || m.note));
    expect(said("Note.html", html)).toEqual([["A room.", "Own para", "My own heading", "list thought", "under it", "in a paragraph"]]);
    const md = "# Reading\n\n“A room.” ([Woolf, 1925, p. 1](zotero://select/library/items/AAAA))\n\n## My own heading\n\n- list thought\n\n---\n\nAfter the line.";
    expect(said("n.md", md)).toEqual([["A room.", "My own heading", "list thought", "After the line."]]);
  });

  it("tells two web pages apart by their address, whatever they are called", () => {
    const json = (uri: string) => JSON.stringify({ annotations: [{ uri, document: { title: ["Introduction"] }, target: [{ selector: [{ type: "TextQuoteSelector", exact: uri }] }] }] });
    const one = detectAll("a.json", json("https://one.example/intro")).books[0], two = detectAll("b.json", json("https://two.example/intro")).books[0];
    expect(joinBooks([one, two])).toHaveLength(2);
    expect(joinBooks([one, detectAll("c.json", json("https://one.example/intro#part")).books[0]])).toHaveLength(1);
  });
});
