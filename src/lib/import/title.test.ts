import { expect, it } from "vitest";
import { nameAfterBy } from "../extract/byline";
import type { Block } from "./blocks";
import { authorUnder, dropRepeats } from "./title";

it.each([
  ["By Ada Brook", "Ada Brook"], ["by Ada Brook,", "Ada Brook"], ["Written by Vincent van Gogh", "Vincent van Gogh"], ["Von Käthe Kollwitz und Émile Zola", "Käthe Kollwitz und Émile Zola"],
  ["By Ada Brook, Staff Writer", "Ada Brook, Staff Writer"], ["BY ADA BROOK", "ADA BROOK"],
  ["By now it was dark.", ""], ["By the sea", ""], ["By Monday we were tired", ""], ["Bye Ada Brook", ""], ["Ada Brook", ""],
])("%s", (line, name) => { expect(nameAfterBy(line)).toBe(name); });

const p = (text: string): Block => ({ kind: "p", level: 0, html: text, text, ids: [] });
const title: Block = { ...p("Tides"), kind: "h", level: 1 };

it("looks for the author right under the title only", () => {
  expect(authorUnder([title, p("By Ada Brook"), p("Text.")], title)).toBe("Ada Brook");
  expect(authorUnder([title, p("Text."), p("By Ada Brook")], title)).toBe("");
});

it("leaves out the title and the author's line, never a sentence", () => {
  const rest = (author: string, ...lines: string[]) => dropRepeats([title, ...lines.map(p)], "Tides", author).map((b) => b.text);
  expect(rest("Ada Brook", "By Dr. Ada Brook", "By now it was dark.")).toEqual(["By now it was dark."]);
  expect(rest("Ada Brook", "Ada Brook", "By Sam Lee")).toEqual(["By Sam Lee"]);
  expect(rest("", "By Ada Brook")).toEqual(["By Ada Brook"]);
});
