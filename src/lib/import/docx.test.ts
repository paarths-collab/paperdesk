// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { docxToResult } from "./docx";
import { startWork } from "./steps";
import { para, pngOf, prose, run, table, wordFile, wordPicture, type WordOptions } from "./testing";
import { openZip } from "./zip";

const read = async (file: File) => docxToResult(await openZip(file), file, startWork());
const open = async (body: string, o?: WordOptions, name?: string) => read(wordFile(body, o, name));
const html = async (body: string, o?: WordOptions) => (await open(body, { title: "Notes", ...o })).result.html;
const P = para(prose(40));

describe("docxToResult", () => {
  it("takes headings, emphasis and paragraphs, and joins words that Word split up", async () => {
    const c = await open(para("Spring Report", "Title") + para("Findings", "Heading1") + para(run("It was ") + run("ve", "<w:b/>") + run("ry", "<w:b/><w:sz w:val=\"24\"/>") + run(" warm", "<w:b w:val=\"0\"/><w:i/>") + run(".")) + para("Details", "Mine") + P);
    expect(c.result).toMatchObject({ title: "Spring Report", siteName: "notes.docx", extractor: "docx", lang: "en", url: "", previewOnly: false });
    expect(c.result.html.split("\n").slice(0, 3)).toEqual(["<h2>Findings</h2>", "<p>It was <strong>very</strong> <em>warm</em>.</p>", "<h3>Details</h3>"]);
    expect(c.result.words).toBe(46);
  });

  it("finds the title: in its properties, else the first heading, else the file's name", async () => {
    expect((await open(para("Chapter", "Heading1") + P, { title: "The Tides", author: "Ada Brook" })).result).toMatchObject({ title: "The Tides", author: "Ada Brook", html: expect.stringContaining("<h2>Chapter</h2>") });
    expect((await open(para("The Tides", "Heading1") + para("Ada Brook") + P, { title: "Microsoft Word - tides.doc", author: "Ada Brook" })).result.html).toMatch(/^<p>(?!Ada)/);
    expect((await open(para("The Tides", "Heading1") + P, { title: "Document1", author: "Admin" })).result).toMatchObject({ title: "The Tides", author: "" });
    expect((await open(P, {}, "my_holiday-notes.docx")).result.title).toBe("my holiday-notes");
  });

  it("nests lists, keeps their numbers going after a paragraph, and starts again where a list does", async () => {
    const list = para("One", "", [1, 0]) + para("Two", "", [1, 0]) + para("a", "", [1, 1]) + para("b", "", [1, 1]) + para("Three", "", [1, 0]) + P + para("Four", "", [1, 0]) + P + para("New one", "", [4, 0]) + para("Tea", "", [2, 0]) + para("green", "", [2, 1]);
    expect((await html(list)).replace(/<p>[A-Z][^<]{40,}<\/p>/g, "…").replace(/\n/g, "")).toBe("<ol><li>One</li><li><p>Two</p><ol type=\"a\"><li>a</li><li>b</li></ol></li><li>Three</li></ol>…<ol start=\"4\"><li>Four</li></ol>…<ol><li>New one</li></ol><ul><li><p>Tea</p><ul><li>green</li></ul></li></ul>");
  });

  it("writes out the numbers of headings", async () => {
    expect(await html(para("Aims", "Numbered") + P + para("Means", "Numbered") + para("Money", "Heading2", [3, 1]) + P)).toMatch(/<h2>1 Aims<\/h2>[\s\S]*<h2>2 Means<\/h2>\n<h3>2\.1 Money<\/h3>/);
  });

  it("keeps links to the web and to other places in the document", async () => {
    const field = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://example.com/a" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run("field")}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const out = await html(para(`<w:bookmarkStart w:id="0" w:name="Start"/>${run("Here")}`, "Heading1") + para(`<w:hyperlink r:id="r7">${run("web", "<w:u w:val=\"single\"/>")}</w:hyperlink>${run(", ")}<w:hyperlink w:anchor="Start">${run("start")}</w:hyperlink>${run(", ")}<w:hyperlink w:anchor="Gone">${run("gone")}</w:hyperlink>${run(", ")}<w:hyperlink r:id="r8">${run("no")}</w:hyperlink>${run(", ")}${field}`) + P, { links: { r7: "https://example.com/w", r8: "javascript:alert(1)" } });
    expect(out).toContain('<h2 id="rd-b-Start">Here</h2>');
    expect(out).toContain('<a href="https://example.com/w" target="_blank" rel="noopener noreferrer">web</a>, <a href="#rd-b-Start">start</a>, gone, no, <a href="https://example.com/a" target="_blank" rel="noopener noreferrer">field</a>');
  });

  it("puts footnotes at the end, with a way there and back", async () => {
    const note = (id: number) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`;
    const out = await html(para(run("One") + note(2) + run(" and two") + note(1)) + P, { footnotes: { "-1": "separator", 1: para("Second.") + para("With more."), 2: "First." } });
    expect(out).toContain('One<sup><a id="rd-ref1" href="#rd-note1">1</a></sup> and two<sup><a id="rd-ref2" href="#rd-note2">2</a></sup>');
    expect(out).toContain('<h2>Notes</h2>\n<ol><li id="rd-note1">First. <a href="#rd-ref1">↩</a></li><li id="rd-note2"><p>Second.</p><p>With more. <a href="#rd-ref2">↩</a></p></li></ol>');
    expect(out).not.toContain("separator");
  });

  it("makes tables, with joined cells and a head", async () => {
    const cell = (t: string, props: string) => `<w:tc><w:tcPr>${props}</w:tcPr>${para(t)}</w:tc>`;
    expect(await html(table([["<w:tc>" + para(run("River", "<w:b/>")) + "</w:tc>", "<w:tc>" + para(run("Level", "<w:b/>")) + "</w:tc>"], ["Severn", "4.1"]]) + P)).toContain("<table><thead><tr><th>River</th><th>Level</th></tr></thead><tbody><tr><td>Severn</td><td>4.1</td></tr></tbody></table>");
    const joined = table([[cell("a", '<w:vMerge w:val="restart"/>'), cell("b", '<w:gridSpan w:val="2"/>')], [cell("", "<w:vMerge/>"), "c", "d"]]);
    expect(await html(joined + P)).toContain('<table><tbody><tr><td rowspan="2">a</td><td colspan="2">b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table>');
    // One cell is only a box around some text.
    expect(await html(table([["Boxed."]]) + P)).toContain("<p>Boxed.</p>");
  });

  it("shows pictures with their captions, at the size they have in the document", async () => {
    const c = await open(para(wordPicture("r1", "A heron", 200)) + para("Figure 1. A heron", "Caption") + P + para(run("Look ") + wordPicture("r1", "", 20) + run(" here")) + para(wordPicture("r9")), { title: "Birds", links: { r1: "media/image1.png", r9: "media/gone.emf" }, files: { "word/media/image1.png": pngOf(400, 400) } });
    expect(c.result.html).toMatch(/<figure><img src="data:image\/png;base64,[^"]+" data-asset="word\/media\/image1.png" alt="A heron" width="200" height="200"[^>]*><figcaption>Figure 1. A heron<\/figcaption><\/figure>/);
    expect(c.result.html).toMatch(/<p>Look <img [^>]*width="20" height="20"[^>]*> here<\/p>/);
    expect(c.result.notes).toEqual(["One picture or chart couldn’t be shown, so it was left out."]);
    expect(c.left).toBe(0);
  });

  it("leaves out what was deleted or hidden, and the document's own contents", async () => {
    const contents = `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>${para("Aims 3", "TOC1")}</w:sdtContent></w:sdt>`;
    const out = await html(contents + para("Aims 3", "TOC1") + para(`${run("Kept")}<w:del>${run("deleted")}</w:del><w:ins>${run(" added")}</w:ins>${run("hidden", "<w:vanish/>")}`) + `<w:sdt><w:sdtContent>${para("In a control")}</w:sdtContent></w:sdt>` + P);
    expect(out.split("\n").slice(0, 2)).toEqual(["<p>Kept added</p>", "<p>In a control</p>"]);
    expect(out).not.toContain("Aims");
  });

  it("reads quotes, code, formulas and boxes of text once", async () => {
    const box = `<w:r><mc:AlternateContent><mc:Choice><w:drawing><wp:txbx><w:txbxContent>${para("In a box")}</w:txbxContent></wp:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>${para("In a box")}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
    const power = "<m:oMath><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>";
    const out = await html(para("Be kind.", "Quote") + para("Always.", "Quote") + para("if x:", "Code") + para("  go()", "Code") + para(run("So ") + power + run(".")) + para(run("Beside.") + box) + P);
    expect(out).toContain("<blockquote><p>Be kind.</p><p>Always.</p></blockquote>\n<pre>if x:\n  go()</pre>\n<p>So <code>x²</code>.</p>\n<p>Beside.</p>\n<p>In a box</p>");
    expect(out.match(/In a box/g)).toHaveLength(1);
  });

  it("keeps brackets, sums and roots of a Word formula", async () => {
    const r = (t: string) => `<m:r><m:t>${t}</m:t></m:r>`, box = (name: string, inside: string) => `<m:${name}>${inside}</m:${name}>`;
    const math = r("2") + box("d", box("e", r("a+b"))) + r("=") + box("nary", '<m:naryPr><m:chr m:val="∑"/></m:naryPr>' + box("sub", r("i=1")) + box("sup", r("n")) + box("e", r("i"))) + r("+") + box("rad", box("deg", r("3")) + box("e", r("8")));
    expect(await html(para(`<m:oMath>${math}</m:oMath>`))).toBe("<p><code>2(a+b)=∑(i=1…n) i+∛8</code></p>");
  });

  it("reads every box of a group, the rows of a repeating section, and leaves a note's number out of the title", async () => {
    const box = (t: string) => `<wp:wsp><wp:txbx><w:txbxContent>${para(run(t))}</w:txbxContent></wp:txbx></wp:wsp>`;
    const group = `<w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing>${box("First box")}${box("Second box")}</w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>${para(run("First box"))}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
    const row = (a: string) => `<w:tr><w:tc>${para(run(a))}</w:tc><w:tc>${para(run("9:00"))}</w:tc></w:tr>`;
    const boats = `<w:tbl>${row("Boat")}<w:sdt><w:sdtContent><w:sdt><w:sdtContent>${row("Ada")}</w:sdtContent></w:sdt>${row("Ben")}</w:sdtContent></w:sdt></w:tbl>`;
    const c = await open(para(run("With Notes") + '<w:r><w:footnoteReference w:id="1"/></w:r>', "Title") + para(group) + boats, { footnotes: { "1": "A note." } });
    expect(c.result.title).toBe("With Notes");
    expect(c.result.text).toContain("First box\n\nSecond box");
    expect(c.result.text.match(/First box/g)).toHaveLength(1);
    expect(c.result.text).toContain("Ada 9:00");
    expect(c.result.text).toContain("Ben 9:00");
  });

  it("keeps the signs of Insert, Symbol, and says how many it couldn't read", async () => {
    const sym = (font: string, code: string) => `<w:r><w:sym w:font="${font}" w:char="${code}"/></w:r>`, symbol = '<w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/>';
    const c = await open(para(run("Take 250 ") + sym("Symbol", "F06D") + run("g at 37") + sym("Symbol", "f0b0") + run("C, never ") + sym("Symbol", "00A3") + run("200")) + para(sym("Wingdings", "F0FC") + run(" done ") + sym("Wingdings", "F0E0") + run(" next ") + sym("Wingdings", "F06F") + run(" open ") + sym("Wingdings 2", "F052") + run(" ticked ") + sym("Cambria Math", "2264") + run(" less"))
      + para(run("b", symbol) + run(" and b, ") + run("\uf062 \uf0ae", symbol) + run(", ") + run("→", symbol)) + para(run("\uf041", '<w:rFonts w:ascii="Calibri"/>') + sym("Wingdings", "F0CC") + sym("Marlett", "F061")) + P);
    expect(c.result.text).toMatch(/^Take 250 μg at 37°C, never ≤200\n\n✓ done → next ☐ open ☑ ticked ≤ less\n\nβ and b, β →, →\n\n□□□\n/);
    expect(c.result.notes).toEqual(["3 signs couldn’t be read. They are shown as □."]);
  });

  it("takes short bold lines for headings in a document that has none", async () => {
    const b = (t: string) => para(run(t, "<w:b/>"));
    expect(await html(b("Morning") + P + P + b("Evening") + P + P)).toMatch(/^<h2>Morning<\/h2>[\s\S]*<h2>Evening<\/h2>/);
  });

  it("says so when the file is damaged", async () => {
    const zip = await openZip(wordFile(P)), none = { ...zip, find: (n: string) => (n.includes("document.xml") ? "" : zip.find(n)) };
    await expect(docxToResult(none, wordFile(P), startWork())).rejects.toThrow("damaged");
  });
});
