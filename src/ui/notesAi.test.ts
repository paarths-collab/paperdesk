import { describe, expect, it } from "vitest";
import { DRAFT_ACTION, NOTE_COMMANDS, ONLY_SELECTION, SELECTION_ACTIONS, actionById, aiProblem, articleFor, buildRequest, cardsAsHighlights, clip, faithful, markQuotes, parseTitleTags, restoreQuotes, sendableNote, withoutQuotesFrom } from "./notesAi";

const note = { title: "Plan", markdown: "# Plan\n\nSome words." };

describe("notes AI requests", () => {
  it("has every action the plan lists", () => {
    expect(SELECTION_ACTIONS.map((a) => a.label)).toEqual(["Clearer", "Shorter", "Longer", "Friendlier", "Fix grammar", "Explain", "Simplify", "Summarise", "Translate", "Make bullets", "Make a checklist"]);
    expect(NOTE_COMMANDS.map((a) => a.label)).toEqual(["Continue writing", "Summarise this article into notes", "Key points", "Outline from my highlights", "Questions to think about", "Flashcards", "Action items", "Make a table", "Suggest title and tags"]);
  });

  it("sends only the selected words, as quoted material: nothing of the note around them", () => {
    const r = buildRequest(actionById("grammar")!, { selection: "teh cat", note });
    expect(r.prompt).toMatch(/grammar/i);
    expect(r.prompt).not.toContain("teh cat");
    expect(r.context[0]).toEqual({ label: "Selected text", text: "teh cat" });
    expect(r.context).toHaveLength(1);
  });

  it("puts the language into Translate", () => {
    expect(buildRequest(actionById("translate")!, { selection: "hello", note, language: "French" }).prompt).toContain("into French");
  });

  it("explains what's missing instead of asking the AI", () => {
    expect(() => buildRequest(actionById("clearer")!, { selection: "  ", note })).toThrow("Select some text");
    expect(() => buildRequest(actionById("summarise-article")!, { note, article: null })).toThrow(/article/);
    expect(() => buildRequest(actionById("outline")!, { note, highlights: [] })).toThrow(/no highlights/);
    expect(() => buildRequest(actionById("key-points")!, { note: { title: "", markdown: " " } })).toThrow(/Write something/);
  });

  it("sends the article for article commands and highlights for the outline and first draft", () => {
    const a = buildRequest(actionById("summarise-article")!, { note, article: { label: "Article", title: "Art", text: "Body" } });
    expect(a.context).toEqual([{ label: "Article", title: "Art", text: "Body" }]);
    const o = buildRequest(actionById("outline")!, { note, highlights: [{ text: "one", note: "mine", title: "Art" }] });
    expect(o.context[0].text).toBe("1. “one”\n   My note: mine\n   From: Art");
    const d = buildRequest(DRAFT_ACTION, { note, highlights: [{ text: "x" }] });
    expect(d.context).toHaveLength(1);
  });

  it("sends no more of the article than the person allows", () => {
    const text = "One sentence of a long article. ".repeat(3000), d = { title: "Art", text, progress: 0.5 };
    expect(articleFor("all", { ...d, text: "Body" })).toEqual({ label: "Article", title: "Art", text: "Body" });
    const part = articleFor("part", d)!;
    expect(part.label).toBe("Part of the article");
    expect(part.text.length).toBeLessThan(6100);
    expect(articleFor("passage", d)).toBeNull();
    expect(articleFor("all", { ...d, noAi: true })).toBeNull();
    expect(() => buildRequest(actionById("summarise-article")!, { note, article: null, noArticle: ONLY_SELECTION })).toThrow(/only words you select/);
    // Without the article, what is about the note still works.
    expect(buildRequest(actionById("key-points")!, { note, article: null }).context).toEqual([{ label: "Note", title: "Plan", text: note.markdown }]);
  });

  it("leaves out quotes from items that are kept away", () => {
    const card = (docId: string, text: string) => ({ type: "quoteCard", attrs: { docId, text } });
    const doc = { type: "doc", content: [card("open", "a"), { type: "collapsible", content: [{ type: "x", content: [card("secret", "b"), card("open", "c")] }] }, card("secret", "d")] };
    expect(cardsAsHighlights(withoutQuotesFrom(doc, new Set(["secret"]))).map((c) => c.text)).toEqual(["a", "c"]);
    expect(withoutQuotesFrom(doc, new Set())).toEqual(doc);
    expect(cardsAsHighlights(doc)).toHaveLength(4); // the note itself isn't touched
  });

  it("never takes part of a long selection: nothing is sent instead", () => {
    expect(() => buildRequest(actionById("grammar")!, { selection: "word ".repeat(3000), note })).toThrow(/too much for one go/);
  });

  it("leaves out headings and a title that name an item kept away, also one that is in Trash", () => {
    const line = (type: string, text: string) => ({ type, content: [{ type: "text", text }] });
    const card = { type: "quoteCard", attrs: { docId: "secret", text: "hidden words", title: "Old name" } };
    const doc = { type: "doc", content: [line("heading", "Notes on Lantern secrets"), card, line("heading", "Old name"), line("heading", "My own"), line("paragraph", "mine")] };
    // The set comes from every row, removed ones too (see keptAway); the name the quote was taken under counts as well.
    const out = sendableNote(doc, "Notes on Lantern secrets", { has: (id) => id === "secret", titles: ["Lantern secrets"] });
    expect(JSON.stringify(out)).not.toMatch(/Lantern|hidden|Old name/);
    expect(out).toMatchObject({ title: "My own", left: true });
    // The quote is gone already, only the title the app made is left.
    expect(sendableNote({ type: "doc", content: [line("heading", "Notes on Tea")] }, "Notes on Tea", { has: () => true, titles: ["Tea"] })).toMatchObject({ title: "Untitled", left: true });
    expect(sendableNote(doc, "Kept", { has: () => false, titles: [] })).toEqual({ doc, title: "Kept", left: false });
  });

  it("stands quotes aside for a rewrite and puts them back as they were", () => {
    const card = { type: "quoteCard", attrs: { docId: "d", highlightId: "h", color: "mint", text: "As written", note: "my remark", title: "A book" } };
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "teh" }] }, card] };
    const { doc: marked, cards } = markQuotes(doc);
    expect(JSON.stringify(marked)).not.toMatch(/As written|A book|my remark/);
    const back = restoreQuotes("the\n\n⟦quote 1⟧", cards);
    expect(back.whole).toBe(true);
    expect(back.md).toContain("> As written");
    expect(faithful(doc)).toBe(true);
    expect(restoreQuotes("the", cards).whole).toBe(false);
    expect(restoreQuotes("⟦quote 1⟧\n⟦quote 1⟧", cards).whole).toBe(false);
  });

  it("counts blanks at a line's ends, or just inside a mark, as nothing lost", () => {
    const t = (text: string, mark?: string) => ({ type: "text", text, ...(mark ? { marks: [{ type: mark }] } : {}) });
    const p = (...content: object[]) => ({ type: "paragraph", content });
    const holds = (...content: object[]) => faithful({ type: "doc", content } as never);
    expect(holds(p(t("I like reeding. ")), p(t("It is slow.")))).toBe(true);
    expect(holds(p(t("First")), p(t(" Second.")))).toBe(true);
    expect(holds({ type: "bulletList", content: [{ type: "listItem", content: [p(t("one "))] }, { type: "listItem", content: [p(t("two"))] }] })).toBe(true);
    expect(holds(p(t("a "), t("bold ", "bold"), t("b")))).toBe(true);
    expect(holds(p(t("a"), t(" bold", "bold")))).toBe(true);
    expect(holds({ type: "heading", attrs: { level: 2 }, content: [t("Head ")] })).toBe(true);
    // A line break after a blank would still be lost.
    expect(holds(p(t("a "), { type: "hardBreak" }, t("b")))).toBe(false);
  });

  it("clips long material and says so", () => {
    expect(clip("abcdef", 3)).toBe("abc\n\n[…the rest was left out to keep this short]");
    expect(clip(" ab ", 3)).toBe("ab");
  });

  it("reads a suggested title and tags", () => {
    expect(parseTitleTags("Title: **Why sleep matters**\nTags: Sleep, #health, sleep, a very long tag that goes on and on and on forever")).toEqual({ title: "Why sleep matters", tags: ["sleep", "health"] });
    expect(parseTitleTags("nothing useful")).toEqual({ title: "", tags: [] });
  });

  it("lists the quote cards in a note as highlights", () => {
    expect(cardsAsHighlights({ type: "doc", content: [{ type: "quoteCard", attrs: { text: "a", note: "n", title: "T" } }, { type: "paragraph" }] })).toEqual([{ text: "a", note: "n", title: "T" }]);
  });

  it("turns AI errors into plain English; retired helper codes are plain server problems", () => {
    const err = (code: string, message = "") => Object.assign(new Error(message), { code });
    expect(aiProblem(err("waiting-mac"))).toMatchObject({ useOpenAi: false, retry: false });
    expect(aiProblem(err("waiting-mac")).message).not.toMatch(/Mac/);
    expect(aiProblem(err("server"))).toMatchObject({ useOpenAi: false, retry: true });
    expect(aiProblem(err("not-set-up", "AI isn’t set up on this server yet."))).toEqual({ message: "AI isn’t set up on this server yet.", useOpenAi: false, retry: false });
    expect(aiProblem(err("limit")).message).toMatch(/limit/);
    expect(aiProblem(new TypeError("Failed to fetch")).message).toMatch(/problem/);
  });
});

describe("a link in a note and what is kept away from AI", () => {
  it("goes without the name of a kept-away item, and keeps the others", () => {
    const link = (id: string, name: string) => ({ type: "wikiLink", attrs: { kind: "item", id, name } });
    const doc = { type: "doc", content: [{ type: "paragraph", content: [link("secret", "Lantern secrets"), link("x", "Lantern secrets"), link("tea", "Tea")] }] };
    const out = JSON.stringify(sendableNote(doc, "Mine", { has: (id) => id === "secret", titles: ["Lantern secrets"] }).doc);
    expect(out).not.toContain("Lantern");
    expect(out).toContain("Tea");
  });
});

