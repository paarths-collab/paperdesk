// @vitest-environment jsdom
// Formulas are drawn from MathML, and nothing that could act or mislead comes along with them.
import { describe, expect, it } from "vitest";
import { extractArticle } from "./article";
import { sanitizeArticle } from "./sanitize";
import { textOfHtml } from "./text";

const dom = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
/** What is left of a formula, cleaned twice as it is at saving and again at every drawing. */
const clean = (html: string) => { const once = sanitizeArticle(html); expect(sanitizeArticle(once)).toBe(once); return once; };

const HALF = "<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>";

describe("formulas", () => {
  it("are kept as MathML, so that they are drawn", () => {
    const b = dom(clean(`<p>Take ${HALF} of <math alttext="x^{2}"><semantics><msup><mi>x</mi><mn>2</mn></msup><annotation encoding="application/x-tex">x^{2}</annotation><annotation-xml encoding="MathML-Content"><ci>x</ci></annotation-xml></semantics></math> now.</p>`));
    expect(b.querySelectorAll("math")).toHaveLength(2);
    expect(b.querySelector("math mfrac")!.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
    expect(b.querySelector("msup")!.textContent).toBe("x2");
    expect(b.querySelector("annotation, annotation-xml, semantics, code")).toBeNull();
    // The words around keep their places: nothing but the formula's own letters stands in the text.
    expect(b.textContent).toBe("Take 12 of x2 now.");
  });

  it("can be searched and read as a line of text", () => {
    expect(textOfHtml(clean(`<p>Take ${HALF} of it.</p>`))).toBe("Take 1/2 of it.");
  });

  it("gets a paragraph of its own when it stands on its own line", () => {
    const b = dom(clean(`<div><p>Then</p><math display="block"><mi>x</mi></math></div>`));
    expect(b.querySelector("p > math[display=block]")).not.toBeNull();
  });

  it("carry no script, link, handler, style or foreign content", () => {
    const bad = [
      `<math href="javascript:alert(1)" onclick="alert(1)" style="position:fixed"><mi xlink:href="https://evil.example" href="javascript:alert(1)" onmouseover="alert(1)" class="kit-toast" mathcolor="white">x</mi></math>`,
      `<math><semantics><mi>y</mi><annotation-xml encoding="text/html"><img src="x" onerror="alert(1)"><script>alert(1)</script></annotation-xml></semantics></math>`,
      `<math><annotation-xml encoding="application/xhtml+xml"><a href="https://evil.example">go</a></annotation-xml><mi>z</mi></math>`,
      `<math><mtext><img src="https://evil.example/p.gif" onerror="alert(1)"><a href="https://evil.example">words</a></mtext></math>`,
      `<math><mi><table><mglyph><style><img src=x onerror=alert(1)></style></mglyph></table></mi><mn>1</mn></math>`,
      `<math><maction actiontype="statusline" xlink:href="javascript:alert(1)"><mn>3</mn><mtext>click</mtext></maction><mglyph src="https://evil.example/g.png"/></math>`,
    ];
    for (const html of bad) {
      const out = clean(`<p>${html}</p>`);
      expect(out).not.toMatch(/javascript:|onerror|onclick|onmouseover|evil\.example|<script|<style|<img|<a |annotation|mglyph|maction|mathcolor|class=|style=/i);
    }
  });

  it("leaves what sets out a formula off everything else", () => {
    expect(clean(`<p accent="true" display="block" height="3">Words</p>`)).toBe("<p>Words</p>");
  });

  it("falls back to a line of text when there is nothing to draw", () => {
    expect(clean('<p><math alttext="x^2"></math></p>')).toBe("<p><code>x^2</code></p>");
  });

  it("come from Wikipedia as MathML, not as a picture kept elsewhere", async () => {
    const words = `<p>${"Energy and mass are two names for one thing, as far as anyone has been able to tell. ".repeat(12)}</p>`;
    const formula = `<span class="mwe-math-element"><span style="display: none;"><math alttext="E=mc^{2}"><semantics><msup><mi>c</mi><mn>2</mn></msup><annotation encoding="application/x-tex">E=mc^{2}</annotation></semantics></math></span><img src="https://wikimedia.org/math/abc.svg" aria-hidden="true" alt="E=mc^{2}"></span>`;
    const page = await extractArticle(`<html><head><title>Energy</title></head><body><article><h1>Energy</h1>${words}<p>So ${formula} holds.</p>${words}</article></body></html>`, "https://en.wikipedia.org/wiki/Energy");
    expect(dom(page.html).querySelector("math msup")).not.toBeNull();
    expect(page.html).not.toContain("wikimedia");
  });

  it("that are too deep or long to set out become a bounded line, at once", () => {
    const nest = (n: number) => `<math>${"<mover><mi>a</mi>".repeat(n)}<mi>x</mi>${"</mover>".repeat(n)}</math>`;
    const before = performance.now();
    for (const [name, html] of [["nested", nest(40)], ["deep", nest(200)], ["long", `<math>${"<mi>x</mi>".repeat(20000)}</math>`]]) {
      const b = dom(sanitizeArticle(`<p>${html}</p>`));
      expect(textOfHtml(b.innerHTML).length, name).toBeLessThan(2100);
      expect(!!b.querySelector("math"), name).toBe(name === "nested");
    }
    expect(performance.now() - before).toBeLessThan(5000);
  });

  it("cannot be moved or sized over the words around them", () => {
    const b = dom(clean(`<p>x <math><mpadded width="0" height="0" voffset="-120px" lspace="-3em"><mstyle scriptlevel="-3"><mtext>LOCKED</mtext></mstyle></mpadded><mo minsize="100000000px" maxsize="2em">(</mo><mspace width="900em"/><mstyle scriptlevel="-1"><mstyle scriptlevel="-1"><mi>y</mi></mstyle></mstyle></math></p>`));
    const html = b.innerHTML;
    expect(html).not.toMatch(/voffset|lspace|height=|minsize|900em|width=|"-3"/);
    expect(html).toContain('maxsize="2em"');
    expect(html.match(/scriptlevel="-1"/g)).toHaveLength(1);
  });

  it("keep their no-break spaces", () => {
    const b = dom(clean("<p><math><mi>x</mi><mtext>&nbsp;if&nbsp;</mtext><mi>y</mi></math></p>"));
    expect(b.querySelector("mtext")!.textContent).toBe("\u00a0if\u00a0");
  });
});
