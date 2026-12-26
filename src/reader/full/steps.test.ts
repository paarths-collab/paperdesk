// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { stepsOf, type Step, type Steps } from "./steps";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
let api: KitApi | null = null;
beforeEach(installDomStubs);
afterEach(() => { api?.destroy(); api = null; });

function open(html: string): Steps {
  document.body.innerHTML = `<article lang="en">${html}</article>`;
  api = create({ root: document.querySelector("article")!, docId: "d" });
  return stepsOf(api);
}
const all = (steps: Steps): Step[] => { const out: Step[] = []; for (let s = steps.stops.length ? steps.at(-1) : null; s; s = steps.after(s)) out.push(s); return out; };
const say = (s: Step | null) => (s ? api!.text().slice(s.start, s.end).replace(/\s+/g, " ") : null);
const kinds = (steps: Steps) => all(steps).map((s) => [s.stop.kind, say(s)]);

describe("the steps of an item", () => {
  it("are its headings, sentences and list items, in order, with their bullets and numbers", () => {
    const steps = open(`<p>Dr. Lund walked to the sea. It rained!</p><h2>On walking. Slowly</h2>
      <ul><li>Shoes</li><li><p>A coat. A warm one.</p><p>And a hat.</p><ol start="3"><li>Wool</li><li>Felt</li></ol></li></ul><ol reversed><li>Last</li><li>First</li></ol>`);
    expect(kinds(steps)).toEqual([
      ["text", "Dr. Lund walked to the sea."], ["text", "It rained!"], ["heading", "On walking. Slowly"],
      ["text", "Shoes"], ["text", "A coat."], ["text", "A warm one."], ["text", "And a hat."], ["text", "Wool"], ["text", "Felt"], ["text", "Last"], ["text", "First"],
    ]);
    expect(all(steps).slice(3).map((s) => s.stop.mark)).toEqual(["•", "•", "•", "", "3.", "4.", "2.", "1."]);
    expect(steps.stops[0].mark).toBeNull();
  });

  it("show pictures, tables and code whole, and say whose words a quotation is", () => {
    const steps = open(`<p>Look:</p><figure><img src="${PNG}" alt="A cat"><figcaption>A cat. It sleeps.</figcaption></figure><p><img src="${PNG}"></p>
      <table><tbody><tr><th>Day</th><th>Pages</th></tr><tr><td>One</td><td>3</td></tr></tbody></table><pre>a = 1.\nb = 2.</pre>
      <blockquote><p>We think. We remember.</p><cite>William James</cite></blockquote>`);
    expect(all(steps).map((s) => [s.stop.kind, s.stop.whole?.tagName ?? null, s.stop.quote, s.stop.cite, say(s)])).toEqual([
      ["text", null, false, false, "Look:"], ["picture", "FIGURE", false, false, "A cat. It sleeps."], ["picture", "IMG", false, false, ""],
      ["table", "TABLE", false, false, "DayPagesOne3"], ["code", "PRE", false, false, "a = 1. b = 2."],
      ["text", null, true, false, "We think."], ["text", null, true, false, "We remember."], ["text", null, true, true, "William James"],
    ]);
  });

  it("leave out empty paragraphs and lines, and keep a small picture with the words around it", () => {
    const steps = open(`<p> </p><p></p><hr><p>The sum is <img src="${PNG}"> here.</p><div><div><p>Deep down.</p></div></div><h3></h3>`);
    expect(kinds(steps)).toEqual([["text", "The sum is here."], ["text", "Deep down."]]);
  });

  it("work for words with no paragraphs, and beside them", () => {
    expect(kinds(open("Only words. No tags at all."))).toEqual([["text", "Only words."], ["text", "No tags at all."]]);
    api!.destroy();
    expect(kinds(open("<section>Loose <b>words</b> first. <p>Then a paragraph.</p>and after it</section>"))).toEqual([["text", "Loose words first."], ["text", "Then a paragraph."], ["text", "and after it"]]);
  });

  it("are none for an item without anything in it", () => {
    const steps = open("<p> </p>");
    expect([steps.stops.length, steps.at(0)]).toEqual([0, null]);
  });

  it("go through a page laid out with a table as ordinary text", () => {
    const steps = open("<table><tbody><tr><td><p>First words. More words.</p></td></tr><tr><td><h2>Part</h2><p>Last.</p></td></tr></tbody></table>");
    expect(kinds(steps)).toEqual([["text", "First words."], ["text", "More words."], ["heading", "Part"], ["text", "Last."]]);
  });

  it("read a line break as a space between two words", () => {
    const steps = open("<p>Shall I compare thee to a summer’s day?<br>Thou art more lovely<br>and more temperate:</p>");
    const [first, second] = all(steps);
    expect(kinds(steps)).toEqual([["text", "Shall I compare thee to a summer’s day?"], ["text", "Thou art more lovelyand more temperate:"]]);
    expect(steps.words(first)).toHaveLength(8);
    expect(steps.words(second).map((p) => api!.text().slice(...p))).toEqual(["Thou", "art", "more", "lovely", "and", "more", "temperate:"]);
  });
});

describe("finding a step", () => {
  it("takes the one at a place, or the first one after it", () => {
    const steps = open("<p>One. Two.</p>\n\n<p>Three. Four.</p>\n"), text = api!.text();
    expect(say(steps.at(0))).toBe("One.");
    expect(say(steps.at(text.indexOf("Two") + 1))).toBe("Two.");
    expect(say(steps.at(text.indexOf("Two") + 5))).toBe("Three."); // between the paragraphs
    expect(say(steps.at(text.length + 9))).toBe("Four.");
    expect(steps.at(3)).toBe(steps.at(2)); // the same step each time
  });
  it("goes on and back across paragraphs, and stops at both ends", () => {
    const steps = open("<p>One. Two.</p><h2>Three</h2><p>Four.</p>"), first = steps.at(0)!, last = steps.at(999)!;
    expect(say(steps.after(steps.after(first)!))).toBe("Three");
    expect(say(steps.before(steps.before(last)!))).toBe("Two.");
    expect([steps.before(first), steps.after(last)]).toEqual([null, null]);
  });
});

describe("long texts", () => {
  const sentence = (i: number) => `This is sentence number ${i}, and it is an ordinary one.`;
  it("cut one endless paragraph at the ends of sentences, with nothing lost or doubled", () => {
    const words = Array.from({ length: 2400 }, (_, i) => sentence(i)).join(" ");
    const steps = open(`<p>${words}</p>`), list = all(steps);
    expect(steps.stops.length).toBeGreaterThan(5);
    expect(list.map(say).join(" ")).toBe(words);
    expect(list).toHaveLength(2400);
    // From anywhere in it, the sentence is the same one as when walking there.
    const at = words.indexOf("number 1777,");
    expect(steps.at(at)).toBe(list[1777]);
  });
  it("show a sentence that never ends a few lines at a time", () => {
    const steps = open(`<p>${"so then we went over the hill and down to the river again ".repeat(60)}</p>`), list = all(steps);
    expect(list.length).toBeGreaterThan(8);
    expect(Math.max(...list.map((s) => s.end - s.start))).toBeLessThanOrEqual(320);
    expect(list.map(say).join(" ")).toBe("so then we went over the hill and down to the river again ".repeat(60).trim());
  });
  it("are listed quickly, and cut up only where someone reads", () => {
    const html = Array.from({ length: 6000 }, (_, i) => `<p>${sentence(i)} ${sentence(i)} ${"More words to make it long. ".repeat(6)}</p>`).join("");
    const t0 = performance.now(), steps = open(html), t1 = performance.now();
    const at = steps.at(Math.floor(api!.text().length * 0.6));
    expect(steps.stops).toHaveLength(6000);
    expect(say(at)).toMatch(/^(This is|More words)/);
    expect(performance.now() - t1).toBeLessThan(200);
    expect(t1 - t0).toBeLessThan(8000);
  });
});

it("footnote marks don't join sentences and aren't words", () => {
  const steps = open('<p>Most are distracted.<sup><a href="#n1">[1]</a></sup> Distractibility<sup>2</sup> occurs.[3] The field is 4 km<sup>2</sup> wide.</p>');
  const list = all(steps);
  expect(list.map((s) => steps.say(s))).toEqual(["Most are distracted.", "Distractibility occurs.", "The field is 4 km2 wide."]);
  expect(list.map(say)).toEqual(["Most are distracted.[1]", "Distractibility2 occurs.[3]", "The field is 4 km2 wide."]); // the mark stays with its sentence
  expect(steps.words(list[1]).map(([a, b]) => api!.text().slice(a, b))).toEqual(["Distractibility", "occurs."]);
});

it("Hindi sentences end at a danda", () => {
  const steps = open("<p>पढ़ना एक आदत है। हर दिन थोड़ा पढ़ें।</p>");
  expect(kinds(steps).map(([, t]) => t)).toEqual(["पढ़ना एक आदत है।", "हर दिन थोड़ा पढ़ें।"]);
});
