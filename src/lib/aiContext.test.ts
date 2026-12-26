// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PART_MAX, WHOLE_MAX, articleContext, canSpoil, pieceAround, savedReading, sharedNote } from "./aiContext";

const paragraphs = (n: number) => Array.from({ length: n }, (_, i) => `Paragraph ${i} is about one more thing than the last.`).join("\n");

describe("what goes to the AI with a question", () => {
  const short = paragraphs(20), book = paragraphs(6000), passage = { text: "one more thing", start: 900, section: "Two" };

  it("sends a whole article after the passage it is about", () => {
    expect(articleContext("all", { title: "T", text: short, passage })).toEqual([
      { label: "Selected passage", title: "Two", text: "one more thing" },
      { label: "Article", title: "T", text: short },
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
      expect(read.label).toMatch(/^What has been read so far \(reader is \d+% in\)$/);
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
    expect(sharedNote("passage", true)).toBe("Only the words you selected are sent, with the heading or title above them.");
  });

  it("sends nothing of an item that is kept away, not even what was selected", () => {
    for (const share of ["all", "part", "passage"] as const)
      expect(articleContext(share, { title: "T", text: "Private words.", passage: { text: "Private" }, noAi: true })).toEqual([]);
  });
});

describe("a story isn't spoiled", () => {
  const story = Array.from({ length: 6 }, (_, i) => `<h2>Chapter ${i + 1}</h2><p>${`Something happens in chapter ${i + 1}. `.repeat(20)}</p>`).join("");
  const item = { title: "The Lamp", text: "", html: story, kind: "book" as const, genre: "General", progress: 0.4, done: false };

  it("knows a book, and anything that tells a story, until it is finished", () => {
    expect([canSpoil({ kind: "book" }), canSpoil({ kind: "article", genre: "Fiction" })]).toEqual([true, true]);
    expect([canSpoil({ kind: "article", genre: "Science" }), canSpoil({ kind: "book", done: true })]).toEqual([false, false]);
  });
  it("sends what was read by the saved place, says how far that is, and keeps picked words whole", () => {
    const [picked, read] = articleContext("all", { ...savedReading(item), passage: { text: "chapter 6" } });
    expect(picked.text).toBe("chapter 6");
    expect(read.text).toContain("chapter 3");
    expect(read.text).not.toContain("Chapter 4");
    expect(read.label).toMatch(/reader is \d+% in/);
  });
  it("says that nothing was read rather than sending the beginning", () => {
    const [only, ...rest] = articleContext("all", savedReading({ ...item, progress: 0 }));
    expect(only.text).toContain("hasn’t read any");
    expect(rest).toEqual([]);
  });
  it("still says it is only what was read when that is all of the words it was given", () => {
    const [part] = articleContext("all", { title: "T", text: "A piece of a story.", upTo: 19 });
    expect(part.label).toBe("What has been read so far");
  });
  it("leaves an article whole", () => expect(articleContext("all", savedReading({ ...item, kind: "article" }))[0].text).toContain("chapter 6"));
  it("puts the goal before the text, where a long history can't push it out", () => {
    expect(articleContext("all", { title: "T", text: "Words.", goal: "An essay" }).map((c) => c.label)).toEqual(["My reading goal", "Article"]);
  });
});
