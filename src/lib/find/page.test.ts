// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { textOfHtml } from "../extract/text";
import { onPage, readPage, sectionAt } from "./page";

/** The words of a page as the reader counts them. */
const page = (html: string) => { const d = document.createElement("div"); d.innerHTML = html; return d.textContent!; };
/** Asks for the place of some words in the plain text, and reads the page there. */
function lands(html: string, words: string, tolerance = 0) {
  const text = textOfHtml(html), at = text.indexOf(words), on = onPage(readPage(html, text), at), real = page(html).indexOf(words);
  expect(at, words).toBeGreaterThanOrEqual(0);
  expect(Math.abs(on - real), `${words}: ${on} for ${real}`).toBeLessThanOrEqual(tolerance);
}

const book = Array.from({ length: 60 }, (_, c) => `<h2 id="c${c}">Chapter ${c}: the sea &amp; the sky</h2>\n` + Array.from({ length: 30 }, (_, p) =>
  `<p>Paragraph ${p} of chapter <em>number</em> ${c}, with a <a href="https://example.com/?a=1&amp;b=2" title="a > b">link</a>, a line<br>break and&nbsp;a “quote”.\n   It is wrapped\n   in the source.</p>`).join("\n")).join("\n");

describe("a place on the page", () => {
  it("is found from the place in the plain text, however far down", () => {
    lands("<p>One &lt;two&gt; three</p><p>Four</p>", "One");
    const text = textOfHtml(book);
    expect(page(book).length - text.length).toBeGreaterThan(5000); // far more spaces on the page than in the text
    for (const words of ["Paragraph 3 of chapter number 2,", "Paragraph 29 of chapter number 59,", "Chapter 30: the sea & the sky"]) lands(book, words, 40);
  });
  it("works for items that have only plain text, which the reader makes paragraphs of", () => {
    const text = Array.from({ length: 400 }, (_, i) => `Paragraph number ${i} of the text.`).join("\n\n"), p = readPage("", text);
    const shown = text.replace(/\n\n/g, "");
    for (const words of ["number 0 of", "number 250 of", "number 399 of"]) expect(Math.abs(onPage(p, text.indexOf(words)) - shown.indexOf(words))).toBeLessThanOrEqual(80);
  });
  it("copes with an empty text and unfinished HTML", () => {
    expect(onPage(readPage("", ""), 0)).toBe(0);
    expect(readPage("<p>One <b", "One").sections).toEqual([]);
    expect(onPage(readPage("<p>AT&T & more &#8217; &#x1F600; &bogus;</p>", "AT&T & more ’ 😀 &bogus;"), 6)).toBe(6);
  });
});

describe("a page with formulas", () => {
  it("is in step after each one, though the text writes them as lines", () => {
    const half = `<math alttext="{\\displaystyle \\frac {1}{4\\pi \\varepsilon _{0}}}"><mfrac><mn>1</mn><mn>4</mn></mfrac></math>`, row = "<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>";
    const html = `<h2>One ${row}</h2>` + Array.from({ length: 80 }, (_, i) => `<p>The field ${half} and ${row} hold here, number ${i}.</p>`).join("") + "<h2>Two</h2><p>The capacitor matters.</p>";
    lands(html, "number 60", 10);
    lands(html, "capacitor", 10);
    const text = textOfHtml(html);
    expect(sectionAt(readPage(html, text), text.indexOf("capacitor"))?.title).toBe("Two");
    expect(sectionAt(readPage(html, text), text.indexOf("number 3."))?.title).toBe("One 1/2");
  });
});

describe("sections", () => {
  const at = (html: string, words: string) => { const text = textOfHtml(html); return sectionAt(readPage(html, text), text.indexOf(words))?.title; };
  it("are named after the last heading before the place", () => {
    const html = "<p>Start here.</p><h2>First <em>part</em></h2><p>One.</p><h3>A detail</h3><p>Two.</p><h2></h2><h2>Second &amp; last</h2><p>Three.</p>";
    expect(["Start", "First part", "One.", "Two.", "Three."].map((w) => at(html, w))).toEqual(["Introduction", "First part", "First part", "First part", "Second & last"]);
    expect(at("<p>No headings.</p>", "No")).toBeUndefined();
    expect(at("<h3>Only small</h3><p>ones here</p>", "ones")).toBe("Only small");
    expect(at(book, "Paragraph 12 of chapter number 41,")).toBe("Chapter 41: the sea & the sky");
  });
  it("aren't fooled by a list of contents, nor by a text that was made from another version of the page", () => {
    const html = "<ul><li>One</li><li>Two</li></ul><h2>One</h2><p>Aaa aaa.</p><h2>Two</h2><p>Bbb bbb.</p>";
    expect(at(html, "Aaa")).toBe("One");
    expect(at(html, "Bbb")).toBe("Two");
    const other = "One\n\nAaa aaa.\n\nTwo\n\nBbb bbb.", p = readPage(html, other); // the list isn't in this text
    expect(["Aaa", "Bbb"].map((w) => sectionAt(p, other.indexOf(w))?.title)).toEqual(["One", "Two"]);
  });
});
