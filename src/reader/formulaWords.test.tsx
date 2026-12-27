// @vitest-environment jsdom
// What is marked or asked about in a text with formulas goes on with each formula written out, never its bare letters.
import { afterEach, describe, expect, it } from "vitest";
import { passageWords } from "../lib/highlightWords";
import { sanitizeArticle } from "../lib/extract/sanitize";
import { wordsOfHtml } from "../lib/words";
import { passageOf } from "./after/make";
import { gather, linesOf } from "./lines";
import { linesOf as askLines } from "./ask/material";
import { showPart, type Shown } from "./test-reader";

let s: Shown | null = null;
afterEach(async () => { await s?.close(); s = null; });

const HALF = "<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>";
const html = sanitizeArticle(`<p>Take ${HALF} of the pill.</p><p>Then rest.</p>`);
const select = async (shown: Shown) => {
  const p = shown.page.querySelector("article p")!, last = p.lastChild as Text;
  await shown.act(() => window.getSelection()!.setBaseAndExtent(p.firstChild!, 0, last, last.length));
  return shown.api.anchorFrom(window.getSelection()!.getRangeAt(0))!;
};

describe("words with a formula", () => {
  it("are kept as written out for a highlight, while its text still finds the place", async () => {
    s = await showPart(<span />, { html });
    const anchor = await select(s);
    expect(anchor.text).toBe("Take 12 of the pill.");
    expect(passageWords(anchor)).toBe("Take 1/2 of the pill.");
    let h = anchor as unknown as ReturnType<Shown["api"]["add"]>;
    await s.act(() => { h = s!.api.add(anchor); });
    expect(passageWords(s.api.get(h.id)!)).toBe("Take 1/2 of the pill.");
    expect(s.api.rangeOf(h)!.toString()).toBe("Take 12 of the pill.");
    expect(passageOf(s.api, h).text).toBe("Take 1/2 of the pill.");
  });

  it("gets them when the highlight came without, and drops stale ones", async () => {
    const h = { id: "h", docId: "d", color: "yellow", note: "", start: 0, end: 7, text: "Take 12", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false };
    s = await showPart(<span />, { html, highlights: [{ ...h, words: "something else", wordsFor: "other" }] });
    expect(passageWords(s.api.get("h")!)).toBe("Take 1/2");
  });

  it("are written out in what is sent to the AI, and places still lead back", async () => {
    s = await showPart(<span />, { html });
    expect(wordsOfHtml(html)).toBe("Take 1/2 of the pill.\nThen rest.");
    const all = linesOf(s.api, [[0, s.api.text().length]]);
    expect(all.text).toBe("Take 1/2 of the pill.\nThen rest.\n");
    const at = all.text.indexOf("pill");
    expect(s.api.text().slice(...all.back([at, at + 4]))).toBe("pill");
    expect(gather([]).text).toBe("");
    const asked = askLines(s.api);
    expect(asked.text).toBe("Take 1/2 of the pill.\nThen rest.");
    const l = asked.text.indexOf("rest"), p = asked.page(l);
    expect(s.api.text().slice(p, p + 4)).toBe("rest");
    expect(asked.line(p)).toBe(l);
  });
});
