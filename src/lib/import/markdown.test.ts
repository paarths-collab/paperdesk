// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { frontMatter, markdownToResult } from "./markdown";
import { startWork } from "./steps";
import { fileOf } from "./testing";

const open = (text: string, name = "my-notes.md") => markdownToResult(text, fileOf(text, name), startWork());
const html = async (text: string) => (await open(text)).result.html;
const out = 'target="_blank" rel="noopener noreferrer"';

describe("markdownToResult", () => {
  it("takes the title, the author and more from the facts at the top", async () => {
    const c = await open('---\ntitle: "Tides: a guide"\nauthor:\n  - Ada Brook\n  - Sam Lee\ndate: 2024-03-05\ntags: [Sea, "field notes", \'#moon\']\nlang: en-GB\ndescription: >\n  How the sea\n  moves.\n---\n\n# Tides: a guide\n\nThe sea moves.\n');
    expect(c.result).toMatchObject({ title: "Tides: a guide", author: "Ada Brook, Sam Lee", published: "2024-03-05", lang: "en-GB", siteName: "my-notes.md", extractor: "markdown", html: "<p>The sea moves.</p>", text: "The sea moves.", words: 3 });
    expect(c).toMatchObject({ tags: ["sea", "field notes", "moon"], summary: "How the sea moves." });
    expect(frontMatter("---\nJust a line\n---\ntext").rest).toBe("---\nJust a line\n---\ntext");
  });

  it("uses a single first heading as the title, else the file's name", async () => {
    expect((await open("# Tides\n\nText.\n\n## High\n\nText.")).result).toMatchObject({ title: "Tides", html: "<p>Text.</p>\n<h2>High</h2>\n<p>Text.</p>" });
    expect((await open("# High\n\nText.\n\n# Low\n\nText.\n\n### Deep\n\nText.")).result).toMatchObject({ title: "my-notes", html: "<h2>High</h2>\n<p>Text.</p>\n<h2>Low</h2>\n<p>Text.</p>\n<h3>Deep</h3>\n<p>Text.</p>" });
    expect((await open("Tides\n=====\n\nText\nover lines.\n\nLow\n---\n\nEnd.")).result).toMatchObject({ title: "Tides", html: "<p>Text over lines.</p>\n<h2>Low</h2>\n<p>End.</p>" });
  });

  it("takes who wrote it from the line under the title, and keeps sentences that only begin like one", async () => {
    expect((await open("# Tides\n\n*By Ada Brook and Sam Lee*\n\nThe sea moves.")).result).toMatchObject({ title: "Tides", author: "Ada Brook and Sam Lee", html: "<p>The sea moves.</p>" });
    expect((await open("---\nauthor: Ada Brook\n---\n# Tides\n\nBy Ada Brook\n\nBy now it was dark.")).result).toMatchObject({ author: "Ada Brook", html: "<p>By now it was dark.</p>" });
    expect((await open("# Tides\n\nBy the sea it was quiet.\n\nText.")).result).toMatchObject({ author: "", html: "<p>By the sea it was quiet.</p>\n<p>Text.</p>" });
  });

  it("leaves formulas in TeX as they were typed, those on lines of their own line by line", async () => {
    expect(await html("So $\\{a_1\\, *b*\\} \\\\ c$ and \\(a_b\\) hold.")).toBe("<p>So $\\{a_1\\, *b*\\} \\\\ c$ and \\(a_b\\) hold.</p>");
    expect(await html("Then:\n$$\ny\n= x_1 \\\\\n- 2\n$$\nDone.")).toBe("<p>Then:</p>\n<p>$$<br>y<br>= x_1 \\\\<br>- 2<br>$$</p>\n<p>Done.</p>");
    expect(await html("\\[\nx^2 < 4\n\\]")).toBe("<p>\\[<br>x^2 &lt; 4<br>\\]</p>");
  });

  it("keeps italics, notes and code in brackets that have a backslash, and still sees TeX there", async () => {
    expect(await html("I seen it \\[_sic_\\] and \\[_emphasis added_\\] \\(see __this__\\).")).toBe("<p>I seen it [<em>sic</em>] and [<em>emphasis added</em>] (see <strong>this</strong>).</p>");
    expect(await html("A claim.\\[[^1]\\] Then \\[`a_b`\\].\n\n[^1]: The note.")).toMatch(/^<p>A claim\.\[<sup.*<\/sup>\] Then \[<code>a_b<\/code>\]\.<\/p>/);
    const tex = "\\(x_1\\), \\(x^2\\), \\[\\sum_{i} a\\], \\(R^*\\) and \\(|x|_2\\)";
    expect(await html(tex)).toBe(`<p>${tex}</p>`);
  });

  it("keeps the marks of words that begin with a dollar sign", async () => {
    expect(await html("Shares of **$AAPL** and **$TSLA** rose.")).toBe("<p>Shares of <strong>$AAPL</strong> and <strong>$TSLA</strong> rose.</p>");
    expect(await html("*$NVDA* and *$AMD*, **$HOME** or **$PATH**")).toBe("<p><em>$NVDA</em> and <em>$AMD</em>, <strong>$HOME</strong> or <strong>$PATH</strong></p>");
    expect(await html("Costs $5 a **month**, or 10$ a year.")).toBe("<p>Costs $5 a <strong>month</strong>, or 10$ a year.</p>");
    expect(await html("$5 at [the shop](https://a.com), or 10$")).toContain(">the shop</a>");
  });

  it("leaves formulas as they are where words are written without spaces", async () => {
    const zh = "集合$\\{x\\}$是集合$\\{y\\}$的子集。设$a*b$和$c*d$为要。";
    expect(await html(zh)).toBe(`<p>${zh}</p>`);
    expect(await html("행렬 $\\|x\\|$는 크다.")).toBe("<p>행렬 $\\|x\\|$는 크다.</p>");
  });

  it("takes pictures at http addresses by https, and leaves out those that only watch", async () => {
    const c = await open('A ![sea](http://a.example/sea.jpg) <img src="http://a.example/p.gif" width="1" height="1"> ![t](https://b.doubleclick.net/x.gif) view.');
    expect(c.result.html).toContain('src="https://a.example/sea.jpg"');
    expect(c.result.html).not.toMatch(/p\.gif|doubleclick/);
    expect(c.result.notes).toEqual([]);
  });

  it("reads money and brackets with a backslash as words", async () => {
    expect(await html("It costs $5 and *not* $10, see \\[1\\] \\(below\\).")).toBe("<p>It costs $5 and <em>not</em> $10, see [1] (below).</p>");
  });

  it("keeps links and marks in brackets that have a backslash, as programs that copy web pages write them", async () => {
    const a = (to: string, t: string) => `<a href="${to}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    expect(await html("# Snow\n\n## History \\[[edit](https://w.org/i?title=Snow&action=edit)\\]\n\nSnow falls.")).toBe(`<h2>History [${a("https://w.org/i?title=Snow&amp;action=edit", "edit")}]</h2>\n<p>Snow falls.</p>`);
    expect(await html("It fell early.\\[[1](https://w.org/wiki/Snow#cite_note-1)\\]")).toBe(`<p>It fell early.[${a("https://w.org/wiki/Snow#cite_note-1", "1")}]</p>`);
    expect(await html("\\[[2](#cite_note-2)\\] then")).not.toContain("\\");
    expect(await html("A \\[link\\_name\\] and \\(see *also* a=b\\).")).toBe("<p>A [link_name] and (see <em>also</em> a=b).</p>");
    expect(await html("from US$7 to **nine** and then CA$, she said")).toBe("<p>from US$7 to <strong>nine</strong> and then CA$, she said</p>");
    expect(await html("\\[[3](#three)\\] then\n- one \\[b\\]")).toContain("<li>one [b]</li>");
    // Real TeX is still left as typed.
    expect(await html("\\(a = b\\), \\[\\frac{1}{2}\\] and \\[E[X](t) = 0^2\\]")).toBe("<p>\\(a = b\\), \\[\\frac{1}{2}\\] and \\[E[X](t) = 0^2\\]</p>");
  });

  it.each([
    ["emphasis", "*a* _b_ **c** __d__ ***e*** ~~f~~ **bold *and* slanted**", "<em>a</em> <em>b</em> <strong>c</strong> <strong>d</strong> <em><strong>e</strong></em> <s>f</s> <strong>bold <em>and</em> slanted</strong>"],
    ["signs that are only signs", "2 * 3 * 4, snake_case_name, 5*4, a_ b, ~x~, a == b", "2 * 3 * 4, snake_case_name, 5*4, a_ b, ~x~, a == b"],
    ["signs with a backslash", "\\*not\\* \\[a\\](b) \\# C:\\Users", "*not* [a](b) # C:\\Users"],
    ["code", "Run `a *b* <c>` and ``x ` y``", "Run <code>a *b* &lt;c&gt;</code> and <code>x ` y</code>"],
    ["line breaks", "one  \ntwo\\\nthree\nfour", "one<br>two<br>three four"],
    ["odd tags and signs", "Use <title> & Map<String> with &copy; 5 < 6", "Use &lt;title&gt; &amp; Map&lt;String&gt; with © 5 &lt; 6"],
    ["emphasis beside other scripts", "यह **बहुत** ज़रूरी है", "यह <strong>बहुत</strong> ज़रूरी है"],
  ])("reads %s", async (_, md, want) => { expect(await html(md)).toBe(`<p>${want}</p>`); });

  it("reads links of every shape, and keeps only the words of those that lead nowhere", async () => {
    const a = (to: string, t: string) => `<a href="${to}" ${out}>${t}</a>`;
    expect(await html("[one](https://a.com/x_(y)) [two][Ref] [ref] <https://b.com> https://c.com/d. (see www.d.com) [file](./other.md) [bad](javascript:x) [[Wiki page|a page]] [no link] me@x.org\n\n[ref]: https://r.com 'Title'")).toBe(
      `<p>${a("https://a.com/x_(y)", "one")} <a href="https://r.com" title="Title" ${out}>two</a> <a href="https://r.com" title="Title" ${out}>ref</a> ${a("https://b.com", "https://b.com")} ${a("https://c.com/d", "https://c.com/d")}. (see ${a("https://www.d.com", "www.d.com")}) file bad a page [no link] me@x.org</p>`);
    expect(await html("# A\n\nGo to [the end](#the-end).\n\n## The end!\n\nx")).toBe('<p>Go to <a href="#rd-the-end">the end</a>.</p>\n<h2 id="rd-the-end">The end!</h2>\n<p>x</p>');
  });

  it("nests lists, with tasks, numbers and paragraphs in them", async () => {
    expect(await html("- a\n  - b\n    1. c\n- [ ] d\n- [x] e\n\n  more e\n\n3. three\n4. four\n")).toBe(
      "<ul><li><p>a</p><ul><li><p>b</p><ol><li>c</li></ol></li></ul></li><li>☐ d</li><li><p>☑ e</p><p>more e</p></li></ul>\n<ol start=\"3\"><li>three</li><li>four</li></ol>");
    // Two spaces are enough under "1.", and a year isn't a list.
    expect(await html("1. a\n  - b\n2. c")).toBe("<ol><li><p>a</p><ul><li>b</li></ul></li><li>c</li></ol>");
    expect(await html("1. a\n   1. b\n2. c")).toBe('<ol><li><p>a</p><ol type="1"><li>b</li></ol></li><li>c</li></ol>');
    expect(await html("It was in\n1986. A great year.")).toBe("<p>It was in 1986. A great year.</p>");
  });

  it("reads quotes, code, tables and rules", async () => {
    expect(await html("> a\nb\n>\n> > c\n\n> [!tip] Look\n> here")).toBe("<blockquote><p>a b</p><blockquote><p>c</p></blockquote></blockquote>\n<blockquote><p><strong>Look</strong></p><p>here</p></blockquote>");
    expect(await html("```js\nif (a < b) {\n  # not a heading\n}\n```\n\n    indented *code*\n")).toBe("<pre>if (a &lt; b) {\n  # not a heading\n}</pre>\n<pre>indented *code*</pre>");
    expect(await html("| A | B |\n|:--|--:|\n| 1 | `x|y` \\| z |\n| 2 |\n\nx")).toBe("<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><code>x|y</code> | z</td></tr><tr><td>2</td><td></td></tr></tbody></table>\n<p>x</p>");
    expect(await html("a\n\n* * *\n\nb")).toBe("<p>a</p>\n<hr>\n<p>b</p>");
  });

  it("puts notes at the end, in the order they are used", async () => {
    expect(await html("One[^b] two[^a] one[^b] on^[the *spot*] none[^z].\n\n[^a]: First.\n\n    More of it.\n[^b]: Second\n[^c]: Unused.")).toBe(
      '<p>One<sup><a id="rd-ref1" href="#rd-note1">1</a></sup> two<sup><a id="rd-ref2" href="#rd-note2">2</a></sup> one<sup><a href="#rd-note1">1</a></sup> on<sup><a id="rd-ref3" href="#rd-note3">3</a></sup> none[^z].</p>\n<h2>Notes</h2>\n<ol><li id="rd-note1">Second <a href="#rd-ref1">↩</a></li><li id="rd-note2"><p>First.</p><p>More of it. <a href="#rd-ref2">↩</a></p></li><li id="rd-note3">the <em>spot</em> <a href="#rd-ref3">↩</a></li><li>Unused.</li></ol>');
  });

  it("keeps pictures from the web, and says when others couldn't come along", async () => {
    const c = await open("![A cat](https://a.com/c.png \"Tom\")\n\nA ![b](pics/b.png) here ![c](c.jpg).");
    expect(c.result.html).toMatch(/^<figure><img src="https:\/\/a.com\/c.png" alt="A cat" title="Tom"[^>]*><\/figure>\n<p>A {1,2}here \.<\/p>$/);
    expect(c.result.notes).toEqual(["2 pictures are in files of their own, so they couldn’t come along."]);
  });

  it("reads HTML in between, and nothing in it runs", async () => {
    expect(await html('<div align="center">\n<h3>Hi</h3>\nText <b>bold</b>\n</div>\n\n<!-- a\n\ncomment -->\n\n<script>\nalert(1)\n\n</script>\n\n### Next\n\nEnd <b onclick="x()">here</b>.')).toBe("<h2>Hi</h2>\n<p>Text <b>bold</b></p>\n<h2>Next</h2>\n<p>End <b>here</b>.</p>");
  });

  it("guesses the language", async () => {
    expect((await open("# नमस्ते\n\n" + "यह एक छोटी कहानी है और इसमें एक लड़का है जो नदी के पास रहता था। ".repeat(5))).result).toMatchObject({ title: "नमस्ते", lang: "hi" });
  });

  it("copes with a lot of open signs", async () => {
    const t = performance.now();
    await html("[".repeat(20_000) + "*a ".repeat(20_000) + "`".repeat(5000));
    expect(performance.now() - t).toBeLessThan(8000);
  });
});
