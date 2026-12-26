// @vitest-environment jsdom
// A formula that is drawn is still said as it reads, and the words after it keep their places.
import { describe, expect, it } from "vitest";
import { sanitizeArticle } from "../../lib/extract/sanitize";
import { piecesOf, stopsIn } from "./spoken";

const offsetOf = (root: Element) => (node: Node) => { const r = document.createRange(); r.setStart(root, 0); r.setEnd(node, 0); return r.toString().length; };

describe("a formula read aloud", () => {
  it("is said as written out, and marking stays on the words", () => {
    const root = document.createElement("div");
    root.innerHTML = sanitizeArticle(`<p>Take <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> of it.</p>`);
    const [line] = piecesOf(stopsIn(root, offsetOf(root))[0], "en");
    expect(line.say).toBe("Take 1/2 of it.");
    const text = root.textContent!, at = line.say.indexOf("of");
    expect(text.slice(line.from[at], line.to[at + 1])).toBe("of");
  });
});
