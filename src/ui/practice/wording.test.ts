// The sentences of the Practice screen, how it is going, and finding cards: plain functions.
import { describe, expect, it, vi } from "vitest";
import { daysLater } from "../../lib/recall";
import { searchWords } from "../../lib/search";
import { normalizeCard } from "../../lib/studyRows";
import type { Card, Grade } from "../../lib/types";
import { rememberedLine, stagesLine, weeks } from "./going";
import { quizSides } from "./grade";
import { filtered, rowsOf, stageOf } from "./list";
import { langFor, spoken } from "./speak";
import { cardsText, doneLine, fromLine, inDays, named, nextLine, nextShort, onlyLine, whenText } from "./wording";

const now = new Date(2026, 2, 11, 12).getTime(), DAY = 86_400_000; // a Wednesday
const card = (more: Partial<Card> = {}) => normalizeCard({ id: "c", front: "Q", back: "A", due: now, created: 1, ...more });
const history = (...h: [days: number, grade: Grade][]) => h.map(([d, grade]) => ({ at: now - d * DAY, grade }));

describe("the sentences", () => {
  it("speaks of one and of many", () => {
    expect([1, 2, 1200].map(cardsText)).toEqual(["1 flashcard", "2 flashcards", `${(1200).toLocaleString()} flashcards`]);
    expect([0, 1, 2, 30].map(inDays)).toEqual(["later today", "tomorrow", "in 2 days", "in 30 days"]);
    expect(nextLine({ days: 1, count: 1 })).toBe("The next one comes tomorrow.");
    expect(nextLine({ days: 3, count: 6 })).toBe("The next 6 come in 3 days.");
    expect([nextShort({ days: 1, count: 1 }), nextShort({ days: 0, count: 6 })]).toEqual(["next one tomorrow", "next 6 later today"]);
    expect([card(), card({ due: now + 1 }), card({ due: daysLater(now, 1) }), card({ suspended: true })].map((c) => whenText(c, now))).toEqual(["ready to practise", "later today", "tomorrow", "not asked for now"]);
  });

  it("says how it went without a telling-off", () => {
    const line = (asked: number, right: number) => doneLine({ asked, right });
    expect([line(7, 5), line(7, 7), line(1, 1)]).toEqual(["7 flashcards, 5 remembered.", "7 flashcards, all remembered.", "1 flashcard, remembered."]);
    expect([line(3, 0), line(1, 0)]).toEqual(["3 flashcards. They come back soon, and get easier each time.", "1 flashcard. It comes back soon."]);
  });

  it("tells what the cards are from", () => {
    const items = { a: { title: "Why we sleep" }, b: { title: "On memory" }, c: { title: "" } };
    const from = (...cards: Partial<Card>[]) => fromLine(cards.map(card), items).replace(/\u00a0/g, " ");
    expect(from({ docId: "a" }, { docId: "a" })).toBe("From “Why we sleep”.");
    expect(from({ docId: "a" }, { docId: "b" }, { docId: "b" })).toBe("From “On memory” and “Why we sleep”.");
    expect(from({ docId: "a" }, {})).toBe("From “Why we sleep” and your own.");
    expect(from({ docId: "a" }, { docId: "b" }, { docId: "c" }, {})).toBe("From “Why we sleep” and 3 more.");
    expect(from({ docId: "c" })).toBe("From “Untitled”.");
    expect(from({}, { kind: "word" })).toBe("Written by you. One is a word.");
    expect(from({ docId: "a", kind: "word" }, { docId: "a", kind: "word" })).toBe("From “Why we sleep”. All words.");
    expect(from({ docId: "a" }, { docId: "a", kind: "word" }, { kind: "word", docId: "a" })).toBe("From “Why we sleep”. 2 are words.");
    // An item that isn't here is not talked about.
    expect(from({ docId: "gone" })).toBe("");
    expect(from({ docId: "gone", kind: "word" })).toBe("It’s a word.");
    expect(onlyLine({ docId: "a" }, items)).toBe("Only from “Why we sleep”.");
    expect(onlyLine({ only: "words" }, items)).toBe("Only words.");
  });

  it("shortens a long title between two words", () => {
    expect(named("Why your attention wanders, and how to bring it back", 30)).toBe("“Why your attention wanders…”");
    expect(named("Donaudampfschifffahrtsgesellschaftskapitän", 10)).toBe("“Donaudampf…”");
    expect(named("Short", 5)).toBe("“Short”");
  });
});

describe("how it is going", () => {
  it("counts the answers of five weeks, each from Monday to Sunday", () => {
    // 11 March 2026 is a Wednesday: this week began two days ago.
    const cards = [card({ history: history([40, "good"], [16, "again"], [9, "good"], [3, "good"], [2, "again"], [0, "good"]) }), card({ history: history([1, "easy"]) })];
    const w = weeks(cards, now);
    expect(w.map((x) => new Date(x.start).getDay())).toEqual([1, 1, 1, 1, 1]);
    expect(w.map((x) => [x.right, x.asked])).toEqual([[0, 0], [0, 0], [0, 1], [2, 2], [2, 3]]);
  });

  it("puts it in a sentence", () => {
    const known = card({ step: 3, reviews: 4 }), learning = card({ step: 1, reviews: 1 }), fresh = card();
    expect(stagesLine([known, known, learning, fresh])).toBe("You know 2 flashcards, are learning 1, and 1 is new.");
    expect(stagesLine([known])).toBe("You know 1 flashcard.");
    expect(stagesLine([learning, learning, fresh, fresh])).toBe("You are learning 2 flashcards and 2 are new.");
    expect([stagesLine([fresh]), stagesLine([fresh, fresh])]).toEqual(["Your flashcard is still new.", "Your 2 flashcards are still new."]);
    const line = (...g: Grade[]) => rememberedLine([card({ history: history(...g.map((x, i): [number, Grade] => [i, x])) })], now);
    expect(line("good", "good", "again", "hard")).toBe("In the last month you remembered about 8 in 10. What slips away comes back sooner.");
    expect(line("good", "easy")).toBe("In the last month you remembered everything.");
    expect(line("again")).toBe("In the last month you remembered very little so far. What slips away comes back sooner.");
    expect(rememberedLine([card({ history: history([45, "good"]) })], now)).toBe("Nothing was asked in the last month. Your flashcards are still here.");
  });
});

describe("finding cards", () => {
  const items = { a: { title: "Café life" } };
  const cards = [
    card({ id: "1", front: "What is a clause?", created: 1 }), card({ id: "2", kind: "word", front: "zebra", docId: "a", created: 2, reviews: 1, step: 0 }),
    card({ id: "3", kind: "word", front: "Éclair", context: "An éclair, please.", created: 3, suspended: true }), card({ id: "4", ...quizSides({ question: "Which?", options: ["One", "Two"], right: "Two" }), created: 4 }),
  ];
  const all = rowsOf({ cards, items }, false), find = (q: string, f = {}) => filtered(all, { docId: "", kind: "", stage: "", ...f }, searchWords(q)).map((r) => r.card.id);

  it("looks at both sides, the sentence and the item, whatever the capitals and accents", () => {
    expect(all.map((r) => r.card.id)).toEqual(["4", "3", "2", "1"]);
    expect([find("CLAUSE"), find("eclair please"), find("cafe"), find("two which"), find("clause zebra")]).toEqual([["1"], ["3"], ["2"], ["4"], []]);
    expect([find("", { kind: "word" }), find("", { stage: "learning" }), find("", { stage: "paused" }), find("", { docId: "a" })]).toEqual([["3", "2"], ["2"], ["3"], ["2"]]);
    expect(cards.map(stageOf)).toEqual(["new", "learning", "paused", "new"]);
  });

  it("puts the words in the order of the alphabet, accents or not", () => {
    expect(rowsOf({ cards: [...cards, card({ id: "5", kind: "word", front: "eagle" })], items }, true).map((r) => r.ask)).toEqual(["eagle", "Éclair", "zebra"]);
  });
});

describe("what is said aloud", () => {
  it("is the side that shows, with a pause where words are missing", () => {
    expect(spoken(card({ front: "Why?", back: "Because." }), false)).toEqual(["Why?"]);
    expect(spoken(card({ front: "Why?", back: "Because." }), true)).toEqual(["Because."]);
    const gap = card({ kind: "cloze", front: "Call it the {{testing effect}}, please.", back: "testing effect" });
    expect(spoken(gap, false)).toEqual(["Call it the", ", please."]);
    expect(spoken(gap, true)).toEqual(["Call it the testing effect, please."]);
    expect(spoken(card({ ...gap, back: "It was named in 1909." }), true)).toEqual(["Call it the testing effect, please.", "It was named in 1909."]);
    const word = card({ kind: "word", front: "clause", back: "A part of a sentence.", context: "Two clauses." });
    expect([spoken(word, false), spoken(word, true)]).toEqual([["clause", "Two clauses."], ["clause", "A part of a sentence."]]);
    const quiz = card(quizSides({ question: "Which?", options: ["All of these", "Two"], right: "Two", why: "It says so." }));
    expect([spoken(quiz, false), spoken(quiz, true)]).toEqual([["Which?", "All of these", "Two"], ["Two", "It says so."]]);
  });

  it("is spoken in the item’s language, or the one the letters belong to", () => {
    vi.stubGlobal("navigator", { language: "en-GB" });
    expect([langFor("शांत"), langFor("शांत", "mr"), langFor("calme"), langFor("مرحبا"), langFor("カタカナ")]).toEqual(["hi", "mr", "en-GB", "ar", "ja"]);
    vi.unstubAllGlobals();
  });
});
