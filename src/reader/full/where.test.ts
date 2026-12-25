// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Doc } from "../../lib/types";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { stepsOf } from "./steps";
import { sectionStart, timeLeft, whereIs } from "./where";

let api: KitApi | null = null;
beforeEach(installDomStubs);
afterEach(() => { api?.destroy(); api = null; });
const DOC = { title: "On walking" } as Doc;
function open(html: string): KitApi {
  document.body.innerHTML = `<article lang="en">${html}</article>`;
  return (api = create({ root: document.querySelector("article")!, docId: "d" }));
}
const words = (n: number) => `<p>${"word ".repeat(n)}</p>`;

it("says how long it still takes, in minutes and without false precision", () => {
  expect([0, 0.5, 1, 1.4, 1.6, 6.2, 89, 100, 660].map(timeLeft)).toEqual([
    "Less than a minute left", "Less than a minute left", "About a minute left", "About a minute left", "About 2 minutes left", "About 6 minutes left", "About 89 minutes left", "About 2 hours left", "About 11 hours left",
  ]);
});

it("is about the whole item when that is short, and names the part someone is in", () => {
  const a = open(`${words(500)}<h2>Hills</h2>${words(500)}<h2>The sea</h2>${words(1000)}`), r = { api: a, doc: DOC }, half = a.text().indexOf("The sea");
  expect(whereIs(r, 0, 200)).toEqual({ name: "On walking", share: 0, left: "About 10 minutes left" });
  expect(whereIs(r, half + 1, 200)).toMatchObject({ name: "The sea", left: "About 5 minutes left" });
  expect(whereIs(r, half, 200).share).toBeCloseTo(0.5, 1);
  expect(whereIs(r, a.text().length, 200)).toMatchObject({ share: 1, left: "Less than a minute left" });
});

it("is about the chapter in a long book", () => {
  const a = open(Array.from({ length: 5 }, (_, i) => `<h2>Chapter ${i + 1}</h2>${words(4000)}`).join("")), at = a.text().indexOf("Chapter 3");
  expect(whereIs({ api: a, doc: DOC }, at, 200)).toEqual({ name: "Chapter 3", share: 0, left: "About 20 minutes left in this part" });
});

it("goes to the start of a part, the one before it, and the next one", () => {
  const a = open("<p>Before. All that.</p><h2>One</h2><p>A one. A two.</p><h2>Two</h2><p>B one.</p>"), steps = stepsOf(a), text = a.text(), at = (w: string) => steps.at(text.indexOf(w))!;
  const goes = (from: string, by: 1 | -1) => { const s = sectionStart(a, steps, at(from), by); return s && text.slice(s.start, s.end); };
  expect(goes("A two", -1)).toBe("One");
  expect(goes("One", -1)).toBe("Before.");
  expect(goes("Before", -1)).toBeNull();
  expect(goes("All that", 1)).toBe("One");
  expect(goes("A one", 1)).toBe("Two");
  expect(goes("B one", 1)).toBeNull();
});
