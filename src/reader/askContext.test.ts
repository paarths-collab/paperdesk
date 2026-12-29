import { describe, expect, it } from "vitest";
import { parseAiInput } from "../../worker/ai";
import { askContext } from "./askContext";

const LATE = "The deepest urge in human nature is the desire to be important.";
/** 100,000 characters of numbered sentences, so every part of it can be told apart. */
const filler = (n: number, from = 0) => {
  let s = "";
  for (let i = from; s.length < n; i++) s += `Sentence number ${i} says something. `;
  return s.slice(0, n);
};
const BOOK = filler(90_000) + LATE + filler(10_000, 90_000);
const AT = BOOK.indexOf(LATE);
const AROUND = "Part of the article, around the selected passage";
const total = (items: { text: string }[]) => items.reduce((n, i) => n + i.text.length, 0);

describe("askContext", () => {
  it("a passage late in a long book reaches the server whole, with the text around it and the goal", () => {
    const context = askContext({ title: "Book", article: BOOK, passage: { text: LATE, section: "Part One", start: AT }, goal: "Learn to listen" });
    // The longest question and conversation the server allows, so its budget is at its tightest.
    const history = [1, 2, 3].map(() => ({ role: "user", text: "h".repeat(8_000) }));
    for (const task of ["ask", "goal"]) {
      const sent = parseAiInput({ task, prompt: "q".repeat(4_000), context, history });
      expect(sent.context.map((c) => c.label)).toEqual(["Selected passage", "My reading goal", AROUND]);
      expect(sent.context[0]).toEqual({ label: "Selected passage", title: "Part One", text: LATE });
      expect(sent.context[1].text).toBe("Learn to listen");
      expect(sent.context[2].text).toContain(BOOK.slice(AT - 5_000, AT + LATE.length + 5_000));
      expect(sent.context.some((c) => c.text.includes("left out to keep the request small"))).toBe(false);
    }
  });

  it("keeps everything under 40,000 characters, and a very long passage to 12,000", () => {
    const passage = { text: BOOK.slice(30_000, 80_000), start: 30_000 };
    const items = askContext({ title: "Book", article: BOOK, passage, goal: "g".repeat(9_000) });
    expect(items[0].text).toBe(BOOK.slice(30_000, 42_000));
    expect(total(items)).toBeLessThanOrEqual(40_000);
    expect(items[2].text).toContain(items[0].text);
  });

  it("a repeated word uses the copy nearest the selection", () => {
    const article = `${filler(50_000)}FIRST candour ${filler(50_000)}SECOND candour ${filler(50_000)}`;
    const second = article.indexOf("SECOND candour") + "SECOND ".length;
    // The saved place can be a little out if the text has changed since, either way.
    for (const start of [second, second - 40, second + 40]) {
      const text = askContext({ title: "", article, passage: { text: "candour", start } }).at(-1)!.text;
      expect(text).toContain("SECOND candour");
      expect(text).not.toContain("FIRST candour");
    }
  });

  it("near either end of the book the window still fills the room there is", () => {
    for (const text of [BOOK.slice(0, 50), BOOK.slice(-50)]) {
      const items = askContext({ title: "", article: BOOK, passage: { text, start: BOOK.indexOf(text) } });
      expect(total(items)).toBe(40_000);
      expect(items[1].text).toContain(text);
    }
  });

  it("a passage that isn't in the text any more sends the start of the book, and says so", () => {
    const items = askContext({ title: "", article: BOOK, passage: { text: "not in here", start: 80_000 } });
    expect(items[0].text).toBe("not in here");
    expect(items[1].label).toBe("The start of the article");
    expect(BOOK.startsWith(items[1].text)).toBe(true);
    expect(total(items)).toBe(40_000);
  });

  it("a short article is sent whole and called the article", () => {
    const article = `Before. ${LATE} After.`;
    expect(askContext({ title: "Short", article, passage: { text: LATE, start: 8 } })[1]).toEqual({ label: "Article", title: "Short", text: article });
  });

  it("a follow-up stays around the last passage without sending it again", () => {
    const items = askContext({ title: "", article: BOOK, near: { text: LATE, start: AT } });
    expect(items.map((i) => i.label)).toEqual([AROUND]);
    expect(items[0].text).toContain(LATE);
  });

  it("without a passage the article goes as before, after the goal", () => {
    expect(askContext({ title: "Book", article: BOOK })).toEqual([{ label: "Article", title: "Book", text: BOOK.slice(0, 100_000) }]);
    const sent = parseAiInput({ task: "goal", prompt: "Am I on track?", context: askContext({ title: "Book", article: BOOK, goal: "Learn to listen" }) });
    expect(sent.context.map((c) => c.label)).toEqual(["My reading goal", "Article"]);
    expect(sent.context[0].text).toBe("Learn to listen");
    expect(sent.context[1].text.startsWith("Sentence number 0 ")).toBe(true);
  });

  it("never cuts an emoji in half", () => {
    // One of the two lengths puts both ends of the window in the middle of an emoji.
    for (const text of [LATE, `${LATE}!`]) {
      const article = `${"🙂".repeat(30_000)}${text}${"🙂".repeat(30_000)}`;
      for (const i of askContext({ title: "", article, passage: { text } })) expect(i.text).not.toMatch(/\p{Surrogate}/u);
    }
  });
});
