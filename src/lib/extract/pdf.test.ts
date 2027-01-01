// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const item = (str: string, x: number, y: number, h = 10, fontName = "g_d0_f1") => ({ str, transform: [h, 0, 0, h, x, y], width: str.length * h * 0.5, height: h, fontName });
const LONG = "This is a long line of body text that goes across the whole column of the page";

const pdf = vi.hoisted(() => ({ numPages: 2, blank: false, cleaned: 0 }));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: (params: { isEvalSupported?: boolean; enableXfa?: boolean }) => {
    if (params.enableXfa !== false || params.isEvalSupported !== false) throw new Error("unsafe options");
    const page = (n: number) => ({
      view: [0, 0, 600, 800],
      cleanup: () => { pdf.cleaned++; return true; },
      getTextContent: async () => ({
        items: pdf.blank ? [] : [item("Report Title", 50, 760, 20), item(LONG, 50, 700), item("and it ends here.", 50, 686), item(LONG, 70, 660), item("closing words.", 50, 646), item(String(n), 300, 30)],
        styles: {},
      }),
    });
    return {
      promise: Promise.resolve({ numPages: pdf.numPages, getMetadata: async () => ({ info: { Title: "Report Title", Author: "A. Writer", CreationDate: "D:20240131120000Z" } }), getPage: async (p: number) => page(p) }),
      destroy: async () => {},
    };
  },
}));

import { MAX_PDF_PAGES, blocksToHtml, isPageNumber, pdfBlocks, pdfSourceKey, pdfToResult, titleOnPage, toParts } from "./pdf";
import { lettersWrong } from "./pdf-letters";

describe("pdfBlocks", () => {
  it("joins lines into paragraphs, finds headings and drops page numbers", () => {
    const pages = [1, 2, 3].map((n) => ({ items: [item("Chapter One", 50, 760, 20), item(LONG, 50, 700), item("and it ends here.", 50, 686), item(LONG, 70, 660), item("closing words.", 50, 646), item(String(n), 300, 30)], box: [0, 0, 600, 800] }));
    const blocks = pdfBlocks(pages);
    expect(blocks[0]).toEqual({ t: "h", s: "Chapter One" });
    expect(blocks[1]).toEqual({ t: "p", s: `${LONG} and it ends here.` });
    expect(blocks[2]).toEqual({ t: "p", s: `${LONG} closing words.` });
    expect(blocks.some((b) => /^\d$/.test(b.s))).toBe(false);
  });
  it("throws no-article for scanned PDFs with no text", () => {
    expect(() => pdfBlocks([{ items: [], box: [0, 0, 600, 800] }])).toThrowError(/no selectable text/);
  });
  it("reads two-column pages column by column", () => {
    const items = [];
    for (let i = 0; i < 12; i++) {
      items.push(item(`Left column line ${i} with plenty of words in it`, 50, 700 - i * 14));
      items.push(item(`Right column line ${i} with plenty of words in it`, 330, 700 - i * 14));
    }
    const text = pdfBlocks([{ items, box: [0, 0, 600, 800] }]).map((b) => b.s).join(" ");
    expect(text.indexOf("Left column line 11")).toBeLessThan(text.indexOf("Right column line 0"));
  });
  it("knows page numbers and keeps chapter words", () => {
    for (const t of ["12", "- 12 -", "Page 3 of 9", "12 / 300", "xiv"]) expect(isPageNumber(t), t).toBe(true);
    for (const t of ["Civic", "II", "1984 was a year"]) expect(isPageNumber(t), t).toBe(false);
  });
  it("skips empty items", () => {
    expect(toParts([{ str: " ", transform: [10, 0, 0, 10, 0, 0] }])).toEqual([]);
  });
});

describe("pdfToResult", () => {
  it("reads the PDF with safe options and returns text, a source key and the page count", async () => {
    const file = new File([new Uint8Array([37, 80, 68, 70])], "Annual Report (1).pdf", { type: "application/pdf" });
    const progress: number[][] = [];
    const r = await pdfToResult(file, (d, t) => progress.push([d, t]));
    expect(r.title).toBe("Report Title");
    expect(r.author).toBe("A. Writer");
    expect(r.published).toBe("2024-01-31");
    expect(r.sourceKey).toBe(`pdf:annual report.pdf:${file.size}`);
    expect(r.pages).toBe(2);
    expect(r.extractor).toBe("pdf");
    expect(r.html.startsWith("<p>")).toBe(true); // the repeated title heading is dropped
    expect(r.text).toContain("and it ends here.");
    expect(progress).toEqual([[1, 2], [2, 2]]);
  });
  it("frees each page after reading it", async () => {
    pdf.numPages = 2; pdf.cleaned = 0;
    await pdfToResult(new File([new Uint8Array([37])], "a.pdf"));
    expect(pdf.cleaned).toBe(2);
  });
  it("reads at most MAX_PDF_PAGES pages and says so", async () => {
    pdf.numPages = MAX_PDF_PAGES + 50; pdf.cleaned = 0;
    try {
      const progress: number[][] = [];
      const r = await pdfToResult(new File([new Uint8Array([37])], "huge.pdf"), (d, t) => progress.push([d, t]));
      expect(pdf.cleaned).toBe(MAX_PDF_PAGES);
      expect(progress.at(-1)).toEqual([MAX_PDF_PAGES, MAX_PDF_PAGES]);
      expect(r.pages).toBe(MAX_PDF_PAGES + 50);
      expect(r.notes[0]).toMatch(/only the first 2000/);
    } finally { pdf.numPages = 2; }
  }, 60_000);
  it("rejects a PDF that yields no text with a clear error", async () => {
    pdf.blank = true;
    try { await expect(pdfToResult(new File([new Uint8Array([37])], "scan.pdf"))).rejects.toThrow(/no selectable text|No readable text/); }
    finally { pdf.blank = false; }
  });
  it("makes the documented source key", () => {
    expect(pdfSourceKey({ name: "Paper.PDF", size: 10 })).toBe("pdf:paper.pdf:10");
  });
});

const box = [0, 0, 600, 800];
const page = (...items: ReturnType<typeof item>[]) => ({ items, box });
const texts = (...pages: ReturnType<typeof page>[]) => pdfBlocks(pages).map((b) => b.s);
/** A piece with its place and size given, as pdf.js does for scripts where letters aren't half as wide as they are high. */
const piece = (str: string, x: number, y: number, w: number, h = 10) => ({ ...item(str, x, y, h), width: w });
/** Lines of one paragraph, 14 apart. */
const lines = (from: number, ...strs: string[]) => strs.map((s, i) => item(s, 50, from - i * 14));
const marked = (actual: string, ...inside: ReturnType<typeof item>[]) => [{ type: "beginMarkedContentProps", actual }, ...inside, { type: "endMarkedContent" }];

describe("letters as they were written", () => {
  it("takes what the file says a part of the page reads, over the signs that are drawn there", () => {
    const parts = toParts([piece(" ", 40, 700, 3), ...marked("कि", piece("ि", 50, 700, 4), piece("", 54, 700, 6)), piece("ताब", 60, 700, 20)]);
    expect(parts.map((p) => p.s)).toEqual(["कि", "ताब"]);
    expect(parts[0].w).toBe(10);
    expect(toParts(marked("\u0002", item("a", 0, 0))).map((p) => p.s)).toEqual(["a"]);
  });
  it("moves a short i that is drawn before its letter, and takes out signs that are no letters", () => {
    expect(texts(page(item("नदी के िकनारे हर िदन धूप\u0002 थी।", 50, 700)))).toEqual(["नदी के किनारे हर दिन धूप थी।"]);
  });
  it("reads a line from the right, with figures and a Latin name still going to the right", () => {
    // As they are drawn from left to right on the page.
    const line = [piece("שנה.", 50, 700, 30), piece("Example", 85, 700, 40), piece("Ltd", 129, 700, 18), piece("2024", 151, 700, 20), piece("בנמל היו שם סירות רבות", 180, 700, 140)];
    expect(texts(page(...line))).toEqual(["בנמל היו שם סירות רבות Example Ltd 2024 שנה."]);
  });
  it("turns the old forms of Arabic letters into the letters", () => {
    expect(texts(page(item("\ufee3\ufeae\ufea3\ufe92\ufe8e", 50, 700)))).toEqual(["مرحبا"]);
  });
  it("keeps a raised or lowered figure in its place", () => {
    const at = [item("The area is 40 m", 50, 700), piece("2", 130, 704, 3, 6), piece(" of H", 133, 700, 25), piece("2", 158, 698, 3, 6), piece("O and x", 161, 700, 35), piece("max", 196, 698, 10, 6), piece(".", 206, 700, 3)];
    expect(texts(page(...at))).toEqual(["The area is 40 m² of H₂O and x_max."]);
  });
  it("joins letters set apart and drops a line printed twice for boldness", () => {
    const spaced = [..."THE"].map((c, i) => piece(c, 50 + i * 12, 700, 7)).concat([..."END"].map((c, i) => piece(c, 100 + i * 12, 700, 7)));
    expect(texts(page(...spaced))).toEqual(["THE END"]);
    expect(texts(page(item("Bold words", 50, 700), item("Bold words", 50.3, 700), item("Bold words", 50.6, 700)))).toEqual(["Bold words"]);
  });
  it("keeps the hyphens of words and joins words the printer parted", () => {
    const p = page(...lines(700, "the well-known man and a café by the sea were so very well-", "known that all of them went to the café at night and came to Käse-", "brötchen with a self-", "made man from the old town of Straßen‐", "bahn and Straße\u00ad", "nbahn again"));
    expect(texts(p)[0]).toBe("the well-known man and a café by the sea were so very well-known that all of them went to the café at night and came to Käsebrötchen with a self-made man from the old town of Straßenbahn and Straßenbahn again");
  });
});

describe("paragraphs in any language", () => {
  it.each([["। ", "पहला अनुच्छेद यहाँ समाप्त होता है।"], ["»", "et il a dit « la mer est calme ce matin »"], ["。", "渔夫们坐着谈论天气。"]])("ends a paragraph at %s", (_, end) => {
    // A full line, the short last line of a paragraph, and the indented first line of the next.
    const p = page(piece("abc", 50, 714, 450), piece(end, 50, 700, 200), piece("def", 70, 686, 430));
    expect(texts(p)).toHaveLength(2);
  });
  it("joins the lines of Chinese without a space", () => {
    expect(texts(page(piece("渔夫们坐", 50, 700, 400), piece("着谈论天气", 50, 686, 400)))).toEqual(["渔夫们坐着谈论天气"]);
  });
  it("drops page numbers in Hindi figures and keeps a Hindi heading that isn't the title", () => {
    const pages = ["१", "२", "३"].map((n) => page(item("अध्याय एक", 50, 740, 20), item(LONG, 50, 700), item("और", 50, 686), item(n, 300, 30)));
    expect(texts(...pages).join(" ")).not.toMatch(/[१२३]/);
    expect(blocksToHtml([{ t: "h", s: "अध्याय एक" }], "परियोजना")).toContain("अध्याय एक");
  });
});

describe("lines that stay lines", () => {
  const wide = item("This is a long line of running text that reaches right across the page to the far margin of it.", 50, 760);
  it("makes lists out of points", () => {
    const blocks = pdfBlocks([page(wide, item("• warm coat", 60, 720), item("• good boots", 60, 706), item("1. Take the bus", 60, 670), item("2. Walk along", 60, 656))]);
    expect(blocksToHtml(blocks, "x")).toContain("<ul><li>warm coat</li><li>good boots</li></ul>\n<ol><li>Take the bus</li><li>Walk along</li></ol>");
  });
  it("keeps the lines of a poem", () => {
    const blocks = pdfBlocks([page(wide, ...lines(720, "The sea is wide", "the sea is deep", "the sailors sail", "while others sleep"))]);
    expect(blocksToHtml(blocks, "x")).toContain("<p>The sea is wide<br> the sea is deep<br> the sailors sail<br> while others sleep</p>");
  });
  // Full lines reach from 50 to 500; the first line of a paragraph begins at 66.
  const full = (str: string, y: number, x = 50) => piece(str, x, y, 500 - x);
  it("keeps speech that begins with a dash whole, with its dash", () => {
    const talk = page(full("The old man looked at the sea for a long time before he gave her", 742, 66),
      full("an answer to the question that she had asked him by the old wall of the", 728), full("harbour, where the boats lay all night while the wind came down from the", 714), full("hills and nobody at all came out of the houses to look for any of them.", 700),
      full("— Bonjour, dit-il enfin, tu es venue de bonne heure ce matin et tu", 686, 66), piece("dois avoir bien froid.", 50, 672, 140),
      piece("— Non, répondit-elle.", 66, 658, 150), full("— Alors assieds-toi près du feu et raconte-moi ce qui s’est passé", 644, 66), piece("hier soir au port.", 50, 630, 120));
    expect(texts(talk).slice(1)).toEqual(["— Bonjour, dit-il enfin, tu es venue de bonne heure ce matin et tu dois avoir bien froid.", "— Non, répondit-elle.", "— Alors assieds-toi près du feu et raconte-moi ce qui s’est passé hier soir au port."]);
    // Without an indent, the lines of a speech stand where its dash stands.
    const flat = page(full("— Bonjour, dit-il enfin, tu es venue de bonne heure ce matin et tu", 714), piece("dois avoir bien froid.", 50, 700, 140), full("– Non, répondit-elle, et elle regarda longtemps la mer qui était", 670), piece("grise.", 50, 656, 40));
    expect(pdfBlocks([flat]).map((b) => [b.t, b.s[0]])).toEqual([["p", "—"], ["p", "–"]]);
  });
  it("still makes a list of points after long dashes that hang or are short", () => {
    const list = page(wide, item("– warm coat", 60, 720), item("– good boots", 60, 706), full("— take the bus that goes to the old harbour and get off at the", 670, 60), piece("last stop.", 72, 656, 60), full("— walk along the wall to the lighthouse and wait there for the", 642, 60), piece("others.", 72, 628, 40));
    expect(pdfBlocks([list]).filter((b) => b.t === "li")).toHaveLength(4);
  });
  it.each([["short points", "– a warm coat;", "– good boots;", "– a torch."], ["points that nearly fill their line",
    "– a warm coat with a hood for the long way home over the hill at night ;", "– good boots with thick soles to get over the wall behind the harbour ;", "– a torch."]])("keeps the last point of a list that ends with a full stop: %s", (_, a, b, c) => {
    const long = (s: string, y: number) => (s.length > 40 ? full(s, y, 60) : item(s, 60, y));
    const blocks = pdfBlocks([page(wide, long(a, 720), long(b, 706), long(c, 692))]);
    expect(blocks.filter((o) => o.t === "li").map((o) => o.s)).toEqual([a, b, c].map((s) => s.slice(2)));
  });
  it.each([["numbers", "1.", "2."], ["dots", "•", "•"]])("keeps a hanging point in its list when its rest stands alone on the next page: %s", (_, a, b) => {
    // The list stands in from the text, and the last page holds nothing but the rest of its last point.
    const first = page(wide, full(`${a} Walk along the wall to the lighthouse and wait there until all of the`, 720, 74), piece("others have come.", 88, 706, 110),
      full(`${b} Show the ticket to the man at the gate and keep the other half of it,`, 692, 74));
    const next = page(piece("because it is needed again.", 88, 760, 170));
    expect(pdfBlocks([first, next]).filter((o) => o.t === "li").map((o) => o.s)).toEqual(
      ["Walk along the wall to the lighthouse and wait there until all of the others have come.", "Show the ticket to the man at the gate and keep the other half of it, because it is needed again."]);
  });
  it("keeps a long-dash point that ends a page in its list, after points that hang and end with full stops", () => {
    const first = page(wide, full("– Take the early bus that goes to the old harbour and get off at the", 720, 60), piece("last stop.", 72, 706, 60),
      full("– Walk along the wall to the lighthouse and wait there for all of the", 692, 60), piece("others.", 72, 678, 40),
      full("– Show the ticket to the man at the gate and keep the other half of it,", 664, 60));
    const next = page(piece("for the way home.", 72, 760, 110), piece("The boat leaves in the morning.", 50, 732, 200));
    expect(pdfBlocks([first, next]).filter((o) => o.t === "li")).toHaveLength(3);
  });
  it("keeps a clause whole that breaks over a page after a hanging list of another kind", () => {
    const first = page(wide, full("9. The landlord shall do the following before the first day of the lease", 720, 74), piece("and not later:", 50, 706, 70),
      full("(a) clean the rooms and the stairs and hand over all of the keys to the", 692, 74), piece("tenant himself;", 92, 678, 80),
      full("(b) show the tenant where the water and the gas can be turned off in the", 664, 74), piece("cellar of the house.", 92, 650, 100),
      full("10. The tenant shall keep the garden and the path in good order before the", 636, 74));
    const next = page(piece("work begins.", 50, 760, 70));
    expect(texts(first, next).at(-1)).toBe("10. The tenant shall keep the garden and the path in good order before the work begins.");
  });
  it("leaves speech its dash when a short line of narration stands in between two speeches", () => {
    const speech = "— Il fait froid, répondit le vieux, et la mer monte plus vite que tu ne le crois";
    const got = texts(page(wide, piece("— Tu viens ?", 50, 720, 60), piece("Il se leva lentement.", 66, 706, 110), full(speech, 692), piece("quand tu dors.", 50, 678, 80),
      piece("— Alors, on part.", 50, 664, 90), piece("Il prit sa veste.", 66, 650, 90), full(speech, 636), piece("quand tu dors.", 50, 622, 80)));
    expect(got.filter((s) => s.startsWith("— Il fait froid"))).toHaveLength(2);
  });
  // The second page's margin stands where the first one's does, or not: the inner and outer margins of a book.
  it.each([0, 30, -30])("keeps speech whole that begins on the last line of a page (margin moved by %i)", (by) => {
    const first = page(full("The old man looked at the sea for a long time before he gave her", 756, 66), full("an answer to the question that she had asked him by the old wall of the", 742),
      full("harbour, where the boats lay all night while the wind came down from the", 728), full("hills and nobody at all came out of the houses to look for any of them,", 714),
      full("although the lamps were lit and the dogs barked in every yard, and the", 700),
      full("children were called in from the lanes and the doors were shut against", 686), full("the cold, so that the whole village seemed to be holding its breath and", 672),
      full("waiting for something that did not come for an hour or more.", 658),
      full("— Il fait froid, dit-elle.", 644, 66),
      full("— Tu sais bien, répondit le vieux, que la mer monte et que la porte restera", 630, 66));
    const next = page(piece("fermée.", 50 + by, 728, 40), full("— Alors, dit-elle enfin, il faudra passer par le jardin avant la nuit et", 714, 66 + by), piece("ne rien dire.", 50 + by, 700, 90));
    expect(texts(first, next).slice(2)).toEqual(["— Tu sais bien, répondit le vieux, que la mer monte et que la porte restera fermée.",
      "— Alors, dit-elle enfin, il faudra passer par le jardin avant la nuit et ne rien dire."]);
  });
  it.each([0, 30, -30])("keeps a numbered paragraph whole over a page break (margin moved by %i)", (by) => {
    const first = page(full("19. The tenant shall keep the garden in good order and shall not cut down any", 714, 66), piece("tree without asking.", 50, 700, 130),
      full("20. The tenant shall leave the house clean and hand back every key before the day on", 686, 66));
    const next = page(piece("which the tenancy is to end.", 50 + by, 728, 180), full("21. The landlord shall return the deposit within a month of that day unless the", 714, 66 + by), piece("house is damaged.", 50 + by, 700, 120));
    expect(texts(first, next)[1]).toBe("20. The tenant shall leave the house clean and hand back every key before the day on which the tenancy is to end.");
    expect(texts(first, next)).toHaveLength(3);
  });
  it("keeps a numbered paragraph with an indented first line whole", () => {
    const law = page(full("1. The tenant shall keep the garden in good order and shall not cut down any", 714, 66), piece("tree without asking.", 50, 700, 130),
      full("2. The tenant shall pay the rent on the first day of each month and shall give", 686, 66), piece("notice in writing.", 50, 672, 120));
    expect(texts(law)).toEqual(["1. The tenant shall keep the garden in good order and shall not cut down any tree without asking.", "2. The tenant shall pay the rent on the first day of each month and shall give notice in writing."]);
  });
  it("never takes running text for verse when a word is parted or the sentence comes over from the page before", () => {
    const narrow = (str: string, y: number) => piece(str, 50, y, 200);
    const parted = page(narrow("auf die Öffnung warteten und Käsebröt‐", 700), piece("chen aßen.", 50, 686, 50));
    expect(texts(parted)).toEqual(["auf die Öffnung warteten und Käsebrötchen aßen."]);
    const before = page(narrow("The boats lay by the old wall while the", 700), narrow("men sat there and talked about the", 686));
    const after = page(narrow("weather that was to", 700), piece("come.", 50, 686, 40));
    expect(texts(before, after).join(" ")).not.toContain("\n");
  });
  it("leaves a full paragraph alone, whatever a line begins with", () => {
    const full = "it was the year that everybody remembered for the long winter and the deep snow of it all";
    expect(texts(page(...lines(720, full, "1984. Nobody had seen the like of it in the town before and all of them spoke about it", full)))).toHaveLength(1);
  });
});

describe("running heads and headings", () => {
  const chapter = (n: number) => page(item(`Chapter ${n}`, 50, 760, 20), ...lines(700, LONG, `and it ends on page ${"i".repeat(n)}.`));
  it("keeps large headings that come back with another number", () => {
    const blocks = pdfBlocks([1, 2, 3, 4, 5, 6].map(chapter));
    expect(blocks.filter((b) => b.t === "h").map((b) => b.s)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Chapter ${n}`));
  });
  it("drops the name of a chapter at the top of its own pages", () => {
    const pages = Array.from({ length: 20 }, (_, i) => page(item(i < 4 ? "The Quay" : `Part of ${"x".repeat(i)}`, 250, 780, 8), ...lines(700, LONG, LONG)));
    expect(texts(...pages).join(" ")).not.toContain("The Quay");
  });
  it("drops a chapter's name that heads only two of its pages", () => {
    const pages = ["The Quay", "A Letter Home"].flatMap((name) => [
      page(item(name, 50, 760, 20), ...lines(700, LONG, LONG)),
      ...[2, 3, 4, 5, 6].map((n) => page(item(n % 2 ? name : "Jane Writer", 250, 780, 8), ...lines(700, LONG, LONG))),
    ]);
    const found = pdfBlocks(pages);
    expect(found.filter((b) => b.t === "h").map((b) => b.s)).toEqual(["The Quay", "A Letter Home"]);
    expect(found.filter((b) => b.t !== "h").map((b) => b.s).join(" ")).not.toMatch(/Quay|Letter|Jane/);
    // A shortened name, which no heading says, is found by where it stands.
    const short = pages.map((p) => ({ ...p, items: p.items.map((i) => (i.height === 8 && i.str !== "Jane Writer" ? { ...i, str: `${i.str.slice(-4)}.` } : i)) }));
    expect(texts(...short).join(" ")).not.toMatch(/Quay\.|Home\./);
  });
  it("doesn't call a book by the name of its first chapter", () => {
    const first = toParts([item("Глава первая", 50, 760, 20), item(LONG, 50, 700)]), next = toParts([item("Глава вторая", 50, 760, 20), item(LONG, 50, 700)]);
    expect(titleOnPage(first, 10, [next])).toBe("");
    expect(titleOnPage([...first, ...toParts([item("Глава вторая", 50, 400, 20)])], 10)).toBe("");
    expect(titleOnPage(first, 10, [toParts([item(LONG, 50, 700), item("Smaller heading", 50, 740, 14)])])).toBe("Глава первая");
  });
  it("drops the head of a short file too", () => {
    const pages = [1, 2].map(() => page(item("Town school handout", 250, 780, 8), ...lines(700, LONG, "and on")));
    expect(texts(...pages).join(" ")).not.toContain("handout");
  });
  it("takes one line for a text, and finds the title on the page", () => {
    expect(texts(page(item("The library is closed.", 50, 700)))).toEqual(["The library is closed."]);
    expect(titleOnPage(toParts([item("The Real Title", 50, 760, 20), item(LONG, 50, 700)]), 10)).toBe("The Real Title");
    expect(titleOnPage(toParts([item("\u093fकताब", 50, 760, 20), item(LONG, 50, 700)]), 10)).toBe("क\u093fताब");
    expect(titleOnPage(toParts([item("Chapter 1", 50, 760, 20), item(LONG, 50, 700)]), 10)).toBe("");
  });
});

describe("saying that letters came out wrong", () => {
  it("speaks up for signs that mean nothing, not for one here and there", () => {
    expect(lettersWrong("the oce and the eort", 6)).toBe(true);
    expect(lettersWrong("ि ी ा words", 0)).toBe(true);
    expect(lettersWrong("नदी के किनारे ".repeat(100), 1)).toBe(false);
  });
});
