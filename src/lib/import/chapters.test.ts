import { describe, expect, it } from "vitest";
import type { Block } from "./blocks";
import { boldHeadings, chapter, loose, titleWords } from "./chapters";

const h = (level: number, text: string, id = ""): Block => ({ kind: "h", level, html: text, text, ids: id ? [id] : [] });
const p = (text: string, id = ""): Block => ({ kind: "p", level: 0, html: text, text, ids: id ? [id] : [] });
const picture = (): Block => ({ kind: "whole", level: 0, html: "<figure><img></figure>", text: "", ids: [] });
const TEXT = "It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness, it was the epoch of belief.";
const show = (list: Block[]) => list.map((b) => (b.kind === "h" ? `h${b.level} ${b.html}` : b.text ? b.text.slice(0, 12) : b.kind));

describe("titleWords", () => {
  it("makes numbers the same, however they are written", () => {
    for (const s of ["Chapter 21", "CHAPTER TWENTY-ONE.", "Chapter XXI:", "chapter Twenty One"]) expect(titleWords(s)).toEqual(["chapter", "21"]);
    expect(titleWords("The Civil War – Part II")).toEqual(["the", "civil", "war", "part", "2"]);
    expect(titleWords("अध्याय १")).toHaveLength(2);
  });
});

describe("chapter", () => {
  const cases: [string, string, Block[], string[]][] = [
    ["doesn't say the title twice", "Chapter 1", [h(1, "Chapter 1"), p(TEXT)], ["h2 Chapter 1", "It was the b"]],
    ["takes a title in two pieces together", "Chapter 1: The Boy Who Lived", [h(1, "Chapter 1"), h(2, "The Boy Who Lived"), p(TEXT)], ["h2 Chapter 1: The Boy Who Lived", "It was the b"]],
    ["keeps the number that is only on the page", "The Boy Who Lived", [h(1, "Chapter One"), h(2, "The Boy Who Lived"), p(TEXT)], ["h2 Chapter One: The Boy Who Lived", "It was the b"]],
    ["prefers the longer heading of the chapter", "Loomings", [h(2, "CHAPTER 1. Loomings."), p(TEXT)], ["h2 CHAPTER 1. Loomings.", "It was the b"]],
    ["prefers small letters over capitals", "Chapter One", [h(1, "CHAPTER ONE"), p(TEXT)], ["h2 Chapter One", "It was the b"]],
    ["keeps another name below the title", "Chapter 1", [h(1, "CHAPTER I"), h(1, "Down the Rabbit-Hole"), p(TEXT)], ["h2 Chapter 1", "h3 Down the Rabbit-Hole", "It was the b"]],
    ["joins a bare number and a name", "4", [h(2, "The Rabbit Sends in a Little Bill"), p(TEXT)], ["h2 4: The Rabbit Sends in a Little Bill", "It was the b"]],
    ["finds titles set as plain lines", "Chapter 2", [p("2"), p(TEXT)], ["h2 Chapter 2", "It was the b"]],
    ["adds the title when the page has none", "Epigraph", [p(TEXT)], ["h2 Epigraph", "It was the b"]],
    ["puts the title before the picture above it", "Chapter 1", [picture(), h(1, "Chapter 1"), p(TEXT)], ["h2 Chapter 1", "whole", "It was the b"]],
    ["doesn't take the first sentence for a title", "The End", [p("The end was near, and everyone in the town knew it well enough to stay at home that night, all but one."), p("The end")], ["h2 The End", "The end was ", "The end"]],
    ["moves inner headings below it, without holes", "One", [h(1, "One"), p(TEXT), h(3, "a"), p(TEXT), h(5, "b"), p(TEXT), h(3, "c")], ["h2 One", "It was the b", "h3 a", "It was the b", "h4 b", "It was the b", "h3 c"]],
    ["starts a new chapter at a heading of the same rank", "One", [h(2, "One"), p(TEXT), h(2, "Two"), p(TEXT), h(3, "a")], ["h2 One", "It was the b", "h2 Two", "It was the b", "h3 a"]],
  ];
  for (const [what, title, blocks, out] of cases) it(what, () => expect(show(chapter(title, 0, blocks).blocks)).toEqual(out));

  it("puts nested entries one lower, and moves the places links point to onto the heading", () => {
    const r = chapter("Chapter 1", 1, [h(1, "Chapter 1", "a"), p(TEXT, "b")]);
    expect(r.blocks[0]).toMatchObject({ level: 3, ids: ["a"] });
    expect(r.own).toBe(1);
    expect(chapter("Preface", 0, [p(TEXT, "b")]).blocks.map((b) => b.ids)).toEqual([["b"], []]);
  });

  it("keeps the note on a chapter's own heading", () => {
    const own = { ...h(1, "CHAPTER ONE*"), html: 'CHAPTER ONE<sup><a href="#n">*</a></sup>' };
    expect(chapter("Chapter One", 0, [own]).blocks[0].html).toBe(own.html);
  });
});

describe("loose", () => {
  it("is a chapter when it starts as high as the others, else it carries on", () => {
    expect(show(loose([h(2, "Afterword"), p(TEXT), h(3, "a")], 2).blocks)).toEqual(["h2 Afterword", "It was the b", "h3 a"]);
    expect(show(loose([h(3, "A part"), p(TEXT)], 2).blocks)).toEqual(["h3 A part", "It was the b"]);
    expect(show(loose([p(TEXT), h(1, "Later")], 2).blocks)).toEqual(["It was the b", "h3 Later"]);
    expect(show(loose([h(4, "Alone"), p(TEXT)], 0).blocks)).toEqual(["h2 Alone", "It was the b"]);
  });
  it("finds the chapters of one long file", () => {
    expect(show(loose([h(1, "Emma, a novel"), h(2, "One"), p(TEXT), h(4, "a"), h(2, "Two")], 0, true).blocks)).toEqual(["h2 Emma, a novel", "h2 One", "It was the b", "h3 a", "h2 Two"]);
    expect(show(loose([h(1, "One"), h(2, "a"), p(TEXT), h(1, "Two"), h(2, "b")], 0, true).blocks)).toEqual(["h2 One", "h3 a", "It was the b", "h2 Two", "h3 b"]);
    expect(show(loose([p(TEXT)], 0, true).blocks)).toEqual(["It was the b"]);
    // Parts that only hold long chapters don't push them down.
    const long = () => p("x".repeat(30_000));
    expect(show(loose([h(1, "I"), h(2, "a"), long(), h(2, "b"), long(), h(3, "b1"), long(), h(1, "II"), h(2, "c"), long(), h(2, "d"), long()], 0, true).blocks).filter((x) => x.startsWith("h"))).toEqual(["h2 I", "h2 a", "h2 b", "h3 b1", "h2 II", "h2 c", "h2 d"]);
  });
});

describe("boldHeadings", () => {
  const b = (text: string): Block => ({ ...p(text), html: `<strong>${text}</strong>` });
  it("takes short bold lines for headings when there are no others", () => {
    const list = [b("History"), p(TEXT), p(TEXT), b("Mind the gap."), p(TEXT), b("Today"), p(TEXT)];
    boldHeadings(list);
    expect(show(list)).toEqual(["h6 History", "It was the b", "It was the b", "Mind the gap", "It was the b", "h6 Today", "It was the b"]);
  });
  it("leaves a single one, many of them, and files with real headings alone", () => {
    for (const list of [[b("NO ENTRY"), p(TEXT), p(TEXT)], [b("One"), b("Two"), p(TEXT)], [h(2, "Real"), b("One"), p(TEXT), p(TEXT), b("Two"), p(TEXT), p(TEXT)]]) {
      const before = JSON.stringify(list);
      boldHeadings(list);
      expect(JSON.stringify(list)).toBe(before);
    }
  });
});
