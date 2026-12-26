// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { blockHtml, walk, type How } from "./blocks";

const how: How = {
  id: (id) => id, lang: "en", heading: (el) => (el.className === "sub" ? 3 : 0), styled: (el) => (el.className === "it" ? ["em"] : []),
  link: (h) => (h.startsWith("toc") ? "" : h), picture: (el) => (el.getAttribute("src") ? `<img alt="${el.getAttribute("alt") ?? ""}">` : ""),
};
const blocks = (html: string) => [...walk(new DOMParser().parseFromString(`<body>${html}`, "text/html").body, how, [])];
const html = (h: string) => blocks(h).map((b) => (b.kind === "gap" ? "(gap)" : blockHtml(b, how)));

describe("walk", () => {
  it("drops wrappers, wraps loose words, and tidies spaces", () => {
    expect(html("<div><section>\n  <div>Loose\n    <b> bold </b> words <i></i></div>\n<p>  One\u00ad\u200b two.  </p></section>and <em>more</em></div>"))
      .toEqual(["<p>Loose <b>bold </b>words</p>", "<p>One two.</p>", "<p>and <em>more</em></p>"]);
  });

  it("keeps a formula's value, also in a book that writes it under a prefix", () => {
    const half = "<m:mfrac><m:mn>1</m:mn><m:mn>2</m:mn></m:mfrac>";
    expect(blocks(`<h2>Half is <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math></h2>`)[0].text).toBe("Half is 1/2");
    expect(html(`<p>x = <m:math>${half}</m:math></p>`)).toEqual(["<p>x = <code>1/2</code></p>"]);
  });

  it("keeps the language of passages in another one, on blocks and on words", () => {
    expect(html('<p lang="fr">Le bateau est parti.</p><blockquote xml:lang="de"><p>Das Meer ist still.</p></blockquote><div lang="fr"><p>Une nuit.</p><p lang="en">Back again.</p><ul><li>deux</li></ul></div><p lang="en-GB">Ours.</p>'))
      .toEqual(['<p lang="fr">Le bateau est parti.</p>', '<blockquote lang="de"><p>Das Meer ist still.</p></blockquote>', '<p lang="fr">Une nuit.</p>', "<p>Back again.</p>", '<ul lang="fr"><li>deux</li></ul>', "<p>Ours.</p>"]);
    expect(html('<p>She said <span lang="fr">bonne nuit</span> and <span class="x">left</span>.</p><ol><li lang="de">Eins</li></ol>')).toEqual(['<p>She said <span lang="fr">bonne nuit</span> and left.</p>', '<ol><li lang="de">Eins</li></ol>']);
    // Some programs mark everything "fr". A paragraph that plainly is in the book's language is not believed to be French.
    expect(html('<p lang="fr">The boats were in the harbour and it was not a night for them to go out to the sea.</p>')[0]).not.toContain("lang=");
  });

  it("keeps the places links point to, on the block or on a small anchor", () => {
    expect(html('<section id="s"><div id="d"><p id="p">One <span id="m"></span>two</p></div></section>')).toEqual(['<p id="s"><a id="d"></a><a id="p"></a>One <a id="m"></a>two</p>']);
    expect(html('<div id="d"><ul id="u"><li id="l">x</li></ul></div>')).toEqual(['<ul id="d"><li id="l"><a id="u"></a>x</li></ul>']);
    expect(html('<div id="d"><div id="e"><img src="a"></div></div>')).toEqual(['<figure id="d"><a id="e"></a><img alt=""></figure>']);
    expect(html('<a id="x"></a><p>One</p>')).toEqual(['<p id="x">One</p>']);
  });

  it("raises note numbers that stick to a word, and keeps other links", () => {
    expect(html('<p>word<a href="#n1">1</a> and <a href="#c2">chapter 2</a>, <a href="toc.html">back</a></p>')).toEqual(['<p>word<sup><a href="#n1">1</a></sup> and <a href="#c2">chapter 2</a>, back</p>']);
    expect(html('<p>word<sup><a href="#n1">1</a></sup></p><p><a href="#r1">1</a> The note.</p>')).toEqual(['<p>word<sup><a href="#n1">1</a></sup></p>', '<p><a href="#r1">1</a> The note.</p>']);
    expect(html('<h2><a href="#c1">One</a><a href="#n">*</a></h2>')).toEqual(['<h2>One<sup><a href="#n">*</a></sup></h2>']);
  });

  it("reads headings: broken lines, pictures with a description, and paragraphs set as headings", () => {
    expect(blocks("<h1>Chapter 1<br/>The <i>Start</i></h1>")[0]).toMatchObject({ kind: "h", level: 1, html: "Chapter 1 The <i>Start</i>", text: "Chapter 1 The Start" });
    expect(html('<h2><img src="t" alt="Chapter Two"></h2><p class="sub">Part</p><h3><div>A</div><div>B</div></h3>')).toEqual(["<h2>Chapter Two</h2>", "<h3>Part</h3>", "<h3>A B</h3>"]);
  });

  it("keeps lists, nested ones too, also when a list is put straight into a list", () => {
    expect(html("<ol type='a'><li>x</li></ol><ol style='margin:0;list-style-type:Upper-Roman'><li>y</li></ol><ol style='list-style:disc'><li>z</li></ol>")).toEqual(['<ol type="a"><li>x</li></ol>', '<ol type="I"><li>y</li></ol>', "<ol><li>z</li></ol>"]);
    expect(html("<ol start='3'><li><p>a</p><ul><li>b</li></ul></li><li><div>c</div><p>d</p></li></ol>")).toEqual(['<ol start="3"><li>a<ul><li>b</li></ul></li><li><p>c</p><p>d</p></li></ol>']);
    expect(html("<ul><li>a</li><ul><li>b $& c</li></ul></ul>")).toEqual(["<ul><li>a<ul><li>b $&amp; c</li></ul></li></ul>"]);
    // Two levels of 1, 2, 3 stay that way: the reader would write a, b, c for the inner one.
    expect(html("<ol><li>x<ol><li>y</li></ol><ol type='i' start='2'><li>z</li></ol></li></ol>")).toEqual(['<ol><li>x<ol type="1"><li>y</li></ol><ol type="i" start="2"><li>z</li></ol></li></ol>']);
    expect(html("<dl><dt>Cat</dt><dd>An animal</dd></dl>")).toEqual(["<dl><dt>Cat</dt><dd>An animal</dd></dl>"]);
  });

  it("keeps tables, but unpacks those that only place things", () => {
    expect(html('<table><caption>T</caption><thead><tr><th>a</th><th colspan="2">b</th></tr></thead><tr><td><p>1</p></td><td>2</td><td>3</td></tr></table>'))
      .toEqual(['<table><caption>T</caption><thead><tr><th>a</th><th colspan="2">b</th></tr></thead><tbody><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>']);
    expect(html("<table><tr><td><p>One</p><p>Two</p></td></tr></table>")).toEqual(["<p>One</p>", "<p>Two</p>"]);
  });

  it("puts pictures with their captions, and leaves out what can't be shown", () => {
    expect(html('<div class="illus"><img src="a" alt="A cat"><p class="caption">A <i>cat</i></p></div>')).toEqual(['<figure><img alt="A cat"><figcaption>A <i>cat</i></figcaption></figure>']);
    expect(html('<figure><img alt="gone"><figcaption>Words stay</figcaption></figure>')).toEqual(["<p>Words stay</p>"]);
    expect(html('<p><img src="a" alt="T">he end, <img src="b" alt="x"> yes</p>')).toEqual(['<p>The end, <img alt="x"> yes</p>']);
  });

  it("knows quotes by their class too, but not when a whole chapter is in one", () => {
    expect(html('<blockquote>A<br>B</blockquote><p class="extract">C</p><div class="epigraph"><p>D</p><p>E</p></div>')).toEqual(["<blockquote><p>A<br>B</p></blockquote>", "<blockquote><p>C</p></blockquote>", "<blockquote><p>D</p><p>E</p></blockquote>"]);
    expect(html("<blockquote><blockquote><blockquote><p>A</p></blockquote></blockquote></blockquote>")).toEqual(["<blockquote><p>A</p></blockquote>"]);
    expect(html(`<blockquote><p>${"long ".repeat(1500)}</p><p>b</p></blockquote>`)).toHaveLength(2);
  });

  it("marks empty lines, drops scripts, hidden parts and page numbers, and brackets readings", () => {
    expect(html("<p>a</p><p>&nbsp;</p><p><br/></p><script>x</script><p hidden>h</p><div style='display: none'>n</div><br><p>b</p>")).toEqual(["<p>a</p>", "(gap)", "(gap)", "(gap)", "<p>b</p>"]);
    expect(html('<p>one <span epub:type="pagebreak" id="p7">7</span>two</p>')).toEqual(['<p>one <a id="p7"></a>two</p>']);
    expect(html("<p><ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby></p>")).toEqual(["<p>漢字(かんじ)</p>"]);
  });

  it("gives slanted classes their tag, and marks words in another language", () => {
    expect(html('<p><span class="it">Ulysses</span> is <i xml:lang="fr">très</i> <i lang="en-GB">long</i></p>')).toEqual(['<p><em>Ulysses</em> is <i lang="fr">très</i> <i>long</i></p>']);
  });
});
