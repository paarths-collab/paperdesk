// @vitest-environment jsdom
// Every card in a list, and the words: finding, changing, removing with Undo, and writing one by hand.
import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("./test-practice")).realDeps());
import { db } from "../../lib/db";
import { daysLater } from "../../lib/recall";
import type { Card } from "../../lib/types";
import { byText, cleanup, click, type } from "../test-utils";
import { quizSides } from "./grade";
import { card, DAY, freshLibrary, key, now, open, put, stored, text, until } from "./test-practice";

beforeEach(freshLibrary);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const button = (el: ParentNode, name: string | RegExp) => byText(el, "button", name) as HTMLButtonElement;
const rows = (el: Element) => [...el.querySelectorAll(".pr-items .pr-q")].map(text);
const count = (el: Element) => text(el.querySelector(".pr-count"));
const row = (el: Element, words: string) => [...el.querySelectorAll<HTMLElement>(".pr-items li")].find((li) => text(li).includes(words))!;
const search = async (el: Element, words: string) => { await type(el.querySelector('input[type="search"]'), words); };
async function pick(el: Element, name: string, value: string) {
  const select = el.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
  select.value = value;
  await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
}
const DOCS = [{ id: "d1", title: "Why we sleep", openedAt: 9 }, { id: "d2", title: "On memory", openedAt: 8 }, { id: "d3", title: "No cards here" }];
const some = (): Card[] => [
  card({ id: "q", docId: "d1", front: "What does sleep do?", back: "It files memories away." }),
  card({ id: "gap", docId: "d2", kind: "cloze", front: "We call it the {{testing effect}}.", back: "", reviews: 3, step: 1, due: daysLater(now(), 3) }),
  card({ id: "w", docId: "d2", kind: "word", front: "clause", back: "A part of a sentence.", context: "Long clauses are hard to hold.", reviews: 5, step: 3, due: daysLater(now(), 1) }),
  card({ id: "quiz", ...quizSides({ question: "Which helps?", options: ["Rereading", "Trying to remember"], right: "Trying to remember" }), source: "ai" }),
  card({ id: "off", front: "An old one?", back: "Yes.", suspended: true }),
];

describe("all cards", () => {
  it("lists them with what is known about each, the newest first", async () => {
    await put(some(), DOCS);
    const el = await open("#/practice?view=all");
    expect(count(el)).toBe("5 flashcards");
    expect(rows(el)).toEqual(["An old one?", "Which helps?", "clause", "We call it the _____.", "What does sleep do?"]);
    expect([...el.querySelectorAll(".pr-meta")].map((p) => [...p.children].map(text))).toEqual([
      ["Not asked for now"], ["New", "ready to practise", "Written by AI"], ["Known", "tomorrow", "On memory"], ["Learning", "in 3 days", "On memory"], ["New", "ready to practise", "Why we sleep"],
    ]);
    expect(text(row(el, "Which helps?").querySelector(".pr-a"))).toBe("Trying to remember");
    expect(text(row(el, "We call it").querySelector(".pr-a"))).toBe("testing effect");
  });

  it("finds cards by any words on them, and by item, kind and stage; the address keeps it", async () => {
    await put(some(), DOCS);
    const el = await open("#/practice?view=all");
    await search(el, "memories SLEEP");
    await until(() => count(el) === "1 of 5 flashcards");
    expect(rows(el)).toEqual(["What does sleep do?"]);
    expect([...el.querySelectorAll(".pr-items mark")].map(text)).toEqual(["sleep", "memories"]);
    await search(el, "nothing like it");
    await until(() => text(el).includes("Nothing found"));
    await click(button(el, "Show all"));
    expect(count(el)).toBe("5 flashcards");
    expect([...el.querySelectorAll('[aria-label="From which item"] option')].map(text)).toEqual(["Every item", "“Why we sleep”", "“On memory”"]);
    await pick(el, "From which item", "d2");
    expect(rows(el)).toEqual(["clause", "We call it the _____."]);
    await pick(el, "Which kind", "cloze");
    expect(rows(el)).toEqual(["We call it the _____."]);
    expect(location.hash).toBe("#/practice?view=all&doc=d2&kind=cloze");
    expect(text(button(el, /^Filter/))).toBe("Filter (2)");
    await pick(el, "How well you know them", "new");
    expect(text(el)).toContain("Nothing found");
    cleanup();
    const again = await open("#/practice?view=all&stage=remembered");
    expect([rows(again), count(again)]).toEqual([["clause"], "1 of 5 flashcards"]);
    await pick(again, "How well you know them", "paused");
    expect(rows(again)).toEqual(["An old one?"]);
  });

  it("shows a hundred at a time, and more when asked", async () => {
    await put(Array.from({ length: 250 }, (_, i) => card({ front: `Number ${i}`, back: "Yes" })));
    const el = await open("#/practice?view=all");
    expect([count(el), rows(el).length]).toEqual(["250 flashcards", 100]);
    await click(button(el, "Show more (150)"));
    await click(button(el, "Show more (50)"));
    expect(rows(el)).toHaveLength(250);
    expect(button(el, /^Show more/)).toBeNull();
    await search(el, "number 24");
    await until(() => count(el) === "13 of 250 flashcards"); // 24, 124, 224 and 240 to 249
  });

  it("changes a card", async () => {
    await put(some(), DOCS);
    const el = await open("#/practice?view=all");
    const pencil = row(el, "What does sleep do?").querySelector<HTMLElement>('[title="Change"]')!;
    pencil.focus();
    await click(pencil);
    expect([...el.querySelectorAll<HTMLTextAreaElement>(".dlg textarea")].map((t) => t.value)).toEqual(["What does sleep do?", "It files memories away."]);
    await type(el.querySelector(".dlg textarea"), "What is sleep for?");
    await click(button(el, "Save"));
    await until(() => rows(el).includes("What is sleep for?"));
    expect(document.activeElement).toBe(pencil);
    expect(await stored("q")).toMatchObject({ front: "What is sleep for?", back: "It files memories away.", docId: "d1", reviews: 0 });
  });

  it("asks before it throws away what was written, and Escape leaves", async () => {
    await put(some());
    const el = await open("#/practice?view=all"), confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click(row(el, "An old one?").querySelector('[title="Change"]'));
    await key("Escape");
    expect([!!el.querySelector(".dlg"), confirm.mock.calls.length]).toEqual([false, 0]);
    await click(row(el, "An old one?").querySelector('[title="Change"]'));
    await type(el.querySelector(".dlg textarea"), "Changed");
    await key("Escape");
    expect(el.querySelector(".dlg")).not.toBeNull();
    confirm.mockReturnValue(true);
    await click(button(el, "Cancel"));
    expect(el.querySelector(".dlg")).toBeNull();
    expect((await stored("off")).front).toBe("An old one?");
  });

  it("removes cards and brings them back one by one", async () => {
    await put(some());
    const el = await open("#/practice?view=all"), remove = (words: string) => click(row(el, words).querySelector("[data-remove]"));
    await remove("clause");
    await until(() => rows(el).length === 4);
    // The focus is on the next row, not on its button: a key held down removes one card and no more.
    expect(document.activeElement).toBe(row(el, "We call it"));
    expect(text(el.querySelector(".note-undo"))).toBe("Flashcard removedUndo");
    await remove("Which helps?");
    await until(() => rows(el).length === 3);
    expect(text(el.querySelector(".note-undo"))).toBe("2 cards removedUndo");
    expect([(await stored("w")).deleted, (await stored("quiz")).deleted]).toEqual([true, true]);
    await click(button(el, "Undo"));
    await until(() => rows(el).length === 4);
    expect(document.activeElement).toBe(row(el, "Which helps?"));
    await key("z", { ctrlKey: true });
    await until(() => rows(el).length === 5);
    expect(el.querySelector(".note-undo")).toBeNull();
    expect((await stored("w")).deleted).toBe(false);
  });

  it("finds the same place again after looking at a passage", async () => {
    await put(Array.from({ length: 250 }, (_, i) => card({ docId: "d1", front: `Number ${i}`, context: i === 100 ? "Sleep files memories." : "" })), [{ id: "d1", title: "Why we sleep", text: "At night. Sleep files memories." }]);
    const el = await open("#/practice?view=all");
    await click(button(el, "Show more"));
    await click(row(el, "Number 100").querySelector("a"));
    await until(() => location.hash.startsWith("#/read/d1"));
    expect(location.hash).toContain("at=10&x=Sleep+files+memories");
    cleanup();
    const again = await open("#/practice?view=all");
    await until(() => document.activeElement === row(again, "Number 100"));
    expect(rows(again)).toHaveLength(200);
    cleanup();
    expect(rows(await open("#/practice?view=all"))).toHaveLength(100); // only once
  });

  it("says what to do when there are none", async () => {
    const el = await open("#/practice?view=all");
    expect(text(el.querySelector(".empty"))).toContain("No flashcards yet");
    expect(el.querySelector(".pr-find")).toBeNull();
    cleanup();
    expect(text((await open("#/practice?view=words")).querySelector(".empty"))).toContain("Look up a word while you read");
  });
});

describe("the words", () => {
  it("stand from A to Z with their meaning and sentence", async () => {
    await put([...some(), card({ kind: "word", front: "Skerry", back: "", context: "The lamp at Skerry Point." }), card({ kind: "word", front: "ablation", back: "Wearing away." })], DOCS);
    const el = await open("#/practice?view=words");
    expect(rows(el)).toEqual(["ablation", "clause", "Skerry"]);
    expect([...row(el, "clause").querySelectorAll("p")].map(text).slice(0, 3)).toEqual(["clause", "A part of a sentence.", "Long clauses are hard to hold."]);
    expect(text(row(el, "clause").querySelector(".pr-c b"))).toBe("clauses");
    expect(text(row(el, "Skerry"))).toContain("No meaning yet");
    expect(el.querySelector('[aria-label="Which kind"]')).toBeNull();
    expect([...el.querySelectorAll(".pr-tabs a")].map((a) => a.getAttribute("aria-current"))).toEqual([null, "page"]);
  });
});

describe("writing a card", () => {
  const saved = async () => (await db().cards.toArray()).at(0)!;
  const field = (el: Element, i: number) => el.querySelectorAll<HTMLTextAreaElement>(".dlg-body textarea")[i];

  it("takes a question for an item, and asks it tomorrow", async () => {
    await put([], DOCS);
    const el = await open("#/practice?view=all");
    await click(button(el, "Add a flashcard"));
    expect(document.activeElement).toBe(field(el, 0));
    await click(button(el, "Save"));
    expect(text(el.querySelector('[role="alert"]'))).toBe("Write the question first.");
    expect(document.activeElement).toBe(field(el, 0));
    await type(field(el, 0), "What does sleep do?");
    await click(button(el, "Save"));
    expect(text(el.querySelector('[role="alert"]'))).toBe("Write the answer as well.");
    await type(field(el, 1), "It files memories away.");
    const goes = el.querySelector<HTMLSelectElement>(".dlg select")!;
    expect([...goes.options].map(text)).toEqual(["No item", "Why we sleep", "On memory", "No cards here"]);
    goes.value = "d1";
    await act(async () => { goes.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(button(el, "Save"));
    await until(() => rows(el).length === 1);
    expect(await saved()).toMatchObject({ kind: "basic", front: "What does sleep do?", back: "It files memories away.", docId: "d1", source: "me", step: 0, due: daysLater(now(), 1) });
    expect(text(el)).toContain("Saved. It comes tomorrow for the first time.");
  });

  it("hides words by tapping them", async () => {
    const el = await open("#/practice?view=all");
    await click(button(el, "Add a flashcard"));
    await click(button(el, "Missing word"));
    await type(field(el, 0), "We call this the testing effect.");
    await click(button(el, "Save"));
    expect(text(el.querySelector('[role="alert"]'))).toBe("Tap at least one word to hide.");
    const words = el.querySelector(".pr-words")!;
    await click(button(words, "testing")); await click(button(words, "effect"));
    expect(button(words, "testing").getAttribute("aria-pressed")).toBe("true");
    await click(button(el, "Save"));
    await until(() => rows(el).length === 1);
    expect(await saved()).toMatchObject({ kind: "cloze", front: "We call this the {{testing effect}}.", back: "testing effect" });
  });

  it("keeps a word without a meaning for later", async () => {
    const el = await open("#/practice?view=words");
    await click(button(el, "Add a word"));
    await type(el.querySelector(".dlg input"), "skerry");
    await click(button(el, "Save"));
    await until(() => rows(el).length === 1);
    expect(await saved()).toMatchObject({ kind: "word", front: "skerry", back: "" });
  });
});

describe("how it is going", () => {
  it("stays closed, and says it in words with a bar for each week", async () => {
    const at = now() - 60_000, h = (days: number, grade: "good" | "again") => ({ at: at - days * DAY, grade });
    await put([card({ step: 3, reviews: 3, history: [h(20, "good"), h(8, "good"), h(0, "good")] }), card({ step: -1, reviews: 1, history: [h(0, "again")] }), card()]);
    const el = await open(), box = byText(el, "details", "How it’s going") as HTMLDetailsElement;
    expect(box.open).toBe(false);
    expect([...box.querySelectorAll(":scope > p")].map(text)).toEqual(["You know 1 flashcard, are learning 1, and 1 is new.", "In the last month you remembered about 8 in 10. What slips away comes back sooner."]);
    const weeks = [...box.querySelectorAll(".pr-weeks li")];
    expect(weeks).toHaveLength(5);
    expect(text(weeks[4])).toBe("1 of 2This week");
    expect(weeks[4].querySelector<HTMLElement>("i > i")!.style.height).toBe("50%");
    expect(text(el)).not.toMatch(/streak/i);
  });
});

it("tells the cards of a Hindi item in Hindi", async () => {
  await put([card({ id: "h", docId: "hi", front: "आदत कैसे बनती है?", back: "धीरे धीरे" })], [{ id: "hi", title: "सुबह की सैर", lang: "hi" }]);
  const el = await open("#/practice?view=all");
  await until(() => !!el.querySelector(".pr-q"));
  expect([...el.querySelectorAll(".pr-q, .pr-a, .pr-meta a")].map((e) => e.getAttribute("lang"))).toEqual(["hi", "hi", "hi"]);
});
