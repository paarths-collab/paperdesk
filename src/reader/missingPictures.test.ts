// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startMissingPictures } from "./missingPictures";

let seen: (entries: { target: Element; isIntersecting: boolean }[]) => void;
const watched = new Set<Element>();
vi.stubGlobal("IntersectionObserver", class {
  constructor(callback: typeof seen) { seen = callback; }
  observe(el: Element) { watched.add(el); }
  unobserve(el: Element) { watched.delete(el); }
});
startMissingPictures();
const img = (n: number) => document.querySelectorAll("img")[n];
const fail = (n: number) => img(n).dispatchEvent(new Event("error"));
beforeEach(() => {
  watched.clear();
  document.body.innerHTML = '<div class="article-body"><p>One</p><img src="https://a.example/1.jpg" alt="A boat"><img src="https://a.example/2.jpg"><img src="https://a.example/3.jpg" alt=""></div><img src="https://a.example/cover.jpg" alt="">';
});
afterEach(() => { document.body.innerHTML = ""; });

it("marks a picture of the article that didn't come, and leaves the words alone", () => {
  const words = document.body.textContent;
  [0, 1, 2, 3].forEach(fail);
  expect([0, 1, 2, 3].map((n) => img(n).hasAttribute("data-missing"))).toEqual([true, true, true, false]);
  expect([0, 1, 2].map((n) => img(n).getAttribute("alt"))).toEqual(["A boat", "Picture", ""]);
  expect(document.body.textContent).toBe(words);
});

it("asks for it again when there is a connection and you get to it", () => {
  fail(0);
  let asked = 0;
  const set = img(0).setAttribute.bind(img(0));
  img(0).setAttribute = (name, value) => { if (name === "src") { asked++; expect(value).toBe("https://a.example/1.jpg"); } set(name, value); };
  expect(watched.size).toBe(0);
  window.dispatchEvent(new Event("online"));
  expect([...watched]).toEqual([img(0)]);
  seen([{ target: img(0), isIntersecting: false }]); // further up: it would push down what you are reading
  expect([asked, img(0).hasAttribute("data-missing"), watched.size]).toEqual([0, true, 1]);
  seen([{ target: img(0), isIntersecting: true }]);
  expect([asked, img(0).hasAttribute("data-missing"), watched.size]).toEqual([1, false, 0]);
  fail(0); // it still isn't there: the frame is back, until the next time
  expect(img(0).hasAttribute("data-missing")).toBe(true);
});
