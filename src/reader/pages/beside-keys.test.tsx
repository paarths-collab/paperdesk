// @vitest-environment jsdom
// Page turning and "Open beside" share the window: keys pressed in the side pane are its own.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { showPart } from "../test-reader";
import { setWay } from "./paging";
import { Turning } from "./Turn";

afterEach(() => setWay("scroll"));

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
});
