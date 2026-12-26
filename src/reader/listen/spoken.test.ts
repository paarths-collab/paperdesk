// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { piecesOf, stopsIn, wordAt, type Piece } from "./spoken";

let root: HTMLElement;
const offsetOf = (node: Node, offset: number) => { const r = document.createRange(); r.setStart(root, 0); r.setEnd(node, offset); return r.toString().length; };
/** The page, and what is said for it. */
function read(html: string, lang = "en") {
  document.body.innerHTML = `<article lang="${lang}">${html}</article>`;
  root = document.querySelector("article")!;
  const stops = stopsIn(root, offsetOf);
  return { text: root.textContent || "", stops, pieces: stops.map((s) => piecesOf(s, lang)), said: stops.flatMap((s) => (s.note ? [] : piecesOf(s, lang).map((p) => p.say))) };
}
/** The words on the page behind a word that is said. */
const onPage = (text: string, p: Piece, word: string) => { const at = wordAt(p, p.say.indexOf(word), undefined, "en"); return at && text.slice(at[0], at[1]); };
afterEach(() => { document.body.innerHTML = ""; });

describe("what is read aloud", () => {
  it("says one sentence at a time and knows where each is in the text", () => {
    const { text, pieces } = read("<h2>Light</h2><p>Dr. Smith has\n measured this, e.g. in 2019.  It moves. “Why?” she asked.</p>");
    expect(pieces.flat().map((p) => p.say)).toEqual(["Light", "Dr. Smith has measured this, e.g. in 2019.", "It moves.", "“Why?” she asked."]);
    expect(pieces.flat().map((p) => text.slice(...p.sentence))).toEqual(["Light", "Dr. Smith has\n measured this, e.g. in 2019.", "It moves.", "“Why?” she asked."]);
    expect(onPage(text, pieces[1][0], "measured")).toBe("measured");
  });

  it("leaves out footnote numbers and web addresses, and still marks the right words after them", () => {
    const { text, pieces, said } = read(
      `<p>Minds wander<sup><a href="#rd-fn1" id="rd-ref1">[1]</a></sup> a lot<sup>2</sup>, as others found [3, 14]. See https://www.example.com/a/very?long=address&amp;x=1, or the book.</p>`);
    expect(said).toEqual(["Minds wander a lot, as others found.", "See example.com, or the book."]);
    expect(onPage(text, pieces[0][0], "lot")).toBe("lot2,");
    expect(onPage(text, pieces[0][0], "others")).toBe("others");
    expect(onPage(text, pieces[0][1], "example.com")).toBe("https://www.example.com/a/very?long=address&x=1,");
    expect(onPage(text, pieces[0][1], "book")).toBe("book.");
  });

  it("leaves out the number of a note that is plain text, and keeps powers", () => {
    expect(read("<p>It was quiet,¹ the boats lay still² and the area is 40 m² for 10⁶ fish.</p>").said).toEqual(["It was quiet, the boats lay still and the area is 40 m² for 10⁶ fish."]);
  });
  it("keeps the powers of functions and units in plain text, and takes a row of notes out as one", () => {
    const text = "<p>Take sin² x + cos² x = 1 and log¹⁰ of five metres² or 5 mol² x.</p><p>Ask others.³,⁴ On the quay³, ⁴ they wait.⁵⁻⁷ Then.</p>";
    expect(read(text).said).toEqual(["Take sin² x + cos² x = 1 and log¹⁰ of five metres² or 5 mol² x.", "Ask others.", "On the quay they wait.", "Then."]);
  });

  it("passes over the footnotes at the end, with their heading, but not a chapter that a number leads to", () => {
    const notes = `<h2>Notes</h2><ol><li id="rd-fn1">One study. <a href="#rd-ref1">↩</a></li><li id="rd-fn2"><p>Another study. <a href="#rd-ref2">↩</a></p></li></ol>`;
    const page = read(`<p>First<a href="#rd-fn1" id="rd-ref1">1</a> and second<sup id="rd-ref2"><a href="#rd-fn2">2</a></sup>.</p><p>Last one.</p>${notes}`);
    expect(page.said).toEqual(["First and second.", "Last one."]);
    // Someone who starts in a note does hear it.
    expect(page.stops.filter((s) => s.note).map((s) => piecesOf(s, "en").map((p) => p.say).join(" "))).toEqual(["Notes", "1. One study.", "2. Another study."]);
    expect(read(`<ul><li><a href="#rd-c1">1</a></li><li><a href="#rd-c2">2</a></li></ul><p>Chapters: <a href="#rd-c1">1</a></p><p id="rd-c1">It began at sea.</p><h2 id="rd-c2">Two</h2><p>It ended there.</p>`).said)
      .toEqual(["Chapters:", "It began at sea.", "Two", "It ended there."]);
  });

  it("isn’t thrown by a link with a mistake in it", () => {
    const page = read(`<p>First<a href="#fn%">1</a> and second<a href="#fn%20two">2</a>.</p><p>Last one.</p><ol><li id="fn%">One study.</li><li id="fn two">Another.</li></ol>`);
    expect(page.said).toEqual(["First and second.", "Last one."]);
    expect(page.stops.filter((s) => s.note).length).toBe(2);
  });

  it("tells powers from footnotes", () => {
    expect(read("<p>About 10<sup>6</sup> grains on 3 m<sup>2</sup>. That was in 1984<sup>3</sup> or so<sup>4</sup>. A 10<sup>−6</sup> chance.</p>").said)
      .toEqual(["About 10 to the power of 6 grains on 3 m squared.", "That was in 1984 or so.", "A 10 to the power of minus 6 chance."]);
    expect(read("<p>So (a + b)<sup>2</sup> is more than (1 − x)<sup>n</sup>, as others say (Ann Writer, 1990)<sup>2</sup> and said (1990–95)<sup>3</sup>.</p>").said)
      .toEqual(["So (a + b) squared is more than (1 − x) to the power of n, as others say (Ann Writer, 1990) and said (1990–95)."]);
  });

  it("tells powers and footnotes from raised letters that belong to the word", () => {
    expect(read("<p>M<sup>r</sup> Smith lived at N<sup>o</sup> 5 since the 1<sup>st</sup>, as shown<sup>a</sup> above. Take 2<sup>n</sup> of them.</p>").said)
      .toEqual(["Mr Smith lived at No 5 since the 1st, as shown above.", "Take 2 to the power of n of them."]);
    expect(read("<p>Au XIX<sup>e</sup> siècle, au n<sup>o</sup> 5, le 1<sup>er</sup> mai<sup>b</sup>.</p>", "fr").said).toEqual(["Au XIXe siècle, au no 5, le 1er mai."]);
    // With a link it is a note, whatever it stands behind.
    expect(read(`<p>Vitamin C<sup><a href="https://example.com/a#n2">2</a></sup> and D<a href="https://example.com/a#n3"><sup>c</sup></a>.</p>`).said).toEqual(["Vitamin C and D."]);
  });

  it("describes a picture only when someone described it", () => {
    const img = (alt: string) => `<img src="data:," alt="${alt}">`;
    expect(read(`<figure>${img("")}<figcaption>A lamp on the rocks.</figcaption></figure><figure>${img("Two boats in the harbour")}</figure><figure>${img("IMG_2041.jpg")}</figure>` +
      `<figure>${img("photo")}<figcaption>Photo: Ann Writer</figcaption></figure><p>${img("The same harbour at night")}</p><p>${img("logo")}</p><p>Text.</p>`).said)
      .toEqual(["Picture: A lamp on the rocks.", "Picture: Two boats in the harbour", "Picture: The same harbour at night", "Text."]);
    for (const credit of ["Photo by Ann Writer", "Image: NASA", "Courtesy of the museum", "© 2020 Ann Writer", "Photo credit: Ann"]) expect(read(`<figure>${img("")}<figcaption>${credit}</figcaption></figure><p>Text.</p>`).said).toEqual(["Text."]);
    expect(read(`<figure>${img("")}<figcaption>Picture of a boat on the lake</figcaption></figure>`).said).toEqual(["Picture: Picture of a boat on the lake"]);
    const { text, pieces } = read(`<p>Before.</p><figure>${img("")}<figcaption>A lamp on the rocks.</figcaption></figure>`);
    expect(onPage(text, pieces[1][0], "lamp")).toBe("lamp");
    expect(onPage(text, pieces[1][0], "Picture:")).toBeNull();
  });

  it("says that there is a table or some code instead of reading it out", () => {
    const { said, text, pieces } = read(`<table><caption>Reviews and memory</caption><tr><th>Day</th></tr><tr><td>1</td></tr></table><pre>const a = 1;</pre>` +
      `<p>Call <code>run()</code> or <code>stop</code>. So <code>\\frac{a}{b}</code> it is.</p><figure><pre>let b;</pre><figcaption>The second try</figcaption></figure>`);
    expect(said).toEqual(["There’s a table here: Reviews and memory", "There’s some code here", "Call some code or stop.", "So a formula it is.", "There’s some code here: The second try"]);
    expect(onPage(text, pieces[2][0], "stop")).toBe("stop.");
    expect(onPage(text, pieces[2][1], "formula")).toBe("\\frac{a}{b}");
    expect(read("<table><tr><td>Monday</td><td><p>12</p></td></tr><tr><td>Tuesday</td><td><p>9</p></td></tr></table>").said).toEqual(["There’s a table here"]);
    // In a language these lines weren't written in, nothing is made up.
    expect(read("<p>Het licht.</p><table><tr><th>Dag</th></tr></table><pre>x = 1</pre>", "nl").said).toEqual(["Het licht."]);
  });

  it("reads letters, poems and old pages that only look like tables or code", () => {
    // Laid out with a table: one row, one column, or a cell with a paragraph's worth of words.
    expect(read("<table><tr><td><p>Dear reader.</p></td><td>Hello.</td></tr></table>").said).toEqual(["Dear reader.", "Hello."]);
    expect(read("<table><tr><td>An old page.</td></tr><tr><td>In two cells.</td></tr></table>").said).toEqual(["An old page.", "In two cells."]);
    const long = "It goes on and on. ".repeat(12).trim();
    expect(read(`<table><tr><td>Menu</td><td>${long}</td></tr><tr><td></td><td><table><tr><th>Day</th></tr><tr><td>1</td></tr></table></td></tr></table>`).said).toEqual(["Menu", ...long.match(/[^.]+\./g)!.map((x) => x.trim()), "There’s a table here"]);
    // In the typeface of code: an empty line ends a paragraph, and the sign before a quoted line isn't said.
    const { said, pieces, text, stops } = read("<pre>Dear all,\n\n&gt; Shall we meet\n&gt; on Friday?\n\nYes. See <a href='https://example.com/x'>the plan</a>\nfor it.\n</pre><p>That was all.</p>");
    expect(said).toEqual(["Dear all,", "Shall we meet on Friday?", "Yes.", "See the plan for it.", "That was all."]);
    expect(stops.map((s) => s.kind)).toEqual(["text", "text"]);
    expect(onPage(text, pieces[0][1], "Friday")).toBe("Friday?");
    expect(read("<pre>=====================\n## The _licence_\n=====================\n\nYou may copy it (**all** of it).\nName: ________\nAsk: Ann &lt;ann@example.com&gt;</pre>").said)
      .toEqual(["The licence", "You may copy it (all of it).", "Name: Ask: Ann <ann@example.com>"]);
    expect(read("<ul><li>He wrote:<pre>The fog comes\non little cat feet.</pre></li></ul>").said).toEqual(["He wrote:", "The fog comes on little cat feet."]);
    expect(read("<pre>npm install\nnpm run build</pre><pre><code>Go on. Then stop.</code></pre>").said).toEqual(["There’s some code here", "There’s some code here"]);
    // Nothing but words.
    expect(read("Only <b>a few</b> words.").said).toEqual(["Only a few words."]);
    expect(read("<figure>Words in a frame.</figure><figure><figcaption>Photo: Ann Writer</figcaption></figure><p>Text.</p>").said).toEqual(["Words in a frame.", "Text."]);
  });

  it("takes a chapter without any paragraphs in its stride", () => {
    // (Once it took seconds, and with this many words it broke down.)
    const many = 8000, { stops } = read(`<p>${"Some of them walk slowly. ".repeat(many)}</p>`), pieces = piecesOf(stops[0], "en");
    expect([pieces.length, pieces[many - 1].say]).toEqual([many, "Some of them walk slowly."]);
  });

  it("counts numbered lists, keeps items and lines apart, and reads nested lists once", () => {
    expect(read("<ol start=\"3\"><li>Warm the pot.</li><li><p>Pour.</p><p>Wait.</p></li></ol><ul><li>Fruit<ul><li>Apples</li><li>Pears</li></ul></li></ul>").said)
      .toEqual(["3. Warm the pot.", "4. Pour.", "Wait.", "Fruit", "Apples", "Pears"]);
    expect(read("<p>Roses are red,<br>Violets are blue.</p><p>A line that was<br>broken by the page.</p>").said)
      .toEqual(["Roses are red,", "Violets are blue.", "A line that was broken by the page."]);
  });

  it("cuts a very long sentence after a comma, and drops what can’t be heard", () => {
    const long = `${"The boat from the mainland brought flour and oil, ".repeat(6)}and a boy called Finn.`, { pieces, text } = read(`<p>Soft\u00adhy\u00adphens.</p><p>* * *</p><p>${long}</p>`);
    expect(pieces[0][0].say).toBe("Softhyphens.");
    expect(onPage(text, pieces[0][0], "Softhyphens")).toBe("Soft\u00adhy\u00adphens.");
    const parts = pieces[pieces.length - 1];
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.say.length <= 180)).toBe(true);
    expect(parts.map((p) => p.say).join("")).toBe(long);
    expect(parts[0].say.endsWith(", ")).toBe(true);
    expect(parts.map((p) => p.first)).toEqual(parts.map((_, i) => !i));
    expect(new Set(parts.map((p) => p.sentence.join())).size).toBe(1);
  });

  it("reads Hindi and Japanese by their own marks, without the small letters above", () => {
    expect(read("<p>पढ़ना एक आदत है। शुरुआत छोटी रखें।</p>", "hi").said).toEqual(["पढ़ना एक आदत है।", "शुरुआत छोटी रखें।"]);
    // Joiners can't be seen, but the word is another one without them.
    expect(read("<p>من می\u200cخواهم بخوانم.</p>", "fa").said).toEqual(["من می\u200cخواهم بخوانم."]);
    const { said, pieces, text } = read("<p><ruby>漢字<rt>かんじ</rt></ruby>を読む。次へ。</p>", "ja");
    expect(said).toEqual(["漢字を読む。", "次へ。"]);
    expect(text.slice(...wordAt(pieces[0][0], 0, undefined, "ja")!)).toBe("漢字");
  });
});
