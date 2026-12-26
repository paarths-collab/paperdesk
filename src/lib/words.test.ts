// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { wordsOf, wordsOfHtml } from "./words";

const page = (html: string) => { const el = document.createElement("article"); el.innerHTML = html; return el; };
const TABLE = "<p>Who took part.</p><table><tbody><tr><th>Day</th><th>Readers</th><th>Remembered</th></tr><tr><td>Day 1</td><td>25</td><td>90%</td></tr><tr><td>Day 2</td><td></td><td>64%</td></tr></tbody></table><p>The first day.</p>";

describe("words as they are sent and shown", () => {
  it("parts blocks, rows and cells, which the page's own text runs together", () => {
    expect(page(TABLE).textContent).toContain("Day 12590%");
    expect(wordsOfHtml(TABLE)).toBe("Who took part.\nDay | Readers | Remembered\nDay 1 | 25 | 90%\nDay 2 | – | 64%\nThe first day.");
  });
  it("keeps the lines of a verse and of code", () => {
    expect(wordsOfHtml("<h2>A verse</h2><p>The evening bell<br>across the lane</p>")).toBe("A verse\nThe evening bell\nacross the lane");
    expect(wordsOfHtml("<pre><code>if (a) {\n  b();\n}</code></pre>")).toBe("if (a) {\n  b();\n}");
  });
  it("says a power, and leaves out the little signs of notes", () => {
    expect(wordsOfHtml("<p>10<sup>2</sup> every week, 100<sup>2</sup> in all, on 5 km<sup>2</sup>.</p>")).toBe("10^2 every week, 100^2 in all, on 5 km^2.");
    expect(wordsOfHtml('<p>It held.<sup><a href="#n1">1</a></sup> So did this<sup>[12]</sup> one.<a href="#n2">*</a> On the 19<sup>th</sup>.</p>')).toBe("It held. So did this one. On the 19th.");
  });
  it("cuts out a stretch by places in the page's own text", () => {
    const el = page(TABLE), own = el.textContent!, from = own.indexOf("Day 1"), to = own.indexOf("Day 2");
    expect(wordsOf(el, from, to)).toBe("Day 1 | 25 | 90%");
    // What comes up to a place is the beginning of the whole, so places can be carried over.
    expect(wordsOfHtml(TABLE).startsWith(wordsOf(el, 0, to))).toBe(true);
  });
});
