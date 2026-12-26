// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Place } from "../lib/search";
import { Answer } from "./Answer";
import { byText, cleanup, click, render } from "./test-utils";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function shown(text: string) {
  const el = document.createElement("div"), root = createRoot(el);
  await act(async () => root.render(<Answer text={text} />));
  return el.firstElementChild as HTMLElement;
}
/** The number each point of an ordered list is shown with. */
const numbers = (el: HTMLElement) => [...el.querySelectorAll<HTMLOListElement>("ol")].flatMap((ol) => [...ol.children].map((_, i) => ol.start + i));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("an answer", () => {
  it.each([
    ["with empty lines between the points", "1. One\n\n2. Two\n\n3. Three", [1, 2, 3]],
    ["with dash lines under a point", "1. One\n- a\n- b\n2. Two\n3. Three", [1, 2, 3]],
    ["that goes on after a sentence", "1. One\n2. Two\n\nThen:\n\n3. Three\n4. Four", [1, 2, 3, 4]],
  ])("keeps the numbers of a list %s", async (_, text, expected) => {
    expect(numbers(await shown(text))).toEqual(expected);
  });

  it("starts a list right after a line, and keeps lines apart", async () => {
    const el = await shown("Key points:\n- First\n• Second\n\nOne line\nanother line");
    expect([...el.querySelectorAll("ul li")].map((li) => li.textContent)).toEqual(["First", "Second"]);
    expect(el.querySelector("p")!.textContent).toBe("Key points:");
    expect(el.querySelectorAll("p br").length).toBe(1);
  });

  it("shows links, emphasis, code, quotes and tables as such, and no signs", async () => {
    const el = await shown("*Slowly* use `focus()`, see [a source](https://example.com/a).\n\n> As said.\n\n| Day | Pages |\n|---|---|\n| Monday | 3 |");
    expect(el.querySelector("em")!.textContent).toBe("Slowly");
    expect(el.querySelector("code")!.textContent).toBe("focus()");
    expect(el.querySelector("a")!.getAttribute("href")).toBe("https://example.com/a");
    expect(el.querySelector("a")!.getAttribute("rel")).toContain("noopener");
    expect(el.querySelector("blockquote")!.textContent).toBe("As said.");
    expect([...el.querySelectorAll("th, td")].map((c) => c.textContent)).toEqual(["Day", "Pages", "Monday", "3"]);
    expect(el.textContent).not.toMatch(/[*`|>\]]|\(https/);
  });

  it("never turns anything of it into HTML, a script's address or a screen of the app", async () => {
    const el = await shown('<img src=x onerror="alert(1)">\n\n[run](javascript:alert(1)) [go](#/settings)');
    expect(el.querySelector("img, a")).toBeNull();
    expect(el.textContent).toContain("<img src=x");
  });

  it("lets every block find its own direction, the lists as a whole", async () => {
    const el = await shown("القراءة عادة.\n\n- أولا\n- ثانيا\n\nEnglish.");
    expect([...el.children].map((c) => c.getAttribute("dir"))).toEqual(["auto", "auto", "auto"]);
    expect(el.querySelector("li [dir], li[dir]")).toBeNull(); // or the list wouldn't see its own words
  });
});

const long = "It begins far away. ".repeat(20) + "Trees ask nothing of us, and that is why a walk among trees rests the mind. " + "It goes on for long. ".repeat(20);
const go = () => vi.fn<(place: Place) => void>();
const sources = () => [
  { text: "Sleep sorts what the day brought in. Nobody can do without it.", title: "Why we sleep", go: go() },
  { text: long, title: "Attention, part 2", go: go() },
];

describe("an answer with sources", () => {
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
