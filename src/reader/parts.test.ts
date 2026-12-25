// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PARTS_FROM, fitParts, inParts } from "./parts";

const text = (html: string) => { const d = document.createElement("div"); d.innerHTML = html; return d.textContent; };
const book = (paragraphs: number) => Array.from({ length: paragraphs }, (_, i) => (i % 30 === 0 ? `<h2>Chapter ${i / 30 + 1}</h2>` : "") + `<p>${`Paragraph ${i} says a little more than the one before it did, as they do. `.repeat(5)}</p>`).join("");

describe("long items in parts", () => {
  it("leaves short items alone", () => {
    expect(inParts(book(40))).toBe(book(40));
  });

  it("cuts a book into parts with the same words in the same order, never right after a heading", () => {
    const html = book(600), out = inParts(html), box = document.createElement("div");
    expect(html.length).toBeGreaterThan(PARTS_FROM);
    box.innerHTML = out;
    const parts = [...box.children];
    expect(parts.length).toBeGreaterThan(12);
    expect(parts.every((p) => p.className === "rd-part")).toBe(true);
    expect(text(out)).toBe(text(html));
    expect(box.querySelectorAll("p")).toHaveLength(600);
    for (const p of parts.slice(1)) expect(p.firstElementChild!.tagName).toBe("P");
    expect(parts.reduce((n, p) => n + Number((p as HTMLElement).style.getPropertyValue("--n")), 0)).toBe(text(html)!.length);
  });

  it("looks inside a book's wrappers", () => {
    const box = document.createElement("div");
    box.innerHTML = inParts(`<div class="book"><section>${book(600)}</section></div>`);
    expect(box.querySelector(".book > section > .rd-part")).not.toBeNull();
  });

  it("works out the letters on a line for the estimated heights", () => {
    const box = document.createElement("article");
    box.innerHTML = inParts(book(600));
    document.body.append(box);
    fitParts(box);
    expect(Number(box.style.getPropertyValue("--rd-line"))).toBeGreaterThan(20);
    expect(Number(box.style.getPropertyValue("--rd-lh"))).toBeGreaterThan(1);
  });
});
