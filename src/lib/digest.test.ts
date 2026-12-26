import { describe, expect, it } from "vitest";
import { validItem, type Item } from "./syncProtocol";
import { addToNote, beforeReading, digestKey, digestsMarkdown, digestsOf, firstWords, gistOf, isStory, readContents, stretches } from "./digest";
import { nextToRead, saidNumbers } from "../ui/item/numbers";
import type { Doc, Kept } from "./types";

const data = (summary: string) => ({ summary, points: [{ text: "A point.", quote: "a point" }], terms: [] });
const row = (key: string, summary: string, updatedAt = 1): Kept => ({ id: key, docId: "d", kind: "digest", key, data: data(summary), by: "Test", created: 1, updatedAt, deleted: false });

describe("kept digests", () => {
  it("are read in the order of the text, the one that goes furthest for each part", () => {
    const list = digestsOf([row(digestKey(500, 900, "b", "Two"), "Second."), row(digestKey(0, 200, "a", "One"), "Half of the first."), row(digestKey(0, 480, "c", "One"), "All of the first."), row("0-abc", "The check’s own."), row(digestKey(900, 1000, "d", ""), "")]);
    expect(list.map((d) => [d.start, d.title, d.summary])).toEqual([[0, "One", "All of the first."], [500, "Two", "Second."]]);
    expect(digestsMarkdown("Book", list)).toContain("**One**\n\nAll of the first.\n\n- A point.");
    expect(digestsMarkdown("Book", list)).toContain("*Written by AI (Test).*");
  });
  it("keep one summary of a part's last pages, and none once the whole of it reaches as far", () => {
    const last = (start: number, end: number, summary: string) => row(digestKey(start, end, `w${end}`, "Springs, the last pages", 0), summary);
    const early = row(digestKey(0, 3000, "a", "Springs"), "Early.");
    const rows = [early, last(3300, 9200, "Nine."), last(8200, 14_000, "Fourteen."), last(12_600, 18_600, "Eighteen.")];
    expect(digestsOf(rows).map((d) => [d.start, d.summary])).toEqual([[0, "Early."], [12_600, "Eighteen."]]);
    expect(digestsOf([...rows, row(digestKey(0, 19_000, "z", "Springs"), "All of it.")]).map((d) => d.summary)).toEqual(["All of it."]);
  });
  it("have a key a sync server takes, however the heading is written", () => {
    const sent = (title: string) => validItem({ table: "kept", id: `${"d".repeat(36)}:digest:${digestKey(0, 9, "a", title)}`, v: "v", checksum: "a".repeat(64), payload: "x" } as Item);
    expect(sent("How light\n bends\tin water")).toBe(true);
    expect(sent("long ".repeat(130))).toBe(true);
    expect(digestsOf([row(digestKey(0, 9, "a", "How light\n bends"), "Said.")])[0].title).toBe("How light bends");
    // One kept under the key as it used to be is still found.
    expect(digestsOf([row("0-a#9~How light\n bends", "Said.")])).toHaveLength(1);
  });
  it("show their first sentence in the contents", () => {
    expect(gistOf("Attention is small. It tires easily.", "en")).toBe("Attention is small.");
    expect(gistOf("")).toBe("");
  });
});

describe("before reading", () => {
  const text = "Everyone loses the thread now and then when reading. It happens to careful readers too.\nTesting yourself is the most important habit of all for memory. Memory grows with testing, and testing takes little time.";
  it("gives the first sentences, the ones that say the most and the words it keeps using", () => {
    const b = beforeReading(text, false, "en");
    expect(b.first.map((p) => text.slice(...p))).toEqual(["Everyone loses the thread now and then when reading.", "It happens to careful readers too."]);
    expect(b.key.length).toBeGreaterThan(0);
    expect(b.key.every(([a]) => a >= b.first[1][1])).toBe(true);
    expect(b.terms.join(" ").toLowerCase()).toContain("testing");
  });
  it("picks nothing out of the middle of a story", () => {
    expect(beforeReading(text, true).key).toEqual([]);
    expect(isStory("Fiction", "")).toBe(true);
    expect(isStory("General", "“Go,” she said. ".repeat(8))).toBe(true);
    expect(isStory("Science", text)).toBe(false);
  });
  it("knows a story by its talk, in whatever way it is written", () => {
    const told = (...lines: string[]) => isStory("General", lines.join("\n"));
    expect(told("“Where were you?” said Alice.", "“Out,” said the constable.", "“Out where?” cried Clara.")).toBe(true);
    expect(told("‘I sold it,’ said Edwin.", "‘You did what?’ asked his sister.", "‘The farm. It’s gone.’")).toBe(true);
    expect(told("— Où étais-tu ?", "— Dehors.", "— Tu mens, dit-elle.")).toBe(true);
    expect(told("«Где ты был?» — спросила она.", "«Гулял».", "«Ты лжёшь!»")).toBe(true);
    expect(told("„Wo warst du?“, fragte sie.", "„Draußen.“", "„Du lügst!“")).toBe(true);
  });
  it("isn't talked out of a story by its date and its hours", () => {
    const story = [
      "Tom Barrow came home to the farm on 31 March 1931, and nobody was there to meet him.",
      "“You are late,” said his brother from the barn.",
      "“The train stood at Carden for 2 hours,” said Tom.",
      "“There was a letter for you,” said Edwin, and he looked away.",
      "“I burnt the letter,” said Edwin. “I was ashamed.”",
      "“Then tell me what it said,” said Tom.",
      "“We will go together,” said Tom.",
    ];
    expect(isStory("General", story.join("\n"))).toBe(true);
    // Also when nobody in it speaks to anybody: the same ones keep answering.
    expect(isStory("General", story.filter((l) => !/you|me /.test(l)).join("\n"))).toBe(true);
    // And where who speaks can't be made out, it can't be told.
    expect(isStory("General", "Il rentra le 31 mars 1931, après 2 heures.\n« Il est tard. »\n« Le train attendait. »\n« La lettre est brûlée. »")).toBe(true);
  });
  it("doesn't take a report for a story because it quotes people", () => {
    const news = ["The council voted on 4 May to close 2 bridges.", ...["the mayor", "a driver", "Anna Hill", "a spokesman", "the engineer", "one resident"].map((who) => `“We will have to wait and see,” said ${who}.`)].join("\n");
    expect(isStory("General", news)).toBe(false);
    // Full of figures, the same person may well be heard twice.
    const figures = ["Sales rose 4% to 320 million in 2025, from 307 million in 2024, over 12 months.", "“We are pleased with the year,” Hill said.", "“Costs fell by 3%,” Hill said.", "“The next year looks steady,” she said."].join("\n");
    expect(isStory("General", figures)).toBe(false);
    expect(isStory("Science", "The so-called “spotlight” and the “filter” and the “gate” are three pictures of attention.")).toBe(false);
  });
});

describe("a contents list for a text without headings", () => {
  const paragraphs = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} begins here and goes on with many plain words to fill it up nicely.`);
  const text = paragraphs.join("\n");
  const blocks = paragraphs.map((p) => ({ start: text.indexOf(p), end: text.indexOf(p) + p.length }));
  it("cuts it into stretches of a few minutes, named by their first words", () => {
    const parts = stretches(text, blocks, 6000);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.length).toBeLessThan(8);
    expect(parts[0]).toMatchObject({ at: 0, title: "Paragraph 0 begins here and goes on…" });
    expect(parts.every((p) => text.startsWith(p.first, p.at))).toBe(true);
    expect(stretches(text, blocks, 600_000).length).toBeLessThanOrEqual(31);
    expect(stretches("", [], 0)).toEqual([]);
  });
  it("finds its parts again when the text has moved, and drops those that are gone", () => {
    const parts = stretches(text, blocks, 6000);
    const read = readContents({ parts }, `A new first line.\n${text}`);
    expect(read).toHaveLength(parts.length);
    expect(read[0].at).toBe(18);
    expect(readContents({ parts }, "Something else altogether.")).toEqual([]);
    expect(readContents({ parts: [{ at: 0, title: "", first: "Paragraph" }, null, 3] }, text)).toEqual([]);
    expect(readContents("nonsense", text)).toEqual([]);
  });
  it("ends a name at the end of a short sentence", () => {
    expect(firstWords("Sleep matters a lot. And then some more words follow here.")).toBe("Sleep matters a lot");
    expect(firstWords("Short one")).toBe("Short one");
  });
});

describe("a finished item", () => {
  it("counts what there is and says nothing about what there isn't", () => {
    expect(saidNumbers({ marks: 3, cards: 1, actions: 0, asked: 4, right: 3 })).toBe("You marked 3 passages, made 1 flashcard and answered 3 of 4 questions right.");
    expect(saidNumbers({ marks: 1, cards: 0, actions: 0, asked: 0, right: 0 })).toBe("You marked 1 passage.");
    expect(saidNumbers({ marks: 0, cards: 0, actions: 0, asked: 0, right: 0 })).toBe("");
  });
  it("suggests something unread next, from the same folder first", () => {
    const d = (id: string, addedAt: number, folderId = "", progress = 0) => ({ id, addedAt, folderId, progress, done: false, openedAt: 0 }) as Doc;
    expect(nextToRead([d("a", 9), d("b", 1, "f"), d("c", 5)], { id: "x", folderId: "f" })?.id).toBe("b");
    expect(nextToRead([d("a", 9, "", 1), d("c", 5)], { id: "x", folderId: "" })?.id).toBe("c");
    expect(nextToRead([d("x", 9)], { id: "x", folderId: "" })).toBeUndefined();
  });
  it("puts their words at the end of the note", () => {
    const empty = addToNote({ doc: { type: "doc", content: [{ type: "paragraph" }] }, text: "" }, "What I take from it", "Test myself.");
    expect((empty.doc as { content: unknown[] }).content).toHaveLength(2);
    const full = addToNote({ doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Mine" }] }] }, text: "Mine" }, "What I take from it", "Test myself.");
    expect((full.doc as { content: unknown[] }).content).toHaveLength(3);
    expect(full.text).toBe("Mine\nWhat I take from it\nTest myself.");
  });
});
