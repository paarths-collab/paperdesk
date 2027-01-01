// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { raiseStyles } from "./raiseStyles";

afterEach(() => { document.head.innerHTML = ""; document.body.innerHTML = ""; });
const order = () => [...document.querySelectorAll("style, link[rel=stylesheet]")].map((e) => `${e.parentElement!.tagName} ${e.getAttribute("href") ?? e.textContent}`);

it("takes the page's stylesheet back into the head, before what was added since, and only then lets the first one go", () => {
  document.head.innerHTML = '<title>x</title><link rel="stylesheet" href="/assets/later.css"><style>marks</style>';
  document.body.innerHTML = '<div id="root"><style>words</style></div><link rel="stylesheet" crossorigin href="/assets/index.css">';
  raiseStyles();
  const copy = document.head.querySelector('link[href="/assets/index.css"]')!;
  expect(copy.hasAttribute("crossorigin")).toBe(true);
  expect(order()).toEqual(["HEAD /assets/index.css", "HEAD /assets/later.css", "HEAD marks", "DIV words", "BODY /assets/index.css"]);
  copy.dispatchEvent(new Event("load"));
  expect(order()).toEqual(["HEAD /assets/index.css", "HEAD /assets/later.css", "HEAD marks", "DIV words"]);
});
