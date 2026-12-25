import { describe, expect, it } from "vitest";
import { clashFor, COMMANDS, commandFor, gestureDoes, keyFor, keyLabel, pressed } from "./commands";

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("shortcuts", () => {
  it("starts without two commands on one key", () => {
    for (const c of COMMANDS) expect(clashFor(c.id, c.key), c.id).toBeUndefined();
  });
  it("reads key presses the way the list writes them", () => {
    expect(pressed(key("J", { shiftKey: true }))).toBe("shift+j");
    expect(pressed(key("?", { shiftKey: true }))).toBe("?");
    expect(pressed(key("z", { ctrlKey: true }), false)).toBe("mod+z");
    expect(pressed(key("Z", { metaKey: true, shiftKey: true }), true)).toBe("mod+shift+z");
    expect(pressed(key("z", { ctrlKey: true }), true)).toBe("ctrl+z");
    expect(pressed(key("ArrowLeft", { altKey: true }))).toBe("alt+arrowleft");
    expect(pressed(key(" "))).toBe("space");
    expect(pressed(key("Shift", { shiftKey: true }))).toBeNull();
  });
  it("finds the command, with the person's own keys and selected words in mind", () => {
    expect(commandFor("j")).toBe("next");
    expect(commandFor("h")).toBeUndefined(); // needs selected words
    expect(commandFor("h", {}, true)).toBe("highlight");
    expect(commandFor("j", {}, true)).toBe("next");
    expect(commandFor("x", { listen: "x" })).toBe("listen");
    expect(commandFor("l", { listen: "x" })).toBeUndefined();
    expect(commandFor("l", { listen: "" })).toBeUndefined();
    expect(commandFor(null)).toBeUndefined();
    expect(keyFor("listen", { listen: "" })).toBe("");
    expect(clashFor("listen", "j")?.id).toBe("next");
    expect(clashFor("highlight", "j")).toBeUndefined();
  });
  it("shows keys as people read them", () => {
    expect(keyLabel("mod+shift+z", true)).toBe("⌘⇧Z");
    expect(keyLabel("mod+z", false)).toBe("Ctrl + Z");
    expect(keyLabel("alt+arrowleft", false)).toBe("Alt + ←");
    expect(keyLabel("\\", false)).toBe("\\");
    expect(keyLabel("mod++", false)).toBe("Ctrl + +");
    expect(keyLabel("")).toBe("");
  });
  it("lets a gesture be changed or turned off", () => {
    expect(gestureDoes("double-tap")).toBe("mark");
    expect(gestureDoes("double-tap", { "double-tap": "" })).toBe("");
    expect(gestureDoes("double-tap", { "double-tap": "listen" })).toBe("listen");
    expect(gestureDoes("double-tap", { "double-tap": "nonsense" })).toBe("mark");
  });
});
