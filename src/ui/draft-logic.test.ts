// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import { beginning, bringOriginal, draftOf, fileLink, fileSize, newDocOf, readingTime, saidDouble, sortingOf } from "./draft-logic";
import { imported, makeDoc, result } from "./test-utils";

afterEach(() => { vi.resetAllMocks(); });
const file = new File(["PK"], "Emma.epub");

describe("Sorting what was pulled out", () => {
  it("believes the file before the guess from its words", () => {
    const guess = sortingOf(draftOf(imported(file), file));
    expect(guess).toMatchObject({ genre: "Science", tags: ["space"], summary: "A summary." });
    const said = sortingOf(draftOf(imported(file, { summary: "A clever young woman.", tags: ["novel"], genre: "Fiction" }), file));
    expect(said).toEqual({ genre: "Fiction", tags: ["novel"], summary: "A clever young woman.", level: "Easy" });
  });

  it("goes by the words people read: no headings, code, tables or numbers of notes", () => {
    const html = '<h2 id="rd-a">Before you start</h2><p>Water is scarce<sup><a href="#rd-n1">1</a></sup> here.</p><pre>def level(x): return x</pre><table><tr><td>3.2</td></tr></table><p>Rain helps.</p>';
    sortingOf({ kind: "article", sourceKey: "", kick: "", result: result({ html, text: "Before you start Water is scarce1 here. def level(x): return x 3.2 Rain helps." }) });
    const { text } = vi.mocked(deps.classify).mock.calls[0][0] as { text: string };
    expect(text.replace(/\s+/g, " ").trim()).toBe("Water is scarce here. Rain helps.");
    // Nothing to leave out: the text is used as it is.
    sortingOf({ kind: "article", sourceKey: "", kick: "", result: result({ html: "<p>One</p>", text: "One" }) });
    expect(vi.mocked(deps.classify).mock.calls[1][0]).toMatchObject({ text: "One" });
  });

  it("still gives something to save when the guess fails", () => {
    vi.mocked(deps.classify).mockImplementation(() => { throw new Error("no"); });
    const draft = draftOf(imported(file), file), doc = newDocOf(draft, sortingOf(draft));
    expect(doc).toMatchObject({ kind: "book", title: "Emma", sourceKey: "file:Emma.epub", genre: "General", tags: [], summary: "" });
  });
});

describe("The original file", () => {
  it("comes to this device when the same file is added again", async () => {
    expect(await bringOriginal(makeDoc({ id: "a", extractor: "epub" }), file)).toBe(true);
    expect(deps.putFile).toHaveBeenCalledWith({ docId: "a", name: "Emma.epub", type: "", blob: file });
    vi.mocked(deps.getFile).mockResolvedValue({ docId: "a" } as never);
    expect(await bringOriginal(makeDoc({ id: "a", extractor: "epub" }), file)).toBe(false); // it is here
  });

  it("isn’t kept where it is of no use", async () => {
    expect(await bringOriginal(makeDoc({ extractor: "markdown" }), file)).toBe(false);
    vi.mocked(deps.getDoc).mockResolvedValueOnce(makeDoc({ html: "<p>No pictures</p>" }) as never);
    expect(await bringOriginal(makeDoc({ extractor: "docx" }), file)).toBe(false);
    vi.mocked(deps.getDoc).mockResolvedValueOnce(makeDoc({ html: '<p><img data-asset="word/media/1.png" alt=""></p>' }) as never);
    expect(await bringOriginal(makeDoc({ extractor: "docx" }), file)).toBe(true);
  });
});

describe("Words for the screen", () => {
  it("gives times and sizes in plain numbers", () => {
    expect([100, 230, 460, 20_000, 160_000].map(readingTime)).toEqual(["1 minute", "1 minute", "2 minutes", "87 minutes", "12 hours"]);
    expect([200, 340_000, 960_000, 6_800_000, 45_300_000].map(fileSize)).toEqual(["1 KB", "340 KB", "1.0 MB", "6.8 MB", "45 MB"]);
  });

  it("says what the one you have holds", async () => {
    expect(await saidDouble(makeDoc({ title: "Emma" }))).toBe("This looks like “Emma”, which you already have.");
    vi.mocked(deps.tracesOf).mockResolvedValue({ highlights: 3, notes: 0, cards: 0, tasks: 0 });
    expect(await saidDouble(makeDoc({ title: "Emma", progress: 0.4 }))).toBe("This looks like “Emma”, which you already have (3 highlights, 40% read).");
  });

  it("shows the beginning of a long text, whole paragraphs only, without counting pictures", () => {
    const p = `<p>${"word ".repeat(200)}</p>\n`, picture = `<figure><img src="data:image/png;base64,${"A".repeat(100_000)}" alt=""></figure>\n`;
    expect(beginning(p.repeat(3))).toBe(p.repeat(3));
    const start = beginning(picture + p.repeat(200), 10_000);
    expect(start.startsWith(picture)).toBe(true);
    expect(start.endsWith("</p>\n")).toBe(true);
    expect(start.length - picture.length).toBeGreaterThan(9_000);
    expect(start.length - picture.length).toBeLessThan(12_000);
  });
});

it("tells links to files from links to pages", () => {
  expect(["https://example.com/a/Emma.epub", "example.com/paper.PDF?download=1", "http://example.com/x.docx#top"].map(fileLink)).toEqual(["EPUB", "PDF", "DOCX"]);
  expect(["https://example.com/epub", "https://github.com/a/b/blob/main/paper.pdf", "https://commons.wikimedia.org/wiki/File:Emma.pdf", "https://example.com/?file=a.pdf", "ftp://example.com/a.pdf", "not a link.epub", ""].map(fileLink)).toEqual(["", "", "", "", "", "", ""]);
});
