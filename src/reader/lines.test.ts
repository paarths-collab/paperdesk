// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { create, type KitApi } from "./kit";
import { linesOf } from "./lines";
import { installDomStubs } from "./test-env";

describe("a part of the item on lines", () => {
  let api: KitApi;
  beforeEach(() => {
    installDomStubs();
    document.body.innerHTML = "<article><p>One stops.</p><p>Two goes on.</p><h2>Title</h2><ul><li>Three</li><li>  </li></ul></article>";
    api = create({ root: document.querySelector("article")!, docId: "d" });
  });
  afterEach(() => api.destroy());
  it("puts every paragraph on its own line and knows the way back", () => {
    const { text, back } = linesOf(api, [[0, 1000]], false);
    expect(text).toBe("One stops.\nTwo goes on.\nThree\n");
    const at = text.indexOf("goes");
    expect(api.text().slice(...back([at, at + 4]))).toBe("goes");
    expect(api.text().slice(...back([text.indexOf("Three"), text.indexOf("Three") + 5]))).toBe("Three");
    expect(linesOf(api, [[0, 1000]]).text).toContain("\nTitle\n");
  });
  it("takes only what is asked for", () => {
    const from = api.text().indexOf("Two") + 4;
    expect(linesOf(api, [[from, from + 4]]).text).toBe("goes\n");
  });
  it("puts several stretches together, in the order given", () => {
    const two = api.text().indexOf("Two"), { text, back } = linesOf(api, [[0, 3], [two, two + 3]]);
    expect(text).toBe("One\nTwo\n");
    expect(back([4, 7])).toEqual([two, two + 3]);
  });
});
