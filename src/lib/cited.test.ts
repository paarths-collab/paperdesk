import { describe, expect, it } from "vitest";
import { closest, MARKS, numbered, passagesUsed, placeMarks, pointsTo, statementAt, withNotes, withoutMarks } from "./cited";

/** The marks as {2}, counted from 1, so that they can be read. */
const seen = (answer: string, count = 9, done = true) => placeMarks(answer, count, done).replace(MARKS, (m) => `{${pointsTo(m).map((p) => p + 1).join(",")}}`);

describe("the passages as they are sent", () => {
  it("numbers them, names where they are from, and takes the brackets off marks that stand in the text", () => {
    expect(numbered([{ text: " Rest helps. \n", title: "Deep\n Work" }, { text: "As [p1] says, [12] and [see p. 4] agree." }]))
      .toBe("[p1] (Deep Work)\nRest helps.\n\n[p2]\nAs p1 says, [12] and [see p. 4] agree.");
  });
});

describe("marks in an answer", () => {
  it("finds them in every form the AI writes, next to the words they belong to", () => {
    expect(seen("Rest helps [p3]. Walks too [p1][p4].")).toBe("Rest helps{3}. Walks too{1,4}.");
    expect(seen("Rest helps. [p3]")).toBe("Rest helps.{3}");
    expect(seen("One [p1, p2], two [p1-p3], three [P 2; 4], four 【p5】, five [p2](#p2), six [p1 and p6].")).toBe("One{1,2}, two{1,2,3}, three{2,4}, four{5}, five{2}, six{1,6}.");
    expect(seen("आराम ज़रूरी है [p2 और p3]।")).toBe("आराम ज़रूरी है{2,3}।");
  });

  it("leaves everything else in brackets alone: years, notes of the text, links, page numbers", () => {
    for (const s of ["As he says [1998].", "See note [12].", "A [link](https://a.example/p3) here.", "[sic]", "(p. 3)", "[page 3]", "a[0] = p[1]", "[p3 of the book]"]) expect(seen(s)).toBe(s);
  });

  it("drops marks for passages that weren't sent", () => {
    expect(seen("Rest helps [p7]. So do walks [p2][p12].", 5)).toBe("Rest helps. So do walks{2}.");
    expect(seen("Everything [p1-p90].", 9)).toBe("Everything.");
    expect(withoutMarks("Rest **helps [p1]** [p2, p3].")).toBe("Rest **helps**.");
  });

  it("hides a mark that is still being written, at any point of it", () => {
    const answer = "Rest helps [p1, p12]. And [this] stays.";
    const steps = [...answer].map((_, i) => seen(answer.slice(0, i + 1), 12, false));
    expect(steps.filter((s) => /p\d|\[p/.test(s))).toEqual([]);
    expect(steps.at(-1)).toBe("Rest helps{1,12}. And [this] stays.");
    expect(steps).toContain("Rest helps");
    // Cut short: half a mark isn't shown, a lone bracket is what it is.
    expect(seen("Rest helps [p1")).toBe("Rest helps");
    expect(seen("Rest helps [")).toBe("Rest helps [");
  });

  it("knows which passages an answer rests on, in the order it comes to them", () => {
    expect(passagesUsed("B [p3]. A [p1][p3]. C [p2]. D [p44].", 4)).toEqual([2, 0, 1]);
    expect(passagesUsed("Nothing.", 4)).toEqual([]);
  });

  it("becomes notes for the notepad, numbered in the order they come up", () => {
    const md = withNotes("Rest helps [p3]. Walks too [p1][p3].", 3, (p, n) => `[${n}] from passage ${p + 1}`);
    expect(md).toBe("Rest helps [1]. Walks too [2][1].\n\n[1] from passage 3\n\n[2] from passage 1");
    expect(withNotes("Nothing here.", 3, () => "x")).toBe("Nothing here.");
  });
});

describe("the sentence a statement rests on", () => {
  const passage = "Attention is a limited thing. In one study, people who took a walk among trees remembered 20 percent more words. Nobody knows quite why. Some say that trees ask nothing of us.";
  const said = (statement: string) => { const p = closest(passage, statement); return p && passage.slice(...p); };

  it("is the one with most in common, in any form of the words", () => {
    expect(said("Walking among trees helped people to remember a fifth more words.")).toBe("In one study, people who took a walk among trees remembered 20 percent more words.");
    expect(said("Attention has limits.")).toBe("Attention is a limited thing.");
    expect(said("It may be that a tree asks nothing.")).toBe("Some say that trees ask nothing of us.");
  });

  it("is nothing when they have nothing in common", () => {
    expect(said("आराम करने से याद रहता है")).toBeNull();
    expect(said("")).toBeNull();
    expect(closest("", "Rest helps.")).toBeNull();
  });

  it("belongs to the sentence before the mark", () => {
    const line = placeMarks("Sleep matters. **Rest helps** [p1]. Walks too.", 2);
    expect(statementAt(line, line.search(MARKS))).toBe("Rest helps");
    const after = placeMarks("Sleep matters. Rest helps. [p1]", 2);
    expect(statementAt(after, after.search(MARKS))).toBe("Rest helps.");
  });
});
