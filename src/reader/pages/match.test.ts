import { describe, expect, it } from "vitest";
import { findIn, pageOf, squash } from "./match";

describe("finding the same words in the page and in the text", () => {
  const text = "The gardener kept a small note-\nbook. He wrote in it every day. The gardener kept it dry.";
  it("looks past spaces, line ends and hyphens", () => {
    const at = findIn(squash(text), "small notebook. He wrote")!;
    expect(text.slice(...at)).toBe("small note-\nbook. He wrote");
  });
  it("takes the place nearest the guess", () => {
    expect(findIn(squash(text), "The gardener kept", 80)![0]).toBe(text.lastIndexOf("The gardener"));
    expect(findIn(squash(text), "The gardener kept", 0)![0]).toBe(0);
  });
  it("keeps Hindi vowel signs", () => {
    expect(findIn(squash("कितना मनोहर है"), "मनोहर")).not.toBeNull();
  });
  it("finds the page outwards from a guess", async () => {
    const pages = ["alpha beta gamma delta", "epsilon zeta eta theta", "iota kappa lambda mu"];
    expect(await pageOf("kappa lambda mu", 3, 1, async (n) => pages[n - 1])).toBe(3);
  });
});
