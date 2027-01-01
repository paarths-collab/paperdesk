// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Converted } from "./collect";
import { epubToResult } from "./epub";
import { startWork, type Progress } from "./steps";
import { epubFile, epubFiles, pngOf, prose, zipFile, type EpubOptions } from "./testing";
import { openZip } from "./zip";

const open = async (o: EpubOptions, name?: string, seen?: (p: Progress) => void): Promise<Converted> => { const f = epubFile(o, name); return epubToResult(await openZip(f), f, startWork(seen)); };
const lines = (c: Converted) => c.result.html.split("\n");
/** Only the headings, as "h2 Title". */
const heads = (c: Converted) => [...c.result.html.matchAll(/<h(\d)[^>]*>([\s\S]*?)<\/h\d>/g)].map((m) => `h${m[1]} ${m[2].replace(/<[^>]+>/g, "")}`);
const P = (n: number) => `<p>${prose(60, n)}</p>`;

describe("epubToResult", () => {
  it("says how many chapters are missing, and reads a page whose title is never closed", async () => {
    const contents: [string, string][] = [["One", "1.xhtml"], ["Two", "2.xhtml"], ["Three", "3.xhtml"], ["Four", "4.xhtml"], ["Licence", "5.xhtml"]];
    const open4 = `<html><head><title>Four</head><body><h1>Four</h1>${P(4)}</body></html>`;
    const f = epubFiles({ pages: { "1.xhtml": `<h1>One</h1>${P(1)}`, "2.xhtml": `<h1>Two</h1>${P(2)}`, "3.xhtml": "", "4.xhtml": open4, "5.xhtml": `<div id="pg-footer"><p>The licence.</p></div>` }, contents });
    delete f["OEBPS/2.xhtml"];
    const file = zipFile(f, "gaps.epub"), c = await epubToResult(await openZip(file), file, startWork());
    expect(c.result.notes).toEqual(["2 chapters are missing in this file."]);
    expect(c.result.text).toContain(prose(60, 4));
  });

  it("reads an EPUB 3 with nested contents, in the order of its spine", async () => {
    const seen: Progress[] = [];
    const c = await open({
      title: "Two Rivers", meta: '<dc:creator id="a">Ada Brook</dc:creator><dc:creator id="b">Ben Ill</dc:creator><meta refines="#b" property="role" scheme="marc:relators">ill</meta><dc:language>en-GB</dc:language><dc:date>2019-05-04</dc:date><dc:publisher>Small Press</dc:publisher>',
      pages: { "z.xhtml": `<h1>Part One</h1>${P(1)}`, "a.xhtml": `<section><h1>Chapter 1</h1>${P(2)}<h2>By the water</h2>${P(3)}</section>`, "m.xhtml": `<h1>Chapter 2</h1>${P(4)}`, "b.xhtml": `<h1>Part Two</h1>${P(5)}` },
      contents: [["Part One", "z.xhtml", [["Chapter 1: Upstream", "a.xhtml"], ["Chapter 2", "m.xhtml"]]], ["Part Two", "b.xhtml"]],
    }, "two.epub", (p) => seen.push(p));
    expect(c.result).toMatchObject({ title: "Two Rivers", author: "Ada Brook", siteName: "Small Press", published: "2019-05-04", lang: "en-GB", extractor: "epub", words: 300 + 12, notes: [] });
    expect(heads(c)).toEqual(["h2 Part One", "h3 Chapter 1: Upstream", "h4 By the water", "h3 Chapter 2", "h2 Part Two"]);
    expect(lines(c)).toHaveLength(10);
    expect(c.result.text.startsWith("Part One\n\n")).toBe(true);
    expect(seen[0]).toEqual({ text: "Chapter 1 of 4", done: 1, total: 4 });
  });

  it("reads an EPUB 2: contents from its NCX, several chapters in one file, roles and dates in the old way", async () => {
    const c = await open({
      version: 2, title: "Old Book", meta: '<dc:creator opf:role="aut" opf:file-as="Austen, Jane">Austen, Jane</dc:creator><dc:creator opf:role="trl">Someone Else</dc:creator><dc:date opf:event="modification">2020-01-01</dc:date><dc:date opf:event="publication">1815</dc:date><dc:language>eng</dc:language>',
      pages: { "all.html": `<div><p><a id="one"></a></p><h2>CHAPTER I</h2>${P(1)}<h2><a name="two"></a>CHAPTER II</h2>${P(2)}</div>`, "end.html": `<div id="three"><p class="t">3</p>${P(3)}</div>` },
      contents: [["Chapter I", "all.html#one"], ["Chapter II", "all.html#two"], ["Chapter III", "end.html#three"]],
    });
    expect(c.result).toMatchObject({ author: "Jane Austen", published: "1815", lang: "en" });
    expect(heads(c)).toEqual(["h2 Chapter I", "h2 Chapter II", "h2 Chapter III"]);
    expect(lines(c)).toHaveLength(6);
  });

  it("keeps the only page of a small file, also when it is called what the file is called", async () => {
    const c = await open({ title: "Shopping", pages: { "a.xhtml": "<p>Milk</p>" }, contents: [["Shopping", "a.xhtml"]] });
    expect(c.result).toMatchObject({ title: "Shopping", html: "<h2>Shopping</h2>\n<p>Milk</p>" });
  });

  it("makes notes and links in other files lead to places in the same item, and gives ids no two chapters share", async () => {
    const c = await open({
      pages: {
        "ch 1.xhtml": `<h1>One</h1><p id="p1">Look<a href="notes.xhtml#n1" epub:type="noteref">1</a> or go to <a href="ch2.xhtml">the next</a>. ${prose(40)}</p>`,
        "ch2.xhtml": `<h1>Two</h1><p id="p1">Same id. <a href="ch%201.xhtml#p1">Back</a>, <a href="https://example.com/x">out</a>, <a href="lost.xhtml">nowhere</a>. ${prose(40)}</p><aside epub:type="footnote" id="f"><p>Moved down.</p></aside>${P(3)}<p>See<a href="#f">*</a>.</p>`,
        "notes.xhtml": `<h1>Notes</h1><div id="n1"><p><a href="ch%201.xhtml#p1">1</a> The first note.</p></div>`,
      },
      contents: [["One", "ch%201.xhtml"], ["Two", "ch2.xhtml"], ["Notes", "notes.xhtml"]],
    });
    const h = c.result.html;
    expect(h).toContain('Look<sup><a href="#rd-c3-n1">1</a></sup> or go to <a href="#rd-c2">the next</a>.');
    expect(h).toContain('<h2 id="rd-c2">Two</h2>');
    expect(h).toContain('<p id="rd-c1-p1">Look');
    expect(h).toContain('<p>Same id. <a href="#rd-c1-p1">Back</a>, <a href="https://example.com/x" target="_blank" rel="noopener noreferrer">out</a>, nowhere.');
    expect(h).toContain('<p id="rd-c3-n1"><a href="#rd-c1-p1">1</a> The first note.</p>');
    expect(h.indexOf("Moved down.")).toBeGreaterThan(h.indexOf("See"));
    expect(h).toContain('<p id="rd-c2-f">Moved down.</p>');
    // Every link inside the item leads somewhere.
    for (const [, id] of h.matchAll(/href="#([^"]+)"/g)) expect(h).toContain(`id="${id}"`);
  });

  it("leaves out the cover page, the title page and the contents, but not a map", async () => {
    const c = await open({
      title: "Emma", meta: '<dc:creator>Jane Austen</dc:creator><meta name="cover" content="cov"/>',
      files: { "img/cover.png": { content: pngOf(600, 900), type: "image/png", id: "cov" }, "img/map.png": { content: pngOf(400, 300), type: "image/png" } },
      pages: {
        "cover.xhtml": '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 600 900"><image width="600" height="900" xlink:href="img/cover.png"/></svg>',
        "title.xhtml": "<h1>Emma</h1><p>by <b>Jane Austen</b></p>", "toc.xhtml": '<h1>Contents</h1><p><a href="map.xhtml">Map</a></p><blockquote><p><a href="c1.xhtml#x1">One</a></p></blockquote><p><a href="c2.xhtml">Two</a></p><p><a href="c3.xhtml">Three</a></p>',
        "map.xhtml": '<img src="img/map.png" alt="Highbury"/>', "c1.xhtml": `<h1>One</h1>${P(1)}`, "c2.xhtml": `<h1>Two</h1>${P(2)}`, "c3.xhtml": `<h1>Three</h1>${P(3)}`,
      },
      contents: [["Cover", "cover.xhtml"], ["Title Page", "title.xhtml"], ["Contents", "toc.xhtml"], ["Map", "map.xhtml"], ["One", "c1.xhtml"], ["Two", "c2.xhtml"], ["Three", "c3.xhtml"]],
    });
    expect(heads(c)).toEqual(["h2 Map", "h2 One", "h2 Two", "h2 Three"]);
    expect(c.result.html).toMatch(/<h2>Map<\/h2>\s*<figure><img src="data:image\/png;base64,[^"]+" data-asset="OEBPS\/img\/map.png" alt="Highbury" width="400" height="300"/);
    expect(c.result.leadImage).toMatch(/^data:image\/png;base64,/);
  });

  it("keeps pictures' sizes, puts small ones inside, leaves big ones in the file, and says when one can't be shown", async () => {
    const c = await open({
      files: { "a.png": { content: pngOf(2000, 1000, 9000), type: "image/png" }, "big.png": { content: pngOf(900, 900, 1_600_000), type: "image/png" }, "x.tif": { content: "II*\0", type: "image/tiff" }, "d.svg": { content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><path d="M0 0h9"/></svg>', type: "image/svg+xml" } },
      pages: { "1.xhtml": `<h1>One</h1>${P(1)}<p><img src="a.png" alt="a.png"/></p><div class="illus"><img src="big.png" alt="Wide &amp; &quot;tall&quot;"/><p class="caption">A big one</p></div><img src="x.tif" alt="x"/><p><img src="d.svg" alt="line"/></p><img src="gone.png"/>` },
    });
    const h = c.result.html;
    expect(h).toMatch(/<figure><img src="data:image\/png[^"]+" data-asset="OEBPS\/a.png" alt="" width="1000" height="500"/);
    expect(h).toMatch(/<figure><img data-asset="OEBPS\/big.png" alt="Wide &amp; &quot;tall&quot;" width="900" height="900" [^>]*><figcaption>A big one<\/figcaption><\/figure>/);
    expect(h).toMatch(/<img src="data:image\/svg\+xml;base64,[^"]+" data-asset="OEBPS\/d.svg" alt="line" width="40" height="20"/);
    expect(h.match(/<img/g)).toHaveLength(3);
    expect(c.left).toBe(1);
    expect(c.result.notes).toEqual(["2 pictures couldn’t be shown, so they were left out."]);
    expect(c.result.text).not.toContain("data:");
  });

  it("takes the description, subjects and subtitle", async () => {
    const c = await open({
      title: '</dc:title><dc:title id="t">Rivers</dc:title><dc:title id="s">A Life</dc:title><meta refines="#t" property="title-type">main</meta><meta refines="#s" property="title-type">subtitle</meta><dc:title>', pages: { "1.xhtml": `<h1>One</h1>${P(1)}` },
      meta: `<dc:description>&lt;p&gt;A &lt;b&gt;fine&lt;/b&gt; story. ${"It goes on and on. ".repeat(40)}&lt;/p&gt;</dc:description><dc:subject>FICTION / Classics</dc:subject><dc:subject>England -- Social life and customs -- Fiction</dc:subject><dc:creator>King, Jr.</dc:creator>`,
    });
    expect(c.result.title).toBe("Rivers: A Life");
    expect(c.summary).toMatch(/^A fine story\. It goes on and on\..*on\.$/);
    expect(c.summary.length).toBeLessThanOrEqual(400);
    expect(c.tags).toEqual(["classics", "england", "social life and customs"]);
    expect(c.genre).toBe("Fiction");
  });

  it("sets apart what the style sheet sets apart, leaves out what it hides, and keeps an item's number and a plain date", async () => {
    const c = await open({
      meta: "<dc:date>1887-03-02T00:00:00+00:00</dc:date>",
      css: "br.b{display:block} .line{display:block} .gone { display: none } .at{position:absolute} .dropcap{position:absolute} @media amzn-kf8 { .e { display: none } } .x .y{display:none}",
      pages: { "1.xhtml": `<p><span class="line">the lamp is lit,</span><span class="line">the wall is wet;</span></p><p><span class="at">morning</span><span class="at">tide</span></p><p><span class="dropcap">T</span>he boat.</p><p class="gone">HIDDEN</p><p><span class="gone">HIDDEN</span> <span class="e">Every</span> <span class="y">screen</span>.</p><p>one<br class="b"/>two</p><p><span style="position:absolute">high</span><span style="position:absolute">water</span></p><ol><li value="7">seven</li><li>eight</li></ol>${P(1)}` },
    });
    expect(c.result.html).toContain("<p>the lamp is lit,<br>the wall is wet;</p>\n<p>morning tide</p>\n<p>The boat.</p>\n<p>Every screen.</p>\n<p>one<br>two</p>\n<p>high water</p>\n<ol><li value=\"7\">seven</li><li>eight</li></ol>");
    expect(c.result.published).toBe("1887-03-02");
  });

  it("uses the style sheet for slanted words and headings, and turns scene breaks into lines", async () => {
    const many = Array.from({ length: 12 }, (_, i) => P(i)).join("");
    const c = await open({
      css: "/* x */ .i1, span.i2 { font-style: italic } p.head{font-weight:700;font-size:1.2em} .n { color: red }",
      pages: { "1.xhtml": `<p class="head">The Night Train</p>${P(1)}<p><span class="i1">Ulysses</span> <span class="n">came</span>.</p><p>* * *</p>${P(2)}<p>&#160;</p>${many}<p class="head">Later</p>${P(3)}` },
    });
    expect(heads(c)).toEqual(["h2 The Night Train", "h2 Later"]);
    expect(c.result.html).toContain("<p><em>Ulysses</em> came.</p>\n<hr>\n<p>");
    expect(c.result.html.match(/<hr>/g)).toHaveLength(2);
    expect(c.result.text).not.toContain("*");
  });

  it("finds chapters without any contents, and carries on over files that only split one", async () => {
    const c = await open({ pages: { "0.xhtml": `<h2>First</h2>${P(1)}`, "1.xhtml": P(2), "2.xhtml": `<h3>A part</h3>${P(3)}`, "3.xhtml": `<h2>Second</h2>${P(4)}`, "x.xhtml": `<h2>Aside</h2>${P(5)}` }, order: { "0.xhtml": "", "x.xhtml": 'linear="no"' }, contents: [["Start", "0.xhtml"]] });
    expect(heads(c)).toEqual(["h2 First", "h3 A part", "h2 Second", "h2 Aside"]);
  });

  it("gives a part and its first chapter a heading each when both lead to one place", async () => {
    const c = await open({ pages: { "1.xhtml": `<h1>PART ONE</h1><h2>Chapter 1</h2>${P(1)}`, "2.xhtml": `<h2>Chapter 2</h2>${P(2)}` }, contents: [["Part One", "1.xhtml", [["Chapter 1", "1.xhtml"], ["Chapter 2", "2.xhtml"]]]] });
    expect(heads(c)).toEqual(["h2 Part One", "h3 Chapter 1", "h3 Chapter 2"]);
  });

  it("keeps chapters chapters when long parts of the book, or its title, only hold them", async () => {
    const long = (n: number) => `<p>${prose(5000, n)}</p>`;
    const c = await open({
      title: "Epic", meta: "<dc:creator>Ada Brook</dc:creator>",
      pages: { "t.xhtml": "<h1>Epic</h1><p>Ada Brook</p>", "p1.xhtml": "<h1>Part One</h1><p>A few words.</p>", "1.xhtml": `<h2>1</h2>${long(1)}`, "2.xhtml": `<h2>2</h2>${long(2)}<h3 id="a">Inside</h3>${P(3)}`, "p2.xhtml": "<h1>Part Two</h1>", "3.xhtml": `<h2>3</h2>${P(4)}` },
      contents: [["Epic", "t.xhtml", [["Part One", "p1.xhtml", [["1", "1.xhtml"], ["2", "2.xhtml", [["Inside", "2.xhtml#a"]]]]], ["Part Two", "p2.xhtml", [["3", "3.xhtml"]]]]]],
    });
    expect(heads(c)).toEqual(["h2 Part One", "h2 1", "h2 2", "h3 Inside", "h2 Part Two", "h3 3"]);
  });

  it("opens where the book begins: the legal page goes to the back", async () => {
    const c = await open({ title: "Emma", meta: "<dc:creator>Jane Austen</dc:creator><dc:contributor>Rose Lee</dc:contributor>", pages: { "t.xhtml": "<p>Emma</p><p>Jane Austen, illustrated by Rose Lee</p>", "copyright.xhtml": "<p>All rights reserved. No part may be copied.</p>", "1.xhtml": `<h1>One</h1>${P(1)}`, "2.xhtml": `<h1>Two</h1>${P(2)}` }, contents: [["Title Page", "t.xhtml"], ["Copyright", "copyright.xhtml"], ["One", "1.xhtml"], ["Two", "2.xhtml"]] });
    expect(heads(c)).toEqual(["h2 One", "h2 Two", "h2 Copyright"]);
  });

  it("cuts Project Gutenberg's notices to one line", async () => {
    const c = await open({
      version: 2, meta: "<dc:identifier>http://www.gutenberg.org/158</dc:identifier><dc:date opf:event=\"publication\">1994-08-01</dc:date>",
      pages: { "0.xhtml": `<section class="pg-boilerplate" id="pg-header"><p>Legal words</p></section><p>Old notice</p><p>*** START OF THE PROJECT GUTENBERG EBOOK EMMA ***</p><h2>One</h2>${P(1)}`, "1.xhtml": `<h2>Two</h2>${P(2)}<p>*** END OF THE PROJECT GUTENBERG EBOOK EMMA ***</p><p>Licence</p>`, "2.xhtml": "<p>More licence</p>" },
    });
    expect(c.result.text).not.toMatch(/Legal|notice|START|icence/);
    expect(lines(c).at(-1)).toBe("<p>This text comes from Project Gutenberg (www.gutenberg.org), ebook 158.</p>");
    expect(c.result).toMatchObject({ siteName: "Project Gutenberg", published: "" });
  });

  it("fills in the language when the file is wrong or silent about it, and the title from the file's name", async () => {
    const hindi = "राम ने अपनी किताब खोली और पढ़ना शुरू किया। बाहर बारिश हो रही थी, लेकिन उसे इसकी कोई चिंता नहीं थी। ".repeat(6);
    const c = await open({ title: "", meta: "<dc:language>en</dc:language>", pages: { "1.xhtml": `<h1>अध्याय १</h1><p>${hindi}</p>` } }, "Ek_Kahani.epub");
    expect(c.result).toMatchObject({ lang: "hi", title: "Ek Kahani" });
    expect(heads(c)).toEqual(["h2 अध्याय १"]);
  });

  describe("copy protection", () => {
    const book: EpubOptions = { pages: { "1.xhtml": P(1) } }, enc = (alg: string, uri: string) => `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${alg}"/><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData></encryption>`;
    it("stops kindly, and names the app that opens the book", async () => {
      const cases: [Record<string, string>, string][] = [
        [{ "META-INF/encryption.xml": enc("http://www.w3.org/2001/04/xmlenc#aes128-cbc", "OEBPS/1.xhtml") }, "the shop’s own app"],
        [{ "META-INF/rights.xml": '<adept:rights xmlns:adept="http://ns.adobe.com/adept"/>' }, "Adobe Digital Editions"],
        [{ "META-INF/sinf.xml": "<x/>" }, "Apple Books"], [{ "META-INF/rights.xml": "<kdrm><x/></kdrm>" }, "the Kobo app"], [{ "META-INF/license.lcpl": "{}" }, "your library"],
      ];
      for (const [top, app] of cases) {
        const e = await open({ ...book, top }).then(() => { throw new Error("opened"); }, (x: Error) => x);
        expect(e.message).toMatch(/^This book is copy-protected\..*Highlights and notes you make there can still come to Paperdesk later\.$/);
        expect(e.message).toContain(app);
      }
    });
    it("doesn't mind scrambled fonts", async () => {
      for (const [alg, uri] of [["http://www.idpf.org/2008/embedding", "OEBPS/f.bin"], ["http://ns.adobe.com/pdf/enc#RC", "OEBPS/f.otf"], ["other", "OEBPS/f.woff"]]) expect((await open({ ...book, top: { "META-INF/encryption.xml": enc(alg, uri) } })).result.words).toBe(60);
    });
  });

  it("says so when a book has no words, or its list of files is missing", async () => {
    await expect(open({ files: { "a.png": { content: pngOf(9, 9), type: "image/png" } }, pages: { "1.xhtml": '<img src="a.png"/>' } })).rejects.toThrow("only pictures");
    expect((await open({ pages: { "1.xhtml": "<p>A very short one.</p>" } })).result.words).toBe(4);
    const f = epubFile({ pages: {} });
    await expect(epubToResult({ names: [], find: () => "", bytes: async () => new Uint8Array() }, f, startWork())).rejects.toThrow("damaged");
  });

  it("can be stopped between chapters", async () => {
    const stop = new AbortController(), f = epubFile({ pages: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${i}.xhtml`, P(i)])) });
    const work = startWork((p) => { if (p.done === 3) stop.abort(); }, stop.signal);
    await expect(epubToResult(await openZip(f), f, work)).rejects.toMatchObject({ name: "AbortError" });
  });
});
