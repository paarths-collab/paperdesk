// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Answer } from "./Answer";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function shown(text: string) {
  const el = document.createElement("div"), root = createRoot(el);
  await act(async () => root.render(<Answer text={text} />));
  return el.firstElementChild as HTMLElement;
}
/** The number each point of an ordered list is shown with. */
const numbers = (el: HTMLElement) => [...el.querySelectorAll<HTMLOListElement>("ol")].flatMap((ol) => [...ol.children].map((_, i) => ol.start + i));

afterEach(() => vi.restoreAllMocks());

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
