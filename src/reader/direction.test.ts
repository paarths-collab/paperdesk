// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { directed, lineDirection } from "./direction";

const dirs = (html: string) => {
  const out = directed(html), box = document.createElement("template");
  box.innerHTML = out.html;
  expect(box.content.textContent).toBe(Object.assign(document.createElement("div"), { innerHTML: html }).textContent);
  return [out.dir, ...[...box.content.querySelectorAll("h2,p,ul,li")].map((el) => el.getAttribute("dir"))];
};

describe("which way an item runs", () => {
  it("is by most of its letters, not by the first one", () => {
    expect(dirs("<h2>HTML للمبتدئين</h2><p>هذه لغة ترميز بسيطة وسهلة جدا للتعلم.</p>")).toEqual(["rtl", null, null]);
    expect(dirs("<p>مرحبا is how this English article about greetings in many places begins.</p>")).toEqual(["ltr", null]);
  });
  it("lets each paragraph in the other script run its own way", () => {
    expect(dirs("<p>An English article with a long first paragraph about reading and nothing else at all.</p><p>קריאה היא הרגל טוב.</p><ul><li>שלום</li></ul>")).toEqual(["ltr", null, "rtl", "rtl", null]);
    expect(dirs("<p>هذه لغة ترميز بسيطة وسهلة جدا للتعلم.</p><p>Python 3</p><p>Python للجميع</p>")).toEqual(["rtl", null, "ltr", null]);
  });
  it("leaves other items and their titles alone", () => {
    expect(directed("<p>Plain.</p>")).toEqual({ html: "<p>Plain.</p>", dir: "ltr" });
    expect([lineDirection("HTML للمبتدئين", "rtl"), lineDirection("A title", "rtl")]).toEqual(["rtl", "auto"]);
  });
});
