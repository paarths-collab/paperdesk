// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { namedAnchorsToIds, restoreTargets } from "./article";

const page = (body: string) => new DOMParser().parseFromString(`<!doctype html><html><body>${body}</body></html>`, "text/html");

describe("footnote targets", () => {
  it("turns <a name> targets into ids before extraction", () => {
    const doc = page('<p>x<a href="#f1n">1</a></p><p><a name="f1n">1</a> note</p>');
    namedAnchorsToIds(doc);
    expect(doc.getElementById("f1n")?.textContent).toBe("1");
  });

  it("gives a dropped target's id to the matching note paragraph", () => {
    const source = page('<p><a name="f1n" id="f1n">1</a></p>');
    const out = restoreTargets('<p>Text [<a href="#rd-f1n">1</a>]</p><p>[1] The note.</p><p>[2] Other.</p>', source);
    const d = page(out);
    expect(d.getElementById("rd-f1n")?.textContent).toBe("[1] The note.");
  });

  it("leaves links alone when the target already exists", () => {
    const source = page('<p><a id="intro">Intro</a></p>');
    const html = '<p><a href="#rd-intro">see</a></p><p id="rd-intro">Intro text</p>';
    expect(restoreTargets(html, source)).toBe(html);
  });

  it("finds a list of contents' places by their words, and makes words of a link that leads nowhere", () => {
    const source = page('<div id="food"><h2>Food <a href="#food">¶</a></h2></div><a name="tea" id="tea"></a><h2>Tea</h2><p id="gone">Not kept</p>');
    const out = page(restoreTargets('<p><a href="#rd-food">Eating</a>, <a href="#rd-tea">Drinking</a>, <a href="#rd-gone">Leaving</a></p><h2>Food</h2><p>x</p><h2>Tea</h2>', source));
    expect([...out.querySelectorAll("a")].map((a) => out.getElementById(a.getAttribute("href")!.slice(1))?.textContent)).toEqual(["Food", "Tea"]);
    expect(out.querySelector("p")!.textContent).toBe("Eating, Drinking, Leaving");
  });
});
