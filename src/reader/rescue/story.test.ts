// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { textKey } from "../../lib/once";
import type { Highlight, Kept } from "../../lib/types";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { asNote, explainAsk, explainSpot, recapAsk, visualAsk, WAYS, withPassage, PASSAGE_MAX } from "./ask";
import { articleContext, type Share } from "../../lib/aiContext";
import type { AiHelp } from "../aiHelp";
import { recapKey, recapNear, storySoFar, whereWords } from "./story";

const para = (about: string, n: number) => `<p>${Array.from({ length: n }, (_, i) => `The ${about} was the reason that number ${i} of the ${about} stories mattered so much to them.`).join(" ")}</p>`;
const HTML = `${para("harbour", 4)}<h2>The storm</h2>${para("storm", 4)}<h2>The secret</h2>${para("secret", 4)}`;
let api: KitApi;
const show = (html: string, highlights: Highlight[] = []) => { installDomStubs(); document.body.innerHTML = `<article>${html}</article>`; api = create({ root: document.querySelector("article")!, docId: "d", highlights }); return api; };
afterEach(() => api.destroy());
const hl = (id: string, words: string, color: string): Highlight => ({ id, docId: "d", start: 0, end: 0, text: words, prefix: "", suffix: "", section: "", color, note: "", created: 1, updatedAt: 1, deleted: false });

describe("the story so far", () => {
  it("tells only what was read, the latest last", () => {
    show(HTML);
    const upTo = api.text().indexOf("number 2 of the storm"), s = storySoFar(api, upTo);
    expect([s.section, s.enough]).toEqual(["The storm", true]);
    expect(s.parts.map((p) => [p.title, p.now])).toEqual([["", false], ["The storm", true]]);
    for (const [a, b] of s.parts.flatMap((p) => p.places)) { expect(b).toBeLessThanOrEqual(upTo); expect(api.text().slice(a, b)).toMatch(/^The .*\.$/); }
    expect(JSON.stringify(s.parts)).not.toContain("secret");
  });
  it("doesn’t call the part before the one they’re in when theirs has only just begun", () => {
    show(HTML);
    const s = storySoFar(api, api.text().indexOf("The secret") + 14);
    expect([s.section, s.parts.map((p) => [p.title, p.now])]).toEqual(["The secret", [["The storm", false]]]);
  });
  it("puts the important highlights first, then the latest, and none from further on", () => {
    show(HTML, [hl("a", "number 0 of the harbour", "yellow"), hl("b", "number 1 of the harbour", "blue"), hl("c", "number 2 of the harbour", "blue"), hl("d", "number 0 of the storm", "yellow"), hl("e", "number 1 of the secret", "yellow")]);
    const s = storySoFar(api, api.text().indexOf("The secret"));
    expect(s.marked.map((h) => h.id)).toEqual(["a", "d", "b", "c"]);
  });
  it("copes with the very beginning, no headings and an empty item", () => {
    show(HTML);
    expect(storySoFar(api, 60)).toMatchObject({ section: "", minutes: 0, enough: false });
    api.destroy();
    show("<p>Good tea takes about four minutes.</p>");
    expect(storySoFar(api, 30)).toMatchObject({ section: "", enough: false, marked: [] });
    api.destroy();
    show("");
    expect(storySoFar(api, 0)).toMatchObject({ enough: false, parts: [] });
  });
  it("shows the last lines of a poem or a list, which has no full sentences", () => {
    const lines = Array.from({ length: 24 }, (_, i) => `the tide came in for time number ${i}`);
    show(`<h2>Tides</h2>${lines.map((l) => `<p>${l}</p>`).join("")}<p>and then the end</p>`);
    const upTo = api.text().indexOf("and then the end"), s = storySoFar(api, upTo);
    expect(s.parts.map((p) => p.places.map(([a, b]) => api.text().slice(a, b).trim()))).toEqual([lines.slice(-3)]);
  });
  it("says where they are in minutes, not in percentages", () => {
    expect(whereWords({ section: "The storm", minutes: 1 })).toBe("You’re in “The storm”, about 1 minute in.");
    expect(whereWords({ section: "", minutes: 0 })).toBe("You’re just at the start.");
    expect(whereWords({ section: "The storm", minutes: 0 })).toBe("You’re in “The storm”, less than a minute in.");
    expect(whereWords({ section: "", minutes: 132 })).toBe("You’re about 2 hours 10 minutes in.");
    expect(whereWords({ section: "", minutes: 61 })).toBe("You’re about 1 hour in.");
  });
});

describe("a kept recap", () => {
  const text = "word ".repeat(3000), row = (upTo: number, key = recapKey(text, upTo)): Kept => ({ id: `${upTo}`, docId: "d", kind: "recap", key, data: "…", by: "", updatedAt: 1, deleted: false } as Kept);
  it("is used again here and a little further on, but never before the place it was written for", () => {
    const rows = [row(1000), row(5000), row(5400), row(9000)];
    expect(recapNear(rows, text, 5400)?.id).toBe("5400");
    expect(recapNear(rows, text, 6000)?.id).toBe("5400");
    expect(recapNear(rows, text, 5200)?.id).toBe("5000");
    expect(recapNear(rows, text, 4000)).toBeUndefined();
    expect(recapNear(rows, text, 8000)).toBeUndefined();
  });
  it("isn't used when the text has changed", () => expect(recapNear([row(5000, "5000:other")], text, 5000)).toBeUndefined());
});

describe("what goes to the AI", () => {
  const text = `${"Before it. ".repeat(3000)}The passage itself. ${"After it. ".repeat(3000)}`, start = text.indexOf("The passage"), p = { start, end: start + 19, text: "The passage itself.", section: "Middle" };
  const help = (share: Share): Pick<AiHelp, "context"> => ({ context: (about) => articleContext(share, { title: "T", text, ...about }) });
  it("is the passage first, then about three pages before it, and nothing that wasn't read", () => {
    for (const share of ["all", "part"] as const) {
      const [first, near, ...rest] = withPassage(help(share), p, 0);
      expect(first).toMatchObject({ label: "Selected passage", text: p.text, title: "Middle" });
      expect(near.text).toContain("Before it.");
      expect(near.text).not.toContain("After it");
      expect(near.text.length).toBeLessThan(8100);
      expect(near.label).toMatch(/^Part of /);
      expect(rest).toEqual([]);
    }
  });
  it("is only the passage when that is all that may be sent", () => {
    for (const w of WAYS) expect(explainAsk(help("passage"), p, text.length, w).context).toEqual([{ label: "Selected passage", title: "Middle", text: p.text }]);
    expect(visualAsk(help("passage"), p, 0, false).context).toHaveLength(1);
  });
  it("doesn't send a whole part twice", () => expect(visualAsk(help("all"), p, 0, true).context).toHaveLength(1));
  it("is cut when the passage is very long", () => expect(withPassage(help("passage"), { ...p, text: "x".repeat(50_000) }, 0)[0].text).toHaveLength(PASSAGE_MAX));
  it("ends where they stopped for a recap", () => {
    const [c, ...rest] = recapAsk(help("all"), start, "Middle").context!;
    expect(c.text).not.toContain("The passage");
    expect(rest).toEqual([]);
  });
  it("has the beginning and the last pages of a long recap, also when the paragraphs are very long", () => {
    const line = (n: number) => `Line ${n}: the river had risen by this many fingers in the night and nobody slept.`, lines = Array.from({ length: 2000 }, (_, i) => line(i + 1));
    for (const html of [lines.map((l) => `<p>${l}</p>`).join(""), `<p>${lines.join("<br>")}</p>`, `<p>${lines.join(" ")}</p>`]) {
      show(html);
      const [c, ...rest] = recapAsk({ ...help("all"), share: "all", context: (about) => articleContext("all", { title: "T", text: api.text(), ...about }) }, api.text().indexOf("Line 1801:"), "", api).context!;
      expect(c.label).toBe("Pieces of everything read so far, in order");
      expect(c.text).toMatch(/^Line 1:/);
      expect(c.text).toContain("Line 1800:");
      expect(c.text.split("\n[…]\n")).toHaveLength(5);
      expect(c.text).not.toContain("Line 1801:");
      expect(rest).toEqual([]);
      api.destroy();
    }
  });
  it("stays short enough for one request", () => { for (const w of WAYS) expect(w.prompt.length).toBeLessThan(400); });
});

describe("answers that are kept", () => {
  it("belong to their words and their way of explaining", () => {
    const p = { start: 40, end: 59, text: "The passage itself.", section: "" };
    expect(explainSpot("d", p, WAYS[0])).toEqual({ docId: "d", kind: "explain", key: `40:simple:${textKey(p.text)}` });
    expect(new Set(WAYS.map((w) => explainSpot("d", p, w).key)).size).toBe(WAYS.length);
  });
  it("say in a note that an AI wrote them, without formatting marks", () => {
    expect(asNote(WAYS[4], "- **attention**: where your mind is\n- **resource**: what you have")).toBe("Key words (written by AI):\n- attention: where your mind is\n- resource: what you have");
  });
});
