import { expect, it } from "vitest";
import { nameAfterBy } from "../extract/byline";
import type { Block } from "./blocks";
import { authorUnder, dropRepeats } from "./title";

it.each([
  ["By Ada Brook", "Ada Brook"], ["by Ada Brook,", "Ada Brook"], ["Written by Vincent van Gogh", "Vincent van Gogh"], ["By Charlotte Brontë", "Charlotte Brontë"], ["By Лев Толстой", "Лев Толстой"], ["*By Fernando dos Santos*", "Fernando dos Santos"], ["By Jean d'Alembert", "Jean d'Alembert"], ["By J. R. R. Tolkien", "J. R. R. Tolkien"],
  ["By A. A. Milne", "A. A. Milne"], ["By I. A. Richards", "I. A. Richards"], ["By He Jiankui", "He Jiankui"], ["By Nguyen Thi An", "Nguyen Thi An"], ["BY HE WAS GONE", ""], ["By An Hour", ""],
  ["By Ada Brook, Staff Writer", "Ada Brook, Staff Writer"], ["BY ADA BROOK", "ADA BROOK"],
  ["By now it was dark.", ""], ["BY THE TIME WE GOT HOME, THE HOUSE WAS EMPTY.", ""], ["“By Jove!”", ""], ["By God!", ""], ["मुझे यह कहानी याद है। by Ruskin Bond", ""], ["Von Neumann Architecture", ""], ["¡Por Dios!", ""], ["By the sea", ""], ["By Monday we were tired", ""], ["Bye Ada Brook", ""], ["Ada Brook", ""],
])("%s", (line, name) => { expect(nameAfterBy(line)).toBe(name); });

const p = (text: string): Block => ({ kind: "p", level: 0, html: text, text, ids: [] });
const title: Block = { ...p("Tides"), kind: "h", level: 1 };

it("looks for the author right under the title only", () => {
  expect(authorUnder([title, p("By Ada Brook"), p("Text.")], title)).toBe("Ada Brook");
  expect(authorUnder([title, p("Text."), p("By Ada Brook")], title)).toBe("");
});

it("leaves out the title and the author's line, never a sentence", () => {
  const rest = (author: string, ...lines: string[]) => dropRepeats([title, ...lines.map(p)], "Tides", author).map((b) => b.text);
  expect(rest("Dr. Ada Brook", "By Dr. Ada Brook", "By now it was dark.")).toEqual(["By now it was dark."]);
  // Every word of the name has to be shown, and there has to be one such line only.
  expect(rest("Ada Brook", "By Ada Lee")).toEqual(["By Ada Lee"]);
  expect(rest("Ada Brook", "By Ada Brook", "A poem.", "By Sam Lee")).toEqual(["By Ada Brook", "A poem.", "By Sam Lee"]);
  expect(rest("Ada Brook", "Ada Brook", "By Sam Lee")).toEqual(["By Sam Lee"]);
  expect(rest("", "By Ada Brook")).toEqual(["By Ada Brook"]);
});

it("counts \"Von\" and the like only in a text of their language", () => {
  expect(nameAfterBy("Von Käthe Kollwitz und Émile Zola", "de")).toBe("Käthe Kollwitz und Émile Zola");
  expect(nameAfterBy("Por Gabriel García Márquez", "es")).toBe("Gabriel García Márquez");
  expect(nameAfterBy("Af Karen Blixen", "da")).toBe("Karen Blixen");
  expect(nameAfterBy("Door Harry Mulisch", "en")).toBe("");
});

it("takes away only the first block that says the title, and headings that repeat it", () => {
  const h: Block = { ...title, level: 2 };
  expect(dropRepeats([title, p("Tides"), h, p("Text.")], "Tides", "").map((b) => b.text)).toEqual(["Tides", "Text."]);
});
