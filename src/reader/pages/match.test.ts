import { describe, expect, it } from "vitest";
import { findIn, pageOf, spanIn, squash } from "./match";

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

describe("a long selection on a page", () => {
  const middle = "and the river ran on past the mill where nobody had worked for years ".repeat(3);
  const text = `Before. The gardener kept a small notebook by the back door ${middle}until the last leaf had fallen. After.`;
  const words = text.slice(8, text.indexOf(" After."));
  it("is found to its end, also when a running head stands in the middle of it on the page", () => {
    const at = spanIn(squash(text), words.replace("where nobody", "CHAPTER TWO 17 where nobody"))!;
    expect(text.slice(...at.at)).toBe(words.slice(0, -1));
    expect(at.whole).toBe(true);
  });
  it("says when only the beginning is in the text", () => {
    const at = spanIn(squash(text), `${words.slice(0, 90)} and then words that stand in no other place, none of them, at the end of it all`)!;
    expect(at.whole).toBe(false);
    expect(text.slice(...at.at).startsWith("The gardener")).toBe(true);
  });
});
