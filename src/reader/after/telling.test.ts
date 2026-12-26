import { describe, expect, it } from "vitest";
import { gapQuestion } from "../../lib/gist";
import { tellingGap } from "./telling";

const left = (sentence: string, about = "") => tellingGap(sentence, about, "en")?.back.replace(/[.,;]$/, "");

describe("the words a card asks for", () => {
  it("asks for what is being explained, or for the name something is given", () => {
    expect(left("Photosynthesis is the process by which green plants turn sunlight into chemical energy.")).toBe("Photosynthesis");
    expect(left("A black hole is a region of space where gravity is so strong that nothing can escape.")).toBe("black hole");
    expect(left("Plants breathe through tiny openings in their leaves called stomata.")).toBe("stomata");
    expect(left("The boat brought flour, oil and a boy called Finn who asked too many questions.")).toBe("Finn");
    expect(left("Researchers who study reading call the experience mind wandering, and they find it in a third of all minutes.")).toBe("mind wandering");
    expect(left("This technique is known as spaced repetition.")).toBe("spaced repetition");
  });
  it("prefers the thing a phrase is about to the plain verbs around it", () => {
    expect(left("Attention works like a spotlight.")).toBe("spotlight");
    expect(left("Testing yourself is the strongest of these habits.")).toBe("strongest");
    expect(left("Everyone loses the thread now and then.")).toBe("thread");
    expect(left("Inflation reduces the value of money over time.")).toBe("money");
    expect(left("“Who turned it out?” he asked, and nobody in the kitchen answered.")).toBe("kitchen");
    expect(left("They called the doctor at once.")).toBe("doctor");
  });
  it("keeps names and terms whole, and follows what the text keeps talking about", () => {
    expect(left("In the end the prize went to Marie Curie for her work.")).toBe("Marie Curie");
    expect(left("A long sentence with several clauses fills the working memory quickly.", "Working memory is small. The working memory of a tired reader is smaller.")).toBe("working memory");
    expect(left("When the light moves away from the page, reading carries on.", "The page is long. A page holds much. Turn the page.")).toBe("page");
  });
  it("asks for figures, but not for the number of a page or the year of a reference", () => {
    expect(left("The brain uses about 20 per cent of the body’s energy.")).toBe("20 per cent");
    expect(left("In 1928, Alexander Fleming noticed that a mould had killed the bacteria.")).toBe("1928");
    expect(left("Testing improves long-term retention more than rereading does (Roediger & Karpicke, 2006).")).toBe("rereading");
    expect(left("As Figure 3 shows, the group that slept remembered more words.")).toBe("words");
  });
  it("never gives the answer away, and never begins with a blank that gives no hold", () => {
    expect(left("A wandering mind is an ordinary mind.")).not.toBe("mind");
    expect(tellingGap("Attention moves on when nobody holds it here.", "attention attention", "en")?.front.startsWith("{{")).toBe(false);
  });
  it("leaves other languages and sentences with nothing in them to the plain rule", () => {
    const hindi = ["हर दिन थोड़ा पढ़ने से मन शांत रहता है।", "पढ़ने की आदत। पढ़ने का समय।", "hi"] as const;
    expect(tellingGap(...hindi)).toEqual(gapQuestion(...hindi));
    expect(tellingGap("It was so.", "", "en")).toBeNull();
    expect(tellingGap("And so it was, as it is.", "", "en")).toBeNull();
    // French in an item that says it is English still gets a gap.
    expect(tellingGap("La mémoire de travail ne retient que quelques idées.", "", "en")?.front).toMatch(/\{\{.+\}\}/);
  });
});
