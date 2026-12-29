// @vitest-environment jsdom
// Page turning and "Open beside" share the window: keys pressed in the side pane are its own.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chapters, layOut } from "../nav/test-page";
import { showPart } from "../test-reader";
import { setWay } from "./paging";
import { Turning } from "./Turn";

afterEach(() => { setWay("scroll"); vi.restoreAllMocks(); });

const press = (on: Element) => {
  const event = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
  on.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("page by page with something open beside", () => {
  it("leaves the arrow keys to the side pane", async () => {
    setWay("pages");
    await showPart(<Turning />);
    const pane = document.body.appendChild(document.createElement("section"));
    pane.className = "bs";
    expect(press(pane)).toBe(false);
    expect(press(document.body)).toBe(true);
    pane.remove();
  });

  it("leaves the keys to an open meaning card", async () => {
    setWay("pages");
    await showPart(<Turning />);
    const card = document.body.appendChild(document.createElement("div"));
    card.className = "kit-pop kit-meaning";
    expect(press(document.body)).toBe(false);
    card.remove();
    expect(press(document.body)).toBe(true);
  });

  it("does not turn the page when a saved word near the edge is pressed", async () => {
    setWay("pages");
    const s = await showPart(<Turning />, { html: chapters(6) });
    s.page.classList.add("rd");
    const page = layOut(s.api), text = s.api.text(), real = Element.prototype.getBoundingClientRect;
    // The paragraphs have a shape too: pages are cut at their lines.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this === s.api.root || !s.api.root.contains(this)) return real.call(this);
      const from = s.api.offsetOf(this, 0);
      return page.box(from, from + this.textContent!.length);
    });
    await s.act(() => { s.api.setWords([{ id: "w", docId: "d1", color: "yellow", note: "", start: 0, end: text.length, text, prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false, lookup: { meaning: "m", sentence: "" } }]); s.r.emit("turned", 0); });
    const tap = () => s.act(() => s.page.querySelector("article p")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: window.innerWidth - 5, clientY: 300 })));
    await s.act(() => press(document.body));
    await s.act(() => press(document.body));
    const before = page.y;
    expect(before).toBeGreaterThan(0);
    await tap();
    expect(page.y).toBe(before);
    // The same tap on unmarked words turns it.
    await s.act(() => s.api.setWords([]));
    await tap();
    expect(page.y).toBeGreaterThan(before);
    await s.close();
  });
});
