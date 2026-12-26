// Writing and changing cards: what stands in the fields, and what is saved.
import { describe, expect, it } from "vitest";
import { normalizeCard } from "../../lib/studyRows";
import type { Card } from "../../lib/types";
import { cardOf, differs, draftOf } from "./draft";
import { quizSides } from "./grade";
import { retyped, toggled } from "./hiding";

const card = (over: Partial<Card>) => normalizeCard({ id: "c1", kind: "basic", front: "Why?", back: "Because.", docId: "essay", ...over });
const saved = (r: ReturnType<typeof cardOf>) => { if ("missing" in r) throw new Error(r.missing); return r.card; };

describe("a card in fields", () => {
  it("comes out as it went in", () => {
    const quiz = quizSides({ question: "Which one?", options: ["Rereading", "Trying first", "Neither of these"], right: "Trying first", why: "Reaching for it." });
    const all = [card({ context: "The sentence." }), card({ kind: "cloze", front: "It is {{one}}.", back: "one" }), card({ kind: "cloze", front: "It is {{one}}.", back: "One, not two." }), card({ kind: "word", front: "clause", back: "", context: "Several clauses." }), card(quiz)];
    for (const c of all) {
      expect(saved(cardOf(draftOf(c), c))).toEqual({ front: c.front, back: c.back, context: c.context, suspended: false });
      expect(differs(draftOf(c), draftOf(c))).toBe(false);
    }
  });

  it("changes a gap card's answer along with its gap", () => {
    const c = card({ kind: "cloze", front: "Reading {{changes}} the brain.", back: "changes" }), d = draftOf(c);
    expect(d.form).toBe("cloze");
    const next = { ...d, hiding: toggled(toggled(d.hiding, 1), 3) };
    expect(differs(next, d)).toBe(true);
    expect(saved(cardOf(next, c))).toMatchObject({ front: "Reading changes the {{brain}}.", back: "brain" });
    expect(cardOf({ ...d, hiding: toggled(d.hiding, 1) }, c)).toEqual({ missing: "Tap at least one word to hide.", at: "hiding" });
    expect(cardOf({ ...d, hiding: retyped(d.hiding, " ") }, c)).toMatchObject({ at: "hiding" });
    // Words of one's own on the answer side stay.
    const own = card({ kind: "cloze", front: "It is {{one}}.", back: "One, not two." });
    expect(draftOf(own).more).toBe("One, not two.");
  });

  it("keeps the right answer of a quiz question in its place", () => {
    const c = card(quizSides({ question: "Which?", options: ["A", "B", "All of these"], right: "All of these" })), d = draftOf(c);
    expect(d).toMatchObject({ front: "Which?", back: "All of these", others: "A\nB", why: "" });
    expect(saved(cardOf({ ...d, others: "- A\n\nC \nD", why: "Both hold." }, c))).toMatchObject({ front: "Which?\n- A\n- C\n- All of these\n- D", back: "All of these\nBoth hold." });
    expect(cardOf({ ...d, others: " \nAll of these" }, c)).toMatchObject({ at: "others" });
  });

  it("asks for what is missing, but lets a word wait for its meaning", () => {
    const d = draftOf();
    expect(cardOf(d)).toMatchObject({ at: "front" });
    expect(cardOf({ ...d, front: "Why?" })).toEqual({ missing: "Write the answer as well.", at: "back" });
    expect(cardOf({ ...d, form: "word", front: " " })).toEqual({ missing: "Write the word first.", at: "front" });
    expect(cardOf({ ...d, form: "word", front: " clause " })).toEqual({ card: { kind: "word", front: "clause", back: "", context: "", docId: "", source: "me" } });
    expect(saved(cardOf({ ...draftOf(undefined, "essay"), front: "Why?", back: "So." }))).toMatchObject({ kind: "basic", docId: "essay" });
  });

  it("knows whose words they are", () => {
    const auto = card({ source: "auto" }), ai = card({ source: "ai" });
    expect(saved(cardOf({ ...draftOf(auto), back: "So that it stays." }, auto)).source).toBe("me");
    expect(saved(cardOf({ ...draftOf(auto), paused: true }, auto))).toEqual({ front: "Why?", back: "Because.", context: "", suspended: true });
    expect(saved(cardOf({ ...draftOf(ai), back: "So that it stays." }, ai)).source).toBeUndefined();
  });

  it("changes a card that lost its gap or its options like a plain question", () => {
    const c = card({ kind: "cloze", front: "No gap here", back: "gap" });
    expect(draftOf(c).form).toBe("basic");
    expect(saved(cardOf(draftOf(c), c))).toMatchObject({ front: "No gap here", back: "gap" });
    expect(draftOf(card({ kind: "quiz", front: "Open?", back: "Yes" })).form).toBe("basic");
  });
});
