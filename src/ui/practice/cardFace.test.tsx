// @vitest-environment jsdom
// One card, without a screen around it: what each kind shows before and after, and the buttons to say how it went.
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeCard } from "../../lib/studyRows";
import type { Card } from "../../lib/types";
import { byText, cleanup, click, render, submit, type } from "../test-utils";
import { CardFace, GradeButtons, type FaceProps } from "./CardFace";
import { quizSides } from "./grade";

afterEach(cleanup);
const card = (more: Partial<Card>) => normalizeCard({ id: "c", front: "Q", back: "A", ...more });
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const show = (c: Card, more: Partial<FaceProps> = {}) => render(<CardFace card={c} shown={false} tried={[]} onTry={() => {}} onShow={() => {}} {...more} />);

describe("a question", () => {
  it("keeps its answer to itself until it is shown, then with the sentence it is from", async () => {
    const c = card({ front: "What is it called?", back: "Mind wandering", context: "Researchers call it mind wandering, and it is common." });
    expect(text(await show(c))).toBe("What is it called?");
    cleanup();
    const el = await show(c, { shown: true });
    expect(text(el.querySelector("[data-answer]"))).toBe("Mind wanderingResearchers call it mind wandering, and it is common.");
    cleanup();
    // A sentence that says nothing new isn't said twice.
    expect((await show(card({ back: "Mind wandering", context: "mind wandering" }), { shown: true })).querySelector(".pc-context")).toBeNull();
  });

  it("marks what an AI wrote, already while it asks", async () => {
    expect((await show(card({ source: "ai" }))).querySelector(".ai-by")).not.toBeNull();
    cleanup();
    // The word was picked by the person: only its meaning is the AI's, and that isn't showing yet.
    expect((await show(card({ kind: "word", source: "ai" }))).querySelector(".ai-by")).toBeNull();
    cleanup();
    expect(text((await show(card({ source: "ai" }), { shown: true })).querySelector(".ai-by"))).toMatch(/^Written by AI\./);
    cleanup();
    expect((await show(card({ source: "auto" }), { shown: true })).querySelector(".ai-by")).toBeNull();
  });

  it("speaks the language of the item, so a screen reader and the letters fit", async () => {
    const el = await show(card({ front: "क्या?", back: "शांत" }), { shown: true, lang: "hi" });
    expect([...el.querySelectorAll("[lang]")].map((e) => [e.getAttribute("lang"), text(e)])).toEqual([["hi", "क्या?"], ["hi", "शांत"]]);
  });

  it("takes an answer for a card that has none", async () => {
    const onAnswer = vi.fn(), el = await show(card({ back: "" }), { shown: true, onAnswer });
    expect(text(el.querySelector("label"))).toContain("No answer is written on this flashcard yet.");
    expect((byText(el, "button", "Keep it") as HTMLButtonElement).disabled).toBe(true);
    await type(el.querySelector("textarea"), "  My own words ");
    await submit(el.querySelector("form"));
    expect(onAnswer).toHaveBeenCalledWith("My own words");
    cleanup();
    expect(text(await show(card({ back: "" }), { shown: true }))).toContain("No answer is written on this flashcard yet.");
  });
});

describe("a sentence with gaps", () => {
  const c = card({ kind: "cloze", front: "After {{one}}, {{three}} and seven days.", back: "one, three" });

  it("has a named blank for each gap, and fills them in order", async () => {
    const onTry = vi.fn(), el = await show(c, { onTry }), gaps = el.querySelectorAll<HTMLInputElement>(".pc-gap");
    expect([...gaps].map((g) => g.getAttribute("aria-label"))).toEqual(["Missing words 1", "Missing words 2"]);
    expect(text(el)).toBe("After , and seven days.");
    await type(gaps[1], "three");
    expect(onTry).toHaveBeenCalledWith(["", "three"]);
  });

  it("puts the words back in their sentence, and shows more only when there is more", async () => {
    const el = await show(c, { shown: true });
    expect(text(el.querySelector("[data-ask]"))).toBe("After one, three and seven days.");
    expect([...el.querySelectorAll("[data-ask] mark")].map(text)).toEqual(["one", "three"]);
    expect([el.querySelector(".pc-said"), el.querySelector(".pc-back")]).toEqual([null, null]); // nothing was typed, nothing is judged
    cleanup();
    const more = await show({ ...c, back: "Each answer comes just as it starts to fade." }, { shown: true, tried: ["one", "tree"] });
    expect(text(more.querySelector(".pc-said"))).toBe("Right, but for a letter. You wrote “one, tree”.");
    expect(text(more.querySelector(".pc-back"))).toBe("Each answer comes just as it starts to fade.");
  });

  it("asks a card that lost its gap like any other question", async () => {
    expect((await show(card({ kind: "cloze", front: "No gap here", back: "A" }))).querySelector('[data-kind="plain"]')).not.toBeNull();
  });
});

describe("a word", () => {
  it("stands in its sentence, and can be heard where there is a voice", async () => {
    const onHear = vi.fn(), c = card({ kind: "word", front: "clause", back: "A part of a sentence.", context: "Two clauses are enough." });
    const el = await show(c, { onHear });
    expect(text(el.querySelector(".pc-context mark"))).toBe("clauses");
    await click(el.querySelector('[aria-label="Hear “clause”"]'));
    expect(onHear).toHaveBeenCalledTimes(1);
    cleanup();
    const plain = await show({ ...c, context: "" });
    expect([text(plain.querySelector(".pc-hint")), plain.querySelector(".pc-hear")]).toEqual(["What does it mean?", null]);
  });
});

describe("a question with options", () => {
  const c = card(quizSides({ question: "Which helps?", options: ["Rereading", "Trying", "Underlining"], right: "Trying" }));

  it("shows the answer with the option that was picked, never by colour alone", async () => {
    const onShow = vi.fn(), el = await show(c, { onShow });
    await click(byText(el, "button", "Rereading"));
    expect(onShow).toHaveBeenCalledWith(["Rereading"]);
    cleanup();
    const after = await show(c, { shown: true, tried: ["Rereading"] });
    expect(text(byText(after, "button", "Rereading")!.querySelector("small"))).toBe("Your answer");
    expect(text(byText(after, "button", "Trying")!.querySelector("small"))).toBe("The right one");
    expect(byText(after, "button", "Underlining")!.querySelector("small")).toBeNull();
    expect(text(after.querySelector("[data-answer]"))).toBe("Not this time.The right one: Trying"); // the second part is for screen readers
  });
});

describe("the answer buttons", () => {
  it("say what each one does, with one put forward", async () => {
    const onGrade = vi.fn(), el = await render(<GradeButtons when={(g) => ({ again: "today", hard: "tomorrow", good: "3 days", easy: "7 days" })[g]} main="hard" onGrade={onGrade} />);
    expect([...el.querySelectorAll("button")].map((b) => [text(b.querySelector("b")), text(b.querySelector("small")), b.className])).toEqual([["Again", "today", ""], ["Hard", "tomorrow", "is-main"], ["Good", "3 days", ""], ["Easy", "7 days", ""]]);
    await click(byText(el, "button", "Easy"));
    expect(onGrade).toHaveBeenCalledWith("easy");
    expect(el.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe("How well did you know it?");
  });

  it("are two when Hard, Good and Easy would do the same", async () => {
    const onGrade = vi.fn(), el = await render(<GradeButtons one when={(g) => (g === "again" ? "today" : "tomorrow")} main="hard" onGrade={onGrade} />);
    expect([...el.querySelectorAll("button")].map((b) => [text(b.querySelector("b")), text(b.querySelector("small")), b.getAttribute("aria-keyshortcuts"), b.className])).toEqual([["Again", "today", "1", ""], ["Got it", "tomorrow", "2 3 4", "is-main"]]);
    await click(byText(el, "button", "Got it"));
    expect(onGrade).toHaveBeenCalledWith("good");
  });
});
