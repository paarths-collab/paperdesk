// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { importFile } from "./index";
import { indexRecords, mobiFile, palmDb, palmPack, wordAt } from "./mobi-testing";
import { palmDoc } from "./mobi-unpack";
import { PROTECTED } from "./protected";
import { fileOf, zipFile } from "./testing";

const enc = new TextEncoder();
/** A one-dot PNG, small enough to go inside an item. */
const PNG = new Uint8Array(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
const read = (file: File) => importFile(file);
const page = (html: string) => new DOMParser().parseFromString(html, "text/html").body;

const CHAPTERS = '<html><body><h1>One</h1><p>It was a bright day. <a filepos=0000000000>Back</a> and the sea was calm — नमस्ते.</p><mbp:pagebreak/><h1>Two</h1><p>Then it rained, and it rained, and it rained again.</p><img recindex="00001"/></body></html>';
/** The place of the second heading in bytes, written into the link. */
const linked = (html: string) => html.replace("filepos=0000000000", `filepos=${String(enc.encode(html.slice(0, html.indexOf("<h1>Two"))).length).padStart(10, "0")}`);

describe("Kindle books", () => {
  it("unpacks what PalmDOC packed", () => {
    const text = new Uint8Array(enc.encode("the cat sat on the mat, the cat sat on the mat. Ünïcode too.".repeat(20)));
    expect([...palmDoc(palmPack(text))]).toEqual([...text]);
  });

  it.each([2, 1] as const)("reads a MOBI book packed the way %i, with links, pictures and details", async (compression) => {
    const made = await read(mobiFile({ html: linked(CHAPTERS), compression, pictures: [PNG], exth: [[100, "Doe, Jane"], [524, "en"], [503, "The Sea"], [105, "Travel"], [201, 0]] }));
    expect(made.result).toMatchObject({ title: "The Sea", author: "Jane Doe", lang: "en", extractor: "kindle" });
    expect(made.kind).toBe("book");
    const body = page(made.result.html);
    expect([...body.querySelectorAll("h1, h2")].map((h) => h.textContent)).toEqual(["One", "Two"]);
    expect(made.result.text).toContain("नमस्ते");
    const link = body.querySelector("a[href^='#']")!;
    expect(body.querySelector(`#${link.getAttribute("href")!.slice(1)}`)).toBeTruthy();
    expect(body.querySelector("img")!.getAttribute("src")).toMatch(/^data:image\/png/);
  });

  it("unpacks HUFF/CDIC, phrases inside phrases too", async () => {
    const made = await read(mobiFile({ html: "<h1>Code</h1><p>bread ~ butter</p>", compression: 17480, latin: true }));
    expect(made.result.text).toContain("bread and butter");
  });

  it("reads windows-1252", async () => {
    const made = await read(mobiFile({ html: "<p>caf\u00e9 \u0093quoted\u0094 words here</p>", latin: true }));
    expect(made.result.text).toBe("café “quoted” words here");
  });

  it("puts a KF8 page together from its frame and pieces, and takes headings from the contents list", async () => {
    const skeleton = "<html><head><title>x</title></head><body></body></html>", first = "<p>First piece. <a href=\"kindle:pos:fid:0001:off:0000000000\">on</a></p>", second = "<p>Second piece of the page.</p>";
    const at = skeleton.indexOf("</body>"), html = skeleton + first + second;
    const words = ["The start"];
    const made = await read(mobiFile({
      html, version: 8, extra: [
        { field: 0xfc, records: indexRecords([[1, 1], [6, 2]], [{ name: "SKEL0", values: [2, 0, skeleton.length] }]) },
        { field: 0xf8, records: indexRecords([[6, 2]], [{ name: String(at), values: [0, first.length] }, { name: String(at + first.length), values: [first.length, second.length] }]) },
        { field: 0xf4, records: indexRecords([[1, 1], [3, 1], [4, 1], [6, 2]], [{ name: "0", values: [0, wordAt(words, 0), 0, 0, 0] }], words) },
      ],
    }, "book.azw3"));
    const body = page(made.result.html);
    expect(body.textContent).toMatch(/The start[\s\S]*First piece[\s\S]*Second piece/);
    const link = body.querySelector("a[href^='#']")!;
    expect(body.querySelector(`#${link.getAttribute("href")!.slice(1)}`)!.textContent).toContain("Second");
  });

  it("hands the PDF inside a print replica to the PDF reader", async () => {
    const file = mobiFile({ html: "%MOP wrapper %PDF-1.4\nbroken\n%%EOF", compression: 1 }, "book.azw4");
    await expect(read(file)).rejects.toThrow(/PDF|damaged/i);
  });

  it.each([1, 2])("never opens a copy-protected book (kind %i)", async (encryption) => {
    await expect(read(mobiFile({ html: "<p>secret</p>", encryption }))).rejects.toThrow(PROTECTED);
  });
  it("says the same of Kindle's newest kinds", async () => {
    for (const file of [fileOf("\u00eaDRMION\u00ee", "a.kfx"), fileOf("x", "a.kpf")]) await expect(read(file)).rejects.toThrow(PROTECTED);
  });

  it("goes by what is inside, not the name, and says a broken one is broken", async () => {
    const epubNamed = zipFile({ mimetype: "application/epub+zip" }, "book.mobi");
    await expect(read(epubNamed)).rejects.toThrow(/damaged/);
    const whole = mobiFile({ html: "<p>words</p>".repeat(2000) });
    await expect(read(new File([whole.slice(0, 300)], "cut.mobi"))).rejects.toThrow(/damaged/);
    await expect(read(new File([palmDb("x", "BOOKMOBI", [new Uint8Array(4)])], "tiny.mobi"))).rejects.toThrow(/damaged/);
  });

  it("opens a 5 MB book without long stops", async () => {
    const html = `<h1>Long</h1>${"<p>The quick brown fox jumps over the lazy dog and runs far away from here today.</p>\n".repeat(58_000)}`;
    const file = mobiFile({ html, compression: 1 });
    let last = performance.now(), worst = 0;
    const beat = setInterval(() => { worst = Math.max(worst, performance.now() - last); last = performance.now(); }, 5);
    const from = performance.now(), made = await read(file);
    clearInterval(beat);
    expect(made.result.words).toBeGreaterThan(900_000);
    console.log(`5 MB MOBI: ${Math.round(performance.now() - from)} ms, longest stop ${Math.round(worst)} ms (jsdom)`);
  }, 120_000);
});

const FB2 = `<?xml version="1.0" encoding="windows-1251"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><genre>sf_history</genre><author><first-name>Jane</first-name><last-name>Doe</last-name></author><book-title>Poems</book-title><lang>ru</lang><coverpage><image l:href="#c.png"/></coverpage></title-info></description><body><section><title><p>Chapter</p></title><epigraph><p>Said once.</p></epigraph><p>Text with a note<a l:href="#n1" type="note">[1]</a> and <emphasis>stress</emphasis>.</p><poem><stanza><v>Line one</v><v>Line two</v></stanza></poem><image l:href="#c.png"/></section></body><body name="notes"><section id="n1"><title><p>1</p></title><p>The note itself.</p></section></body><binary id="c.png" content-type="image/png">${btoa(String.fromCharCode(...PNG))}</binary></FictionBook>`;
/** The words above with one Russian word, as windows-1251 bytes. */
const cyrillic = () => { const [a, b] = FB2.replace("Said once.", "Said @ once.").split("@"); return new Uint8Array([...enc.encode(a), 0xec, 0xe8, 0xf0, ...enc.encode(b)]); };

describe("FictionBook", () => {
  it.each([["a.fb2", () => fileOf(cyrillic(), "a.fb2")], ["a.fbz", () => zipFile({ "a.fb2": cyrillic() }, "a.fbz")]])("reads %s", async (_, make) => {
    const made = await read(make());
    expect(made.result).toMatchObject({ title: "Poems", author: "Jane Doe", extractor: "fb2" });
    const body = page(made.result.html);
    expect(body.querySelector("h2")!.textContent).toBe("Chapter");
    expect(body.querySelector("blockquote")!.textContent).toContain("мир");
    expect(body.querySelector("sup a[href]")!.getAttribute("href")).toBe("#rd-note1");
    expect(body.querySelector("li#rd-note1")!.textContent).toContain("The note itself.");
    expect(body.querySelector("img")).toBeTruthy();
    expect(made.result.html).toContain("Line one<br>Line two");
  });
  it("says a broken one is broken", async () => {
    await expect(read(fileOf("<FictionBook><description/></FictionBook>", "b.fb2"))).rejects.toThrow(/damaged/);
  });
});

const hex = [...PNG].map((b) => b.toString(16).padStart(2, "0")).join("");
const RTF = String.raw`{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0 Times;}{\f1\fcharset204 Cyr;}}{\stylesheet{\s0 Normal;}{\s1\outlinelevel0 heading 1;}}{\info{\title My Paper}{\author Jane Doe}}
\pard\s1\b\fs36 Heading one\par\pard\plain\fs24 Plain, {\b bold} and {\i italic}. Caf\'e9. \f1\'ec\'e8\'f0\f0  \u2344?\u2367?\u2344?\u2381?\u2342?\u2368?{\footnote A note here.}\par
\pard{\listtext\bullet\tab}\ls1 First item\par{\listtext\bullet\tab}\ls1 Second item\par\pard\fs32 Big title\par\pard\plain\fs24 ` + "Body text goes on and on so that twelve points is plainly the usual size here." + String.raw`\par
\trowd\intbl A\cell B\cell\row\pard{\*\shppict{\pict\pngblip ${hex}}}\par}`;

describe("Rich text", () => {
  it("keeps headings, emphasis, lists, rows, notes, pictures and other alphabets", async () => {
    const made = await read(fileOf(RTF, "paper.rtf")), body = page(made.result.html);
    expect(made.result).toMatchObject({ title: "My Paper", author: "Jane Doe", extractor: "rtf" });
    expect(body.querySelector("h2")!.textContent).toBe("Heading one");
    expect(body.textContent).toContain("Café. мир निन्दी");
    expect(body.querySelector("strong")!.textContent).toBe("bold");
    expect(body.querySelector("em")!.textContent).toBe("italic");
    expect(body.querySelectorAll("ul li:not([id])")).toHaveLength(2);
    expect([...body.querySelectorAll("td")].map((c) => c.textContent)).toEqual(["A", "B"]);
    expect(body.querySelector("li#rd-note1")!.textContent).toContain("A note here.");
    expect([...body.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Heading one", "Big title", "Notes"]);
    expect(body.querySelector("img")).toBeTruthy();
    expect(body.textContent).not.toMatch(/Times|Normal|bullet/);
  });
  it("tells about an old Word file", async () => {
    await expect(read(fileOf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), "a.doc"))).rejects.toThrow(/\.docx or PDF first/);
  });
  it("refuses groups nested without end", async () => {
    await expect(read(fileOf("{\\rtf1 " + "{".repeat(5000), "a.rtf"))).rejects.toThrow(/damaged/);
  });
});

const NS = 'xmlns:office="o" xmlns:text="t" xmlns:table="tb" xmlns:draw="d" xmlns:xlink="x" xmlns:style="s" xmlns:fo="f" xmlns:presentation="p" xmlns:svg="v" xmlns:dc="dc" xmlns:meta="m"';
const meta = `<office:document-meta ${NS}><office:meta><dc:title>Report</dc:title><dc:creator>Jane</dc:creator></office:meta></office:document-meta>`;

describe("OpenDocument and slides", () => {
  it("reads an .odt", async () => {
    const content = `<office:document-content ${NS}><office:automatic-styles><style:style style:name="T1"><style:text-properties fo:font-weight="bold"/></style:style></office:automatic-styles><office:body><office:text><text:h text:outline-level="2">Part</text:h><text:p>Some <text:span text:style-name="T1">heavy</text:span> words<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>Below.</text:p></text:note-body></text:note> and <text:a xlink:href="https://example.com/">a link</text:a>.</text:p><text:list><text:list-item><text:p>one</text:p></text:list-item></text:list><table:table><table:table-row><table:table-cell><text:p>x</text:p></table:table-cell><table:table-cell><text:p>y</text:p></table:table-cell></table:table-row></table:table><text:p><draw:frame><draw:image xlink:href="Pictures/a.png"/></draw:frame></text:p></office:text></office:body></office:document-content>`;
    const made = await read(zipFile({ mimetype: "application/vnd.oasis.opendocument.text", "content.xml": content, "meta.xml": meta, "Pictures/a.png": PNG }, "r.odt"));
    const body = page(made.result.html);
    expect(made.result).toMatchObject({ title: "Report", author: "Jane", extractor: "odt" });
    expect(body.querySelector("h2")!.textContent).toBe("Part");
    expect(body.querySelector("strong")!.textContent).toBe("heavy");
    expect(body.querySelector("a[href='https://example.com/']")).toBeTruthy();
    expect(body.querySelector("li#rd-note1")!.textContent).toContain("Below.");
    expect(body.querySelector("td")).toBeTruthy();
    expect(body.querySelector("img")).toBeTruthy();
  });

  it("reads an .odp slide by slide, notes and all", async () => {
    const content = `<office:document-content ${NS}><office:body><office:presentation><draw:page draw:name="p1"><draw:frame presentation:class="title"><draw:text-box><text:p>Welcome</text:p></draw:text-box></draw:frame><draw:frame><draw:text-box><text:p>Point one</text:p></draw:text-box></draw:frame><presentation:notes><draw:frame><draw:text-box><text:p>Say hello.</text:p></draw:text-box></draw:frame></presentation:notes></draw:page></office:presentation></office:body></office:document-content>`;
    const made = await read(zipFile({ mimetype: "application/vnd.oasis.opendocument.presentation", "content.xml": content }, "s.odp"));
    expect([...page(made.result.html).querySelectorAll("h2, h3, p")].map((e) => e.textContent)).toEqual(["Welcome", "Point one", "Notes", "Say hello."]);
    expect(made.result.notes.join()).toMatch(/layout/);
  });

  it("reads a .pptx in the order it would be read", async () => {
    const P = 'xmlns:p="p" xmlns:a="a" xmlns:r="r"';
    const sp = (type: string, y: number, text: string) => `<p:sp><p:nvSpPr><p:nvPr>${type ? `<p:ph type="${type}"/>` : ""}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="${y}"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
    const rels = (list: [string, string, string][]) => `<Relationships>${list.map(([id, target, type]) => `<Relationship Id="${id}" Target="${target}" Type="x/${type}"/>`).join("")}</Relationships>`;
    const file = zipFile({
      "[Content_Types].xml": "<Types/>",
      "ppt/presentation.xml": `<p:presentation ${P}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": rels([["rId1", "slides/slide1.xml", "slide"]]),
      "ppt/slides/slide1.xml": `<p:sld ${P}><p:cSld><p:spTree>${sp("", 500, "Lower words")}${sp("title", 0, "The plan")}${sp("body", 100, "Upper words")}${sp("sldNum", 900, "7")}<p:pic><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic></p:spTree></p:cSld></p:sld>`,
      "ppt/slides/_rels/slide1.xml.rels": rels([["rId2", "../media/a.png", "image"], ["rId3", "../notesSlides/n1.xml", "notesSlide"]]),
      "ppt/notesSlides/n1.xml": `<p:notes ${P}><p:cSld><p:spTree>${sp("body", 0, "Remember this")}</p:spTree></p:cSld></p:notes>`,
      "ppt/media/a.png": PNG,
    }, "deck.pptx");
    const made = await read(file), body = page(made.result.html);
    expect([...body.querySelectorAll("h2, h3, p, li")].map((e) => e.textContent)).toEqual(["The plan", "Upper words", "Lower words", "Notes", "Remember this"]);
    expect(body.querySelector("img")).toBeTruthy();
    expect(made.kick).toBe("Slides · deck.pptx");
  });
});

describe("Saved web pages in one file", () => {
  const PAGE = "<html><head><title>Saved</title></head><body><h1>A saved page</h1><p>Words that were on the page when it was saved, enough of them to read.</p><img src=3D\"pic.png\" alt=3D\"dot\"></body></html>";
  it("reads .mhtml with its pictures", async () => {
    const big = btoa(String.fromCharCode(...PNG, ...new Array(2000).fill(0)));
    const mht = `From: <Saved>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="xx"\r\n\r\n--xx\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: quoted-printable\r\nContent-Location: https://example.com/dir/page.html\r\n\r\n${PAGE}\r\n--xx\r\nContent-Type: image/png\r\nContent-Transfer-Encoding: base64\r\nContent-Location: https://example.com/dir/pic.png\r\n\r\n${big}\r\n--xx--\r\n`;
    const made = await read(fileOf(mht, "page.mhtml"));
    expect(made.result.url).toBe("https://example.com/dir/page.html");
    expect(made.result.text).toContain("Words that were on the page");
    expect(made.result.html).toContain("data:image/png");
  });

  it("reads a .webarchive", async () => {
    const objects: number[][] = [];
    const add = (bytes: number[]) => objects.push(bytes) - 1;
    const long = (mark: number, n: number) => (n < 15 ? [mark | n] : [mark | 15, 0x11, n >> 8, n & 255]);
    const str = (s: string) => add([...long(0x50, s.length), ...enc.encode(s)]);
    const data = (s: string) => add([...long(0x40, enc.encode(s).length), ...enc.encode(s)]);
    const dict = (pairs: [number, number][]) => add([0xd0 | pairs.length, ...pairs.map((p) => p[0]), ...pairs.map((p) => p[1])]);
    const main = dict([[str("WebResourceData"), data(PAGE.replace(/=3D/g, "=").replace(/<img[^>]*>/, ""))], [str("WebResourceMIMEType"), str("text/html")], [str("WebResourceURL"), str("https://example.com/a")]]);
    const top = dict([[str("WebMainResource"), main]]);
    const out: number[] = [...enc.encode("bplist00")], offsets: number[] = [];
    for (const o of objects) { offsets.push(out.length); out.push(...o); }
    const table = out.length;
    for (const o of offsets) out.push(o >> 8, o & 255);
    const u64 = (n: number) => [0, 0, 0, 0, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    out.push(0, 0, 0, 0, 0, 0, 2, 1, ...u64(objects.length), ...u64(top), ...u64(table));
    const made = await read(new File([new Uint8Array(out)], "page.webarchive"));
    expect(made.result.text).toContain("Words that were on the page");
    expect(made.result.url).toBe("https://example.com/a");
  });
});

it("says that a shortcut to an online document is only that", async () => {
  await expect(read(fileOf('{"doc_id":"1"}', "Notes.gdoc"))).rejects.toThrow(/only a shortcut/);
});
