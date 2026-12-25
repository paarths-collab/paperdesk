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

  it("goes by real paragraphs: their letters on a line, and the space after them", () => {
    const box = document.createElement("article");
    // 50 letters stand on a line of 30 pixels here, and the first part has no paragraph long enough to tell.
    box.style.cssText = "font-size:20px;line-height:30px";
    box.innerHTML = inParts(Array.from({ length: 60 }, () => "<p>A short line.</p>").join("") + book(600)).replace(/<p>/g, '<p style="margin-bottom:24px">');
    document.body.append(box);
    const real = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const height = this.tagName === "P" ? Math.ceil(this.textContent!.length / 50) * 30 : 5000;
      return { ...real.call(this), top: 0, bottom: height, height };
    };
    try { fitParts(box); } finally { Element.prototype.getBoundingClientRect = real; }
    expect(Number(box.style.getPropertyValue("--rd-line"))).toBeGreaterThan(45);
    expect(Number(box.style.getPropertyValue("--rd-line"))).toBeLessThan(55);
    // 24 pixels are 1.2 of the text size; half a line of 1.5 is empty at the end of a paragraph.
    expect(Number(box.style.getPropertyValue("--rd-gap"))).toBeCloseTo(1.95);
  });

  it("adds the room of pictures whose size the page knows, no wider than the text", () => {
    const box = document.createElement("article"), figure = (w: number, h: number) => `<figure><img width="${w}" height="${h}" alt=""></figure>`;
    box.innerHTML = inParts(figure(1280, 600) + figure(200, 100) + '<p>A <img width="20" height="20" alt="small"> in a line.</p>' + book(600));
    document.body.append(box);
    Object.defineProperty(box, "clientWidth", { value: 640 });
    fitParts(box);
    const room = [...box.querySelectorAll<HTMLElement>(".rd-part")].map((p) => p.style.getPropertyValue("--p"));
    expect(room[0]).toBe("400px");
    expect(new Set(room.slice(1))).toEqual(new Set([""]));
  });
});
