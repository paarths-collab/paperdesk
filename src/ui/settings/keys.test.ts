import { describe, expect, it } from "vitest";
import { COMMANDS, clashFor, keyFor } from "../../lib/commands";
import { refusal, swapKeys, usualKey, withKey } from "./keys";

describe("which keys can be used", () => {
  it("refuses what browsers and screen readers need", () => {
    for (const press of ["tab", "shift+tab", "enter", "space", "shift+space", "escape", "arrowdown", "shift+arrowright", "mod+arrowleft", "home", "pagedown", "f5", "f1", "shift+f10", "meta+j", "mod+alt+j", "3",
      ..."cvxafrtwlnpsebiumdk".split("").map((k) => `mod+${k}`), "mod+shift+t", "mod+shift+n", "mod+0", "mod+-", "mod++", "mod+="]) {
      expect(refusal(press), press).toMatch(/Try a letter/);
    }
  });
  it("says which key it means, and why", () => {
    expect(refusal("tab")).toBe("“Tab” is needed for moving around the page. Try a letter.");
    expect(refusal("mod+t")).toBe("“Ctrl + T” belongs to your browser. Try a letter on its own.");
    expect(refusal("4")).toBe("The numbers pick a highlight colour. Try a letter.");
  });
  it("takes letters, signs and the keys in use now", () => {
    for (const press of ["j", "shift+j", "ö", "ध", "?", "[", "\\", "alt+j", "0", "mod+z", "mod+shift+z", "+"]) expect(refusal(press), press).toBeNull();
    for (const c of COMMANDS) if (c.key) expect(refusal(c.key), c.id).toBeNull();
  });
});

describe("changing a key", () => {
  it("keeps only what differs from the usual keys", () => {
    expect(withKey({}, "next", "n")).toEqual({ next: "n" });
    expect(withKey({ next: "n" }, "next", "j")).toEqual({});
    expect(withKey({}, "next", "")).toEqual({ next: "" });
    expect(withKey({}, "bionic", "")).toEqual({});
  });
  it("swaps with the command that has the key", () => {
    const own = swapKeys({}, "previous", "next", "j");
    expect(own).toEqual({ previous: "j", next: "k" });
    expect(swapKeys(own, "previous", "next", "k")).toEqual({});
  });
  it("leaves the other command without a key when there is nothing to swap with", () => {
    expect(swapKeys({}, "bionic", "next", "j")).toEqual({ bionic: "j", next: "" });
  });
});

describe("going back to the usual key", () => {
  it("frees the key when another command has it now, however long the row", () => {
    // next → k, previous → w, ways → q, check → x
    const own = { next: "k", previous: "w", ways: "q", check: "x" };
    expect(usualKey(own, "next")).toEqual({ previous: "w", ways: "q", check: "x" });
    expect(usualKey(own, "previous")).toEqual({ ways: "q", check: "x" });
    expect(usualKey(own, "check")).toEqual({});
  });
  it("never ends with one key for two things", () => {
    let own: Record<string, string> = {};
    const ids = COMMANDS.filter((c) => !c.selection).map((c) => c.id);
    for (let i = 0; i < 60; i++) {
      const id = ids[(i * 7) % ids.length], press = keyFor(ids[(i * 11 + 3) % ids.length], own);
      const other = press ? clashFor(id, press, own) : undefined;
      own = other ? swapKeys(own, id, other.id, press) : withKey(own, id, press);
      if (i % 5 === 4) own = usualKey(own, ids[(i * 3) % ids.length]);
      for (const c of COMMANDS) expect(clashFor(c.id, keyFor(c.id, own), own), `${i} ${c.id}`).toBeUndefined();
    }
  });
});
