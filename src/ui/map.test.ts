import { describe, expect, it } from "vitest";
import { hrefFor, parseHash } from "./router";

describe("the map’s address", () => {
  it("leads to the map, and to one idea", () => {
    expect(parseHash(hrefFor.map()).name).toBe("map");
    const one = parseHash(hrefFor.map({ c: "deep work" }));
    expect([one.name, one.params.get("c")]).toEqual(["map", "deep work"]);
  });
});
