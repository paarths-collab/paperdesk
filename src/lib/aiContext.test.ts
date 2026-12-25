import { describe, expect, it } from "vitest";
import { PART_MAX, WHOLE_MAX, articleContext, pieceAround, sharedNote } from "./aiContext";

const paragraphs = (n: number) => Array.from({ length: n }, (_, i) => `Paragraph ${i} is about one more thing than the last.`).join("\n");

describe("what goes to the AI with a question", () => {
  const short = paragraphs(20), book = paragraphs(6000), passage = { text: "one more thing", start: 900, section: "Two" };

  it("sends a whole article, and the passage it is about", () => {
    expect(articleContext("all", { title: "T", text: short, passage })).toEqual([
      { label: "Article", title: "T", text: short },
      { label: "Selected passage", title: "Two", text: "one more thing" },
    ]);
  });

  it("sends the part around the place in a long book, cut between paragraphs, and says which part", () => {
    const at = book.indexOf("Paragraph 3000 "), [part] = articleContext("all", { title: "Book", text: book, at });
    expect(part.label).toBe("Part of the article");
    expect(part.title).toMatch(/^Book \(from about 4\d% of the way in\)$/);
    expect(part.text.length).toBeLessThanOrEqual(WHOLE_MAX);
    expect(part.text).toContain("Paragraph 3000 ");
    expect(part.text).toMatch(/^Paragraph \d+ is about/);
    expect(part.text).toMatch(/than the last\.$/);
  });

  it("sends only about two pages, or only the words picked, when the person asked for that", () => {
    const [part] = articleContext("part", { title: "Book", text: book, at: 100_000 });
    expect(part.text.length).toBeLessThanOrEqual(PART_MAX);
    expect(articleContext("passage", { title: "Book", text: book, passage })).toEqual([{ label: "Selected passage", title: "Two", text: "one more thing" }]);
    expect(articleContext("passage", { title: "Book", text: book })).toEqual([]);
  });

  it("never sends what hasn't been read yet when asked not to spoil it", () => {
    const upTo = short.indexOf("Paragraph 7 ");
    for (const share of ["all", "part"] as const) {
      const [read] = articleContext(share, { title: "T", text: short, at: 5000, upTo });
      expect(read.label).toBe("What has been read so far");
      expect(read.text).toContain("Paragraph 6 ");
      expect(read.text).not.toContain("Paragraph 7");
    }
  });

  it("keeps the place itself in the piece, at either end of the text", () => {
    for (const at of [0, 40, book.length - 1, 150_000]) {
      const p = pieceAround(book, at, 6000);
      expect(p.start).toBeLessThanOrEqual(at);
      expect(p.end).toBeGreaterThanOrEqual(Math.min(at, book.length));
    }
    expect(sharedNote("passage", false)).toMatch(/select some first/);
  });

  it("sends nothing of an item that is kept away, not even what was selected", () => {
    for (const share of ["all", "part", "passage"] as const)
      expect(articleContext(share, { title: "T", text: "Private words.", passage: { text: "Private" }, noAi: true })).toEqual([]);
  });
});
