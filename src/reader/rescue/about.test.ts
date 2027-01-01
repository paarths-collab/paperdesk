// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { create, type KitApi } from "../kit";
import type { Reader } from "../reader";
import { installDomStubs } from "../test-env";
import { backWords, besides, furtherBack, momentOf, wayBack } from "./about";

const long = (about: string, n: number) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i} ${about}. ${"It goes on for a while with ordinary words. ".repeat(6)}</p>`).join("");
const HTML = `<p>It begins here.</p><h2>The storm</h2>${long("about the storm", 12)}<h2>The calm</h2><p>Nothing moved.</p><p>Nobody spoke.</p><h2>After</h2>`;

let api: KitApi;
/** The reader with its eyes on these words, and perhaps a place that was read steadily before. */
function eyes(html: string, at: string | null, steady: string | null = null): Pick<Reader, "api" | "attention"> {
  installDomStubs();
  document.body.innerHTML = `<article>${html}</article>`;
  api = create({ root: document.querySelector("article")!, docId: "d" });
  const place = (words: string | null) => (words === null ? null : api.text().indexOf(words));
  return { api, attention: { exact: () => place(at), steady: () => place(steady) } as Reader["attention"] };
}
const words = (p: readonly [number, number] | undefined) => (p ? api.text().slice(p[0], Math.min(p[1], p[0] + 27)) : undefined);
afterEach(() => { api.destroy(); document.body.innerHTML = ""; });

describe("what a request for help is about", () => {
  it("is the paragraph being read, or the nearest one to a heading", () => {
    expect(momentOf(eyes(HTML, "Nothing moved"))).toMatchObject({ picked: false, passage: { text: "Nothing moved.", section: "The calm" } });
    api.destroy();
    expect(momentOf(eyes(HTML, "The calm"))!.passage.text).toBe("Nothing moved.");
    api.destroy();
    expect(momentOf(eyes(HTML, "After"))!.passage.text).toBe("Nobody spoke.");
  });
  it("is what a part asked for, and what comes after the paragraph being read stays unread", () => {
    const r = eyes(HTML, "Nothing moved"), at = api.text().indexOf("begins"), m = momentOf(r, { offset: at, end: at + 11 })!;
    expect(m).toMatchObject({ picked: true, passage: { text: "begins here" } });
    expect(api.text().slice(0, m.upTo)).toMatch(/Nothing moved\.$/);
  });
  it("doesn't count the paragraph after a table as read while they are in the table", () => {
    const m = momentOf(eyes("<p>Before.</p><table><tbody><tr><td>In the table.</td></tr></tbody></table><p>Still to come.</p>", "In the table"))!;
    expect(api.text().slice(0, m.upTo)).not.toContain("Still to come");
  });
  it("is nothing when there is no text", () => {
    expect(momentOf(eyes("<img alt=''>", null))).toBeNull();
    expect(momentOf({ api: null, attention: null })).toBeNull();
  });
  it("is the last paragraph at the end of an item, whatever the browser finds in the empty space below it", () => {
    const r = eyes("<p>One stops.</p><p>Two goes on.</p><p>Three is the end.</p>", null), [one, , three] = document.querySelectorAll("p");
    const page = document as unknown as Record<"caretPositionFromPoint" | "elementFromPoint", unknown>;
    // The last words are high up on the screen, and further down there is only the window itself.
    page.caretPositionFromPoint = (_: number, y: number) => (y > 500 ? { offsetNode: one.firstChild, offset: 2 } : y > 300 ? { offsetNode: three.firstChild, offset: 2 } : null);
    page.elementFromPoint = (_: number, y: number) => (y > 500 ? document.documentElement : y > 300 ? three : document.body);
    Object.defineProperty(api, "progress", { value: 1 });
    expect(momentOf(r)!.passage.text).toBe("Three is the end.");
    delete page.caretPositionFromPoint; delete page.elementFromPoint;
  });
  it("goes on to the paragraphs around it, past headings, until there are no more", () => {
    const first = momentOf(eyes(HTML, "It begins"))!.passage, next = besides(api, first, 1)!;
    expect(besides(api, first, -1)).toBeNull();
    expect(next.text).toMatch(/^Paragraph 0/);
    expect(besides(api, next, -1)!.text).toBe("It begins here.");
    const last = api.text().indexOf("Nobody spoke");
    expect(besides(api, { start: last, end: last + 13, text: "Nobody spoke.", section: "" }, 1)).toBeNull();
  });
});

describe("the way back after losing the thread", () => {
  const from = (at: string, steady: string | null = null, html = HTML) => { const r = eyes(html, at, steady); return wayBack(r, api.text().indexOf(at)); };
  it("leads to the last place that was read steadily", () => {
    const back = from("Paragraph 9", "Paragraph 6")!;
    expect([words(back.place), back.why]).toEqual(["Paragraph 6 about the storm", "steady"]);
    expect(backWords(back)).toBe("You were reading steadily up to here.");
  });
  it("else to the start of the section, or about a minute back in a long one", () => {
    const near = from("Paragraph 2")!;
    expect([words(near.place), backWords(near)]).toEqual(["Paragraph 0 about the storm", "“The storm” starts here."]);
    api.destroy();
    const far = from("Paragraph 11")!;
    expect([words(far.place), backWords(far)]).toEqual(["Paragraph 6 about the storm", "This is about a minute further up."]);
  });
  it("doesn't lead to where they are, or further on", () => {
    expect(from("Nobody spoke", "Nobody spoke")).toMatchObject({ why: "start", section: "The calm" });
    api.destroy();
    expect(from("Paragraph 2", "Nobody spoke")).toMatchObject({ why: "start", section: "The storm" });
  });
  it("goes further back a section at a time, to the beginning and no further", () => {
    const places: string[] = [];
    for (let at = from("Nobody spoke"); at; at = furtherBack(api, at.place[0])) places.push(`${words(at.place)} | ${backWords(at)}`);
    expect(places).toEqual(["Nothing moved. | “The calm” starts here.", "Paragraph 0 about the storm | “The storm” starts here.", "It begins here. | This is the beginning."]);
  });
  it("works in a text without headings", () => {
    expect(backWords(from("Two goes", null, "<p>One stops.</p><p>Two goes on.</p>")!)).toBe("This is the beginning.");
  });
});
