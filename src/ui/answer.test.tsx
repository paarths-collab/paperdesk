// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../lib/search";
import { Answer } from "./Answer";
import { byText, cleanup, click, render } from "./test-utils";

afterEach(cleanup);
const long = "It begins far away. ".repeat(20) + "Trees ask nothing of us, and that is why a walk among trees rests the mind. " + "It goes on for long. ".repeat(20);
const go = () => vi.fn<(place: Place) => void>();
const sources = () => [
  { text: "Sleep sorts what the day brought in. Nobody can do without it.", title: "Why we sleep", go: go() },
  { text: long, title: "Attention, part 2", go: go() },
];

describe("an answer", () => {
  it("is paragraphs, lists and bold words, and nothing of it becomes HTML", async () => {
    const el = await render(<Answer text={"## Rest\n\nIt **helps** <i>a lot</i> [p1].\n\n- one\n- two"} />);
    expect(el.querySelector(".rp-h")!.textContent).toBe("Rest");
    expect(el.querySelector("b")!.textContent).toBe("helps");
    expect(el.querySelector("i")).toBeNull();
    expect([...el.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["one", "two"]);
    expect(el.querySelector(".cite")).toBeNull(); // no passages went along: nothing to open
  });

  it("opens the passage a statement rests on, with the sentence that fits, under its own line", async () => {
    const s = sources(), el = await render(<Answer sources={s} text={"- A walk among trees rests the mind [p2].\n- **Sleep sorts the day [p1]**, always [p2].\n- Something else [p9]."} />);
    const marks = () => [...el.querySelectorAll<HTMLElement>(".cite")];
    expect(marks().map((m) => m.textContent)).toEqual(["1", "2", "1"]); // numbered as they come up; [p9] was never sent
    expect(marks()[0].getAttribute("aria-label")).toBe("Where this comes from: 1");
    await click(marks()[0]);
    const box = el.querySelector(".cite-from")!;
    expect(marks()[0].getAttribute("aria-expanded")).toBe("true");
    expect(marks()[0].getAttribute("aria-controls")).toBe(box.id);
    expect(marks()[2].getAttribute("aria-expanded")).toBe("false"); // another mark for the same passage stays as it is
    expect(box.closest("li")).toBe(el.querySelector("li"));
    expect(box.querySelector(".cite-title")!.textContent).toBe("Attention, part 2");
    expect(box.querySelector("mark")!.textContent).toBe("Trees ask nothing of us, and that is why a walk among trees rests the mind.");
    expect(box.querySelector("blockquote")!.textContent!.length).toBeLessThan(700);
    await click(byText(el, "button", "Show all of it"));
    expect(el.querySelector(".cite-from blockquote")!.textContent).toBe(long);
    await click(byText(el, "button", "Go there"));
    const at = long.indexOf("Trees");
    expect(s[1].go).toHaveBeenCalledWith([at, at + "Trees ask nothing of us, and that is why a walk among trees rests the mind.".length]);
    // The one in bold opens too, and only one is open at a time.
    await click(marks()[1]);
    expect(el.querySelectorAll(".cite-from")).toHaveLength(1);
    expect(el.querySelector(".cite-from mark")!.textContent).toBe("Sleep sorts what the day brought in.");
    await click(marks()[1]);
    expect(el.querySelector(".cite-from")).toBeNull();
  });

  it("closes with Escape without closing what it is in, and can be a link", async () => {
    const outer = vi.fn(), el = await render(
      <div onKeyDown={outer}><Answer text="Sleep sorts the day [p1]." sources={[{ text: "Sleep sorts the day.", href: ([a, b]) => `#/read/x?at=${a}-${b}` }]} /></div>);
    await click(el.querySelector(".cite"));
    expect(byText(el, "a", "Go there")!.getAttribute("href")).toBe("#/read/x?at=0-20");
    const { act } = await import("react");
    await act(async () => { el.querySelector(".cite-from a")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(el.querySelector(".cite-from")).toBeNull();
    expect(outer).not.toHaveBeenCalled();
  });

  it("shows no half marks while it is being written", async () => {
    const el = await render(<Answer done={false} text="Sleep sorts the day [p" sources={sources()} />);
    expect(el.textContent).toBe("Sleep sorts the day");
  });
});
