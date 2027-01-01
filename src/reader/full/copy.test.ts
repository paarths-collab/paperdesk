// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Highlight } from "../../lib/types";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { copyOf, rangeIn } from "./copy";
import { stepsOf } from "./steps";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
let api: KitApi | null = null;
beforeEach(installDomStubs);
afterEach(() => { api?.destroy(); api = null; });

/** A copy of the step at some words, in a box, and what the page looked like before and after. */
function copied(html: string, at: string, marks: { text: string; color?: string; note?: string }[] = []) {
  document.body.innerHTML = `<article lang="en">${html}</article>`;
  const root = document.querySelector("article")!, text = root.textContent!;
  api = create({
    root, docId: "d",
    highlights: marks.map((m, i) => ({ id: `h${i}`, docId: "d", start: text.indexOf(m.text), end: text.indexOf(m.text) + m.text.length, text: m.text, prefix: "", suffix: "", color: m.color ?? "yellow", note: m.note ?? "", created: 1, updatedAt: 1, deleted: false }) as Highlight),
  });
  const page = root.innerHTML, steps = stepsOf(api), step = steps.at(text.indexOf(at))!, copy = copyOf(api, step, steps.after(step)), box = document.createElement("div");
  box.append(copy.node);
  return { box, from: copy.from, html: box.innerHTML, untouched: root.innerHTML === page };
}

describe("a step shown by itself", () => {
  it("keeps bold, italics and small pictures, and makes links plain words", () => {
    const c = copied(`<p>One <b>bold <i>word</i></b> and <a href="https://example.com">a link</a><img src="${PNG}">. The next.</p>`, "One");
    expect(c.box.textContent!.trim()).toBe("One bold word and a link.");
    expect(c.box.querySelector("b i")?.textContent).toBe("word");
    expect(c.box.querySelectorAll("a").length).toBe(0);
    expect(c.box.querySelectorAll("img").length).toBe(1);
    expect(c.untouched).toBe(true);
  });
  it("is still bold or italic when the whole paragraph is", () => {
    expect(copied("<p><em>All of it. In italics.</em></p>", "In").html).toBe("<em>In italics.</em>");
  });
  it("brings along a picture that stands between two sentences or at the end", () => {
    const html = `<p>First.<img src="${PNG}" alt="a"> Second.<img src="${PNG}" alt="b"></p>`;
    expect(copied(html, "First").box.querySelector("img")?.alt).toBe("a");
    expect(copied(html, "Second").box.querySelector("img")?.alt).toBe("b");
  });
  it("shows a table whole, in a box that scrolls sideways, with its title above it", () => {
    const c = copied(`<table id="t"><caption>Pages <b>read</b></caption><tbody><tr><td>Anna</td><td>12</td></tr><tr><td>Bo</td><td>3</td></tr></tbody></table>`, "Anna");
    expect(c.html).toMatch(/^<p>Pages <b>read<\/b><\/p><div class="fw-wide"><table><tbody>/);
    expect(c.untouched).toBe(true);
  });
  it("carries the highlights of the page, also where they begin or end inside it, and shows which have a note", () => {
    const c = copied("<p>Some words <em>here and</em> there. More.</p>", "Some", [{ text: "words here", color: "blue" }, { text: "there", note: "why?" }]);
    expect([...c.box.querySelectorAll("mark")].map((m) => [m.textContent, m.style.getPropertyValue("--hl"), m.className])).toEqual([
      ["words ", "var(--hl-blue)", "fw-hl"], ["here", "var(--hl-blue)", "fw-hl"], ["there", "var(--hl-yellow)", "fw-hl has-note"],
    ]);
    expect(c.box.textContent!.trim()).toBe("Some words here and there.");
  });
  it("finds a place of the item back in the copy, across bold and highlights", () => {
    const c = copied("<h2>Title</h2><p>Some <b>bold</b> words here. More.</p>", "Some", [{ text: "words" }]), text = document.querySelector("article")!.textContent!;
    const place = (w: string): [number, number] => [text.indexOf(w), text.indexOf(w) + w.length];
    expect(String(rangeIn(c.box, c.from, place("bold")))).toBe("bold");
    expect(String(rangeIn(c.box, c.from, place("bold words")))).toBe("bold words");
    expect(rangeIn(c.box, c.from, place("More"))).toBeNull();
  });
});
