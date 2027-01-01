// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Highlight } from "../../lib/types";
import { countWords, create, type KitApi } from "../kit";
import type { Reader } from "../reader";
import { installDomStubs } from "../test-env";
import { DOC, selectWords } from "../test-reader";
import { choicesFor, marksIn, soFar, spotNow, type Part } from "./part";
import { mark, TEXT } from "./test-check";

let api: KitApi;
type Eyes = Pick<Reader, "api" | "attention" | "doc">;
/** The reader with its eyes on these words. */
function eyes(html: string, at: string | null, o: { done?: boolean; marks?: Highlight[]; steady?: string; ms?: number } = {}): Eyes {
  installDomStubs();
  document.body.innerHTML = `<div><article>${html}</article></div>`;
  api = create({ root: document.querySelector("article")!, docId: "d", highlights: o.marks ?? [] });
  const place = (words?: string | null) => (words ? api.text().indexOf(words) : null);
  return { api, doc: { ...DOC, done: !!o.done }, attention: { exact: () => place(at), steady: () => place(o.steady), read: { ms: o.ms ?? 0, words: 0 }, heard: { ms: 0, words: 0 } } as unknown as Reader["attention"] };
}
const parts = (r: Eyes): Part[] => choicesFor(r, spotNow(r)).map((c) => c.make());
const names = (r: Eyes) => parts(r).map((p) => p.name);
afterEach(() => { api.destroy(); document.body.innerHTML = ""; vi.restoreAllMocks(); });

const sentence = "It goes on for a while with ordinary words. ";
const long = (about: string, n: number) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i} ${about}. ${sentence.repeat(6)}</p>`).join("");

describe("what a check is about", () => {
  it("is this section up to here, with nothing from further on", () => {
    const [here, all] = parts(eyes(TEXT, "Working memory"));
    expect(here).toMatchObject({ kind: "here", name: "“What attention does”", title: "What attention does" });
    expect(here.text).toMatch(/^What attention does\nAttention works .*understanding stops\.\nWorking memory .*is finished\.\n$/);
    expect(all).toMatchObject({ kind: "all", name: "Everything so far", title: "" });
    expect(all.text).toContain("Everyone loses the thread");
    expect(all.text).not.toMatch(/Testing|patience/);
  });
  it("is the section before when this one has only just begun, and several short ones together", () => {
    expect(names(eyes(TEXT, "Testing yourself"))[0]).toBe("“What attention does”");
    api.destroy();
    // A short one that is over is part of it.
    const [last] = parts(eyes(TEXT, "The secret at the end"));
    expect(last.name).toBe("What you just read");
    expect(last.text).toMatch(/^What helps\n[^]*\nThe secret\n.*patience before they get here\.\n$/);
    api.destroy();
    const short = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<h2>Part ${i}</h2><p>This is a very short part, and it is number ${i} of all.</p>`).join("");
    const [here] = parts(eyes(short, "number 8"));
    expect(here).toMatchObject({ name: "What you just read", title: "" });
    expect(countWords(here.text)).toBeGreaterThanOrEqual(60);
    expect(here.text).toContain("number 5");
    expect(here.text).not.toContain("number 1 ");
  });
  it("is the last pages of a long section, and has no heading in an item without any", () => {
    const [here] = parts(eyes(`<h2>The storm</h2>${long("about the storm", 40)}`, "Paragraph 39"));
    expect(here.name).toBe("The last pages of “The storm”");
    expect(countWords(here.text)).toBeLessThan(900);
    expect(here.text).toMatch(/^Paragraph \d+ about the storm\./);
    api.destroy();
    expect(names(eyes(long("about nothing", 4), "Paragraph 1"))).toEqual(["What you just read"]); // the same as everything so far
  });
  it("goes up to the last words at the bottom of the page", () => {
    const r = eyes(TEXT, null, { ms: 60_000 });
    api.progress = 1;
    const [here] = parts(r);
    expect(here.text).toContain("patience");
    expect(here.end).toBe(api.text().trimEnd().length);
    api.destroy();
    // All of it is on one screen: nothing moves, and nothing further on could be given away.
    const short = eyes("<p>Good tea takes about four minutes.</p><p>Drink it away from the screen, and without any hurry.</p>", null);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(window.innerHeight);
    expect(spotNow(short).fresh).toBe(false);
    expect(parts(short)[0].text).toBe("Good tea takes about four minutes.\nDrink it away from the screen, and without any hurry.\n");
  });
  it("is all of a finished item, first when it was only just opened again", () => {
    expect(names(eyes(TEXT, "Spacing helps", { done: true }))).toEqual(["“What helps”", "All of it"]);
    api.destroy();
    const r = eyes(TEXT, "Everyone loses", { done: true });
    expect(spotNow(r).fresh).toBe(true);
    expect(parts(r)[0]).toMatchObject({ kind: "all", name: "All of it" });
    expect(parts(r)[0].text).toContain("patience");
  });
  it("can be the words someone selected, when there are enough of them", () => {
    const r = eyes(TEXT, "Spacing helps");
    selectWords(document.body, "It holds only a few ideas at once, perhaps four");
    expect(parts(r)[0]).toMatchObject({ kind: "picked", name: "The words you selected", title: "What attention does", text: "It holds only a few ideas at once, perhaps four\n" });
    selectWords(document.body, "a few ideas");
    expect(names(r)[0]).toBe("“What helps”");
    window.getSelection()!.removeAllRanges();
  });
  it("can be the highlights that are in the text, each on a line of its own", () => {
    const r = eyes(TEXT, "Testing yourself", { marks: [mark("b", "a few ideas at once"), mark("a", "spotlight"), mark("gone", "not in this text")] });
    expect(marksIn(api).map((h) => h.id)).toEqual(expect.arrayContaining(["a", "b"]));
    const marks = parts(r).at(-1)!;
    expect(marks.name).toBe("Your 2 highlights");
    expect(marks.text.trim().split("\n")).toHaveLength(2);
    expect(marks.text).not.toContain("not in this text");
  });
});

describe("its text", () => {
  it("has a line for each paragraph, and leads back to the places in the item", () => {
    const [here, all] = parts(eyes(TEXT, "The gaps do the work"));
    for (const part of [here, all]) for (const words of ["Testing yourself", "Spacing helps", "The gaps do the work, because each time", "What helps"]) {
      const at = part.text.indexOf(words), place = part.back([at, at + words.length]);
      expect(api.text().slice(...place)).toBe(words);
    }
    // Over the end of a paragraph as well.
    const from = here.text.indexOf("the testing effect"), to = here.text.indexOf("helps as well") + 13;
    expect(api.text().slice(...here.back([from, to]))).toMatch(/^the testing effect\.\s*Spacing helps as well$/);
  });
  it("is only some of a long book: whole paragraphs from several places, the last ones just read", () => {
    eyes(long("of a long book", 600), "Paragraph 599");
    const end = api.text().length, spans = soFar(api, end);
    expect(spans).toHaveLength(5);
    expect(spans.reduce((n, [a, b]) => n + b - a, 0)).toBeLessThan(37_000);
    for (const [a] of spans) expect(api.text().slice(a, a + 9)).toBe("Paragraph");
    expect(spans.at(-1)![1]).toBe(end);
    expect(spans.every(([a], i) => !i || a >= spans[i - 1][1])).toBe(true);
  });
});

describe("whether anything was read yet", () => {
  it("knows an item that was only just opened from one someone has looked at, or read further in", () => {
    expect(spotNow(eyes(TEXT, null)).fresh).toBe(true);
    api.destroy();
    expect(spotNow(eyes(TEXT, null, { ms: 25_000 })).fresh).toBe(false);
    api.destroy();
    expect(spotNow(eyes(TEXT, null, { steady: "You reach" })).fresh).toBe(false);
    api.destroy();
    expect(spotNow(eyes(TEXT, "Working memory")).fresh).toBe(false);
  });
});
