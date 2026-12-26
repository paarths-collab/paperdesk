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
  it("takes a very long text at once", () => {
    const from = performance.now();
    level(`${ORDINARY}\n`.repeat(20_000));
    expect(performance.now() - from).toBeLessThan(1000);
  });
});
