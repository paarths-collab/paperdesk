import { describe, expect, it } from "vitest";
import { hardness, level } from "./level";

const EASY = "The dog ran to the park. It saw a red ball on the grass. A girl threw the ball and the dog ran after it. They played all day. Then they went home to eat. The dog was happy and soon fell asleep by the door.";
const ORDINARY = "Attention is often described as a spotlight that brightens a small area and leaves everything else in the dark. When we read, we move that light along the line, and whatever falls outside it is barely processed. This explains why a noisy room can make a simple paragraph feel surprisingly difficult, even for practised readers who normally have no trouble.";
const HARD = "Notwithstanding considerable methodological heterogeneity (see Supplementary Table 3), the meta-analytic estimates consistently demonstrated that interventions incorporating distributed retrieval practice outperformed massed restudy conditions, yielding standardised mean differences between 0.42 and 0.68 across 217 independent comparisons, although publication bias, insufficiently preregistered analyses and unrepresentative undergraduate populations necessarily circumscribe the generalisability of these observations.";

describe("how hard a passage is to read", () => {
  it("tells a children's story, an ordinary article and a research paper apart", () => {
    expect(level(EASY, "en")).toBe("easy");
    expect(level(ORDINARY, "en")).toBe("ordinary");
    expect(level(`${HARD} ${HARD}`, "en")).toBe("effort");
    expect(hardness(EASY)!).toBeLessThan(hardness(ORDINARY)!);
    expect(hardness(ORDINARY)!).toBeLessThan(hardness(`${HARD} ${HARD}`)!);
  });
  it("counts Hindi by its own letters", () => {
    expect(level("राम घर गया। उसने खाना खाया। फिर वह सो गया। सुबह वह उठा और स्कूल गया। वहाँ उसने अपने दोस्तों के साथ खेल खेला। शाम को वह घर आया और पानी पिया। रात को उसने एक कहानी पढ़ी।", "hi")).toBe("easy");
  });
  it("says nothing when it can't be told", () => {
    expect(level("")).toBeNull();
    expect(level("Too short to say anything about.")).toBeNull();
    expect(level("注意力就像一盏聚光灯。它照亮一小块地方，把其余的留在黑暗里。".repeat(10), "zh")).toBeNull();
    expect(level("12 34 56 78 90. ".repeat(40))).toBeNull();
  });
  it("doesn't call a hard text easy", () => {
    const austen = "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.\nHowever little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.\n“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”\nMr. Bennet replied that he had not.\n“But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it.”\nMr. Bennet made no answer.";
    expect(level(austen, "en")).not.toBe("easy");
  });
  it("says nothing of verse, a play, older English or a language of long words", () => {
    expect(level("To be, or not to be, that is the question:\nWhether it is nobler in the mind to suffer\nThe slings and arrows of outrageous fortune,\nOr to take arms against a sea of troubles\nAnd by opposing end them. To die, to sleep,\nNo more; and by a sleep to say we end\nThe heart-ache and the thousand natural shocks", "en")).toBeNull();
    expect(level("Shall I compare thee to a summer's day? Thou art more lovely and more temperate. Rough winds do shake the darling buds of May, and summer's lease hath all too short a date.", "en")).toBeNull();
    expect(level("HAMLET. Good night. I will go to bed now and rest.\nOPHELIA. Good night, my lord. Sleep well and do not fear.\nHAMLET. I will. The day was long and the night is short.\nOPHELIA. Then go. We will talk when the sun is up again.", "en")).toBeNull();
    expect(level("Die Bundesregierung will die Krankenversicherung reformieren. Der Gesundheitsminister stellte am Mittwoch einen Gesetzentwurf vor, der die Beiträge stabil halten soll. Die Opposition kritisierte die Vorschläge als unzureichend. Auch die Krankenkassen äußerten sich zurückhaltend und forderten zusätzliche Verhandlungen.", "de")).toBeNull();
  });
  it("takes a very long text at once", () => {
    const from = performance.now();
    level(`${ORDINARY}\n`.repeat(20_000));
    expect(performance.now() - from).toBeLessThan(1000);
  });
});
