// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { layout, type Look } from "./diagram";
import { outline, short } from "./outline";
import { cutAt, inPieces, keyWords, linesOf, strongTerms } from "./pieces";

const cut = (text: string, lang?: string) => inPieces(text, lang).map((s) => s.map((p) => text.slice(...p)));

describe("a passage in short pieces", () => {
  it("begins a new line at each idea", () => {
    expect(cut("Attention is a limited resource, and it is pulled about by whatever is newest, loudest or most worrying. It passes.")).toEqual([
      ["Attention is a limited resource,", "and it is pulled about by whatever is newest, loudest or most worrying."], ["It passes."],
    ]);
    expect(cut("The first is to make the next step tiny: one paragraph, or five minutes.")).toEqual([["The first is to make the next step tiny:", "one paragraph, or five minutes."]]);
  });
  it("keeps together what belongs together: lists, brackets, “as if”, short sentences", () => {
    expect(cut("The boat from the mainland brought flour, oil and a boy who asked too many questions.")).toEqual([["The boat from the mainland brought flour, oil and a boy", "who asked too many questions."]]);
    expect(cut("Old Tomas said little, but he watched the water as if it owed him something.")).toEqual([["Old Tomas said little,", "but he watched the water", "as if it owed him something."]]);
    expect(cut("They left the island (because the boat, which was old, had begun to leak) before the winter came.")[0].filter((x) => x.includes("(") !== x.includes(")"))).toEqual([]);
    expect(cut("It was late, but fine.")).toEqual([["It was late, but fine."]]);
  });
  it("loses no word and makes none up", () => {
    const text = "Dr. Smith, who has measured this for 3.5 years, describes it as “reading with the lights off.” When the light moves away from the page, reading carries on; understanding stops — and nobody notices.\nएक समय चुनें और उसी समय पढ़ें, क्योंकि धीरे-धीरे यह आसान हो जाता है।";
    expect(inPieces(text).flat().map((p) => text.slice(...p)).join(" ")).toBe(text.replace(/\n/g, " "));
    expect(cut("")).toEqual([]);
    expect(cut(" \n ")).toEqual([]);
  });
  it("copes with a sentence as long as a page", () => {
    const text = `${Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ")}.`;
    expect(cut(text).flat().join(" ")).toBe(text);
  });
});

describe("the key words of a passage", () => {
  const around = "Memory needs gaps. A gap makes memory work. Without gaps, memory fades. Gulls went quiet.";
  it("are what the text around it keeps coming back to", () => {
    expect(keyWords("A gap makes memory work.", around)).toEqual(["memory"]);
    expect(strongTerms("Nobody spoke. Nobody moved. Everybody knew the island.", 5)).not.toContain("Nobody");
    expect(strongTerms("They worked and worked. It works. The engine turned.", 5)).toEqual(["engine"]);
  });
  it("are not made up for a sentence or two that have none", () => {
    expect(keyWords("Everything went on as it was before, and nobody in the whole kitchen answered.", around)).toEqual([]);
    expect(keyWords("Drink it slowly.", "Warm the pot. Pour the water. Drink it slowly.")).toEqual([]);
  });
  it("are found in the singular and the plural, as whole words", () => {
    expect(cutAt("Gaps and the gap, not a gaping hole.", ["gap"])).toEqual(["", "Gaps", " and the ", "gap", ", not a gaping hole."]);
    expect(cutAt("Two gaps", ["gaps"])).toEqual(["Two ", "gaps", ""]);
    expect(cutAt("हर दिन थोड़ा, दिनों बाद", ["दिन"])).toEqual(["हर ", "दिन", " थोड़ा, दिनों बाद"]);
    expect(cutAt("Costs (up) c++ [x]", ["c++"])).toEqual(["Costs (up) ", "c++", " [x]"]);
    expect(cutAt("Nothing marked", [])).toEqual(["Nothing marked"]);
  });
});

describe("an outline without AI", () => {
  const text = "Memory needs gaps between one time and the next. It fades without them.\nA gap makes every memory a little stronger than before. Nobody knows quite why.\nTesting yourself is the strongest of all these habits. Psychologists call this the testing effect.\n";
  it("has the title in the middle and the text's own sentences around it", () => {
    const d = outline("What helps", text)!;
    expect(d.kind).toBe("map");
    expect(d.nodes[0]).toMatchObject({ label: "What helps" });
    expect(d.nodes.length).toBeGreaterThan(3);
    for (const n of d.nodes.slice(1)) expect(text).toContain(n.note.replace(/…$/, ""));
    expect(d.nodes.map((n) => n.label.toLowerCase())).toContain("memory");
    // In the order of the text, each sentence once.
    const places = d.nodes.slice(1).map((n) => text.indexOf(n.note.replace(/…$/, "")));
    expect(places).toEqual([...new Set(places)].sort((a, b) => a - b));
    const look: Look = { width: 346, size: 16, measure: (t, size) => t.length * size * 0.5 };
    expect(layout(d, look)!.boxes).toHaveLength(d.nodes.length);
  });
  it("uses what there is in a short text, and says when there is too little", () => {
    expect(outline("Tea", "Warm the pot. Pour the water.")!.nodes.map((n) => n.note)).toEqual(["", "Warm the pot.", "Pour the water."]);
    expect(outline("Tea", "Warm the pot.")).toBeNull();
    expect(outline("Tea", "")).toBeNull();
  });
  it("shortens a long sentence where it can take a breath", () => {
    expect(short("People who close the book and try to remember do better, although rereading feels more useful.", 70)).toBe("People who close the book and try to remember do better…");
    expect(short("short  one")).toBe("short one");
    expect(short("x".repeat(300))).toHaveLength(151);
  });
});

describe("a part of the item on lines", () => {
  let api: KitApi;
  beforeEach(() => {
    installDomStubs();
    document.body.innerHTML = "<article><p>One stops.</p><p>Two goes on.</p><h2>Title</h2><ul><li>Three</li><li>  </li></ul></article>";
    api = create({ root: document.querySelector("article")!, docId: "d" });
  });
  afterEach(() => api.destroy());
  it("puts every paragraph on its own line and knows the way back", () => {
    const { text, back } = linesOf(api, 0, 1000);
    expect(text).toBe("One stops.\nTwo goes on.\nThree\n");
    const at = text.indexOf("goes");
    expect(api.text().slice(...back([at, at + 4]))).toBe("goes");
    expect(api.text().slice(...back([text.indexOf("Three"), text.indexOf("Three") + 5]))).toBe("Three");
    expect(linesOf(api, 0, 1000, true).text).toContain("\nTitle\n");
  });
  it("takes only what is asked for", () => {
    const from = api.text().indexOf("Two") + 4;
    expect(linesOf(api, from, from + 4).text).toBe("goes\n");
  });
});
