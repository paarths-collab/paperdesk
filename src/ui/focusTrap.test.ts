// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { backToOpener, trapTab } from "./focusTrap";

const page = (html: string) => { document.body.innerHTML = html; return document.body.firstElementChild as HTMLElement; };
const press = (box: HTMLElement, shiftKey = false) => { let held = false; trapTab(box, { key: "Tab", shiftKey, preventDefault: () => { held = true; } }); return held; };

describe("the keyboard in dialogs and menus", () => {
  it("goes round inside a dialog, also when a folded part is at its end", () => {
    const box = page('<div><button id="a">A</button><details><summary id="s">More</summary><button id="in">In</button></details></div>');
    document.getElementById("s")!.focus();
    expect(press(box)).toBe(true);
    expect(document.activeElement!.id).toBe("a");
    expect(press(box, true)).toBe(true);
    expect(document.activeElement!.id).toBe("s");
  });

  it("goes back to the button of a menu that is about to close, and is left alone otherwise", () => {
    const box = page('<span><button id="open">⋯</button><div><button id="item">Rename</button></div></span>');
    document.body.insertAdjacentHTML("beforeend", '<button id="other">Other</button>');
    document.getElementById("item")!.focus();
    backToOpener(box);
    expect(document.activeElement!.id).toBe("open");
    document.getElementById("other")!.focus();
    backToOpener(box);
    expect(document.activeElement!.id).toBe("other");
  });
});
