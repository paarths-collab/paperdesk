// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { useCommand } from "../reader";
import { showPart, type Shown } from "../test-reader";
import { Language } from "../language/Language";
import { People } from "../people/People";
import { Talk } from "../talk/Talk";
import { Ways } from "./Ways";

let s: Shown | null = null;
afterEach(async () => { await s?.close(); s = null; });
const rows = () => [...document.querySelectorAll(".wy-go b")].map((b) => b.textContent);
let asked = 0;
function Takes() {
  useCommand("podcast", () => { asked++; });
  return null;
}

describe("more ways in", () => {
  it("lists none that nobody takes on", async () => {
    // (The conversation has been built since: its own tests show that it is listed.)
    s = await showPart(<><Ways /><Language /><People /><Talk /></>);
    await s.run("ways");
    expect(rows()).toEqual(["One sentence at a time", "Speed reading", "Listen", "Text, spacing and colours"]);
  });

  it("lists one as soon as a part takes it on, and opens it", async () => {
    s = await showPart(<><Ways /><Takes /></>);
    await s.run("ways");
    expect(rows()).toContain("Two people talk about it");
    await s.act(() => [...document.querySelectorAll<HTMLElement>(".wy-go")].find((b) => b.textContent!.startsWith("Two people"))!.click());
    expect(asked).toBe(1);
    expect(s.r.sheet).toBeNull();
  });
});
