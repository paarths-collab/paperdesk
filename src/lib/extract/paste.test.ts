// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { extractPasted, textToResult } from "./paste";
import { textToHTML } from "./text";

const LONG = "The harbour was quiet that morning and the boats lay still beside the old wall while the men waited for the tide.";
const span = (t: string, style = "") => `<span style="font-size:11pt;font-weight:400;${style}">${t}</span>`;
const docs = (s: string) => `<b style="font-weight:normal;" id="docs-internal-guid-1">${s}</b><br class="Apple-interchange-newline">`;
const bodyOf = (html: string) => new DOMParser().parseFromString(html, "text/html").body;
const wrap = (s: string, n: number) => s.replace(new RegExp(`(.{1,${n}})(\\s|$)`, "g"), "$1\n").trim();

describe("what writing programs put on the clipboard", () => {
  it("Google Docs: not all bold, its own bold and slanted words kept, no holes, the first line is the title", async () => {
    const r = await extractPasted(docs(`<p>${span("A Morning in Leith")}</p><br /><p>${span("We walked to the harbour. ")}${span("Nobody", "font-weight:700;")}${span(" but an ")}${span("old", "font-style:italic;")}${span(" dog.")}</p><br /><p>${span(LONG)}</p>`));
    expect(r.title).toBe("A Morning in Leith");
    expect(r.html).not.toContain("A Morning in Leith");
    expect(r.html).not.toContain("<br");
    const b = bodyOf(r.html);
    expect([...b.querySelectorAll("strong, b")].map((e) => e.textContent)).toEqual(["Nobody"]);
    expect([...b.querySelectorAll("em, i")].map((e) => e.textContent)).toEqual(["old"]);
  });

  it("Word: its bulleted and numbered paragraphs are lists", async () => {
    const item = (t: string, sign: string) => `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span><span style='mso-list:Ignore'>${sign}<span>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>${t}<o:p></o:p></p>`;
    const r = await extractPasted(`<p class=MsoTitle>Shopping</p><p>Buy these.</p>${item("bread", "·")}${item("milk", "·")}<p>Then this.</p>${item("pay", "1.")}${item("leave", "2.")}<p>·&nbsp;&nbsp;&nbsp;&nbsp; loose</p>`);
    const b = bodyOf(r.html);
    expect([...b.querySelectorAll("ul li")].map((e) => e.textContent?.trim())).toEqual(["bread", "milk", "loose"]);
    expect([...b.querySelectorAll("ol li")].map((e) => e.textContent?.trim())).toEqual(["pay", "leave"]);
    expect(r.html).not.toContain("·");
  });
});

describe("the title of a pasted text", () => {
  const title = async (html: string) => (await extractPasted(html)).title;
  it("is never two lines stuck together", async () => {
    expect(await title("<p>Tea for two</p><p>Leaves need water just off the boil. A short wait helps.</p>")).toBe("Tea for two");
    expect(await title("<div>Tea for two</div><div>Leaves need water.</div>")).toBe("Tea for two");
    expect(await title("<p><b>Tea for two</b></p><p>Leaves need water.</p>")).toBe("Tea for two");
    expect(await title("<p>TRAVEL</p><h1>A Morning in Leith</h1><p>We walked.</p>")).toBe("A Morning in Leith");
    expect(await title("<p>By Ann Writer</p><p>Good tea takes about four minutes. Warm the pot.</p>")).toBe("Good tea takes about four minutes.");
  });
  it("is the first sentence when there is no title line, cut between two words", async () => {
    expect(await title("<p>राम नदी के किनारे रहता था। उसने पानी को देखा।</p>")).toBe("राम नदी के किनारे रहता था।");
    expect(await title("<p>他每天都到河边去看船。早晨的阳光照在水面上。</p>")).toBe("他每天都到河边去看船。");
    const long = await title(`<p>${"word ".repeat(40)}end.</p>`);
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith("word")).toBe(true);
  });
  it("stays in the text when there is nothing else", async () => {
    const r = await extractPasted("<p>Just one line of words</p>");
    expect(r.title).toBe("Just one line of words");
    expect(r.html).toContain("Just one line");
    expect(textToResult("Just one line of words").words).toBe(5); // plain text too, where it looks like a heading
  });
  it("a later heading of a long text is not its title", async () => {
    expect(await title(`<p>${LONG}</p><p>${LONG}</p><h2>What we saw</h2><p>More.</p>`)).toBe(LONG.slice(0, LONG.lastIndexOf(" ", 80)));
  });
});

describe("plain text", () => {
  it("keeps verse and addresses line by line", () => {
    expect(textToHTML("The road goes down to the water,\nthe water goes down to the sea,\nand all that I left in the city\nis coming down after me.")).toBe("<p>The road goes down to the water,<br>the water goes down to the sea,<br>and all that I left in the city<br>is coming down after me.</p>");
    expect(textToHTML("The Old Library\n12 Shore Road\nLeith EH6 6QW")).toContain("12 Shore Road<br>Leith");
  });
  it("makes lists of lines with signs, also right under the words that lead to them", () => {
    expect(textToHTML("here is what I promised:\n1. Bring your notes\n2. Read chapter four\nSee you on Monday!")).toBe("<p>here is what I promised:</p>\n<ol><li>Bring your notes</li><li>Read chapter four</li></ol>\n<p>See you on Monday!</p>");
    expect(textToHTML("- bread\n- milk\n- a loaf that is be-\nside the milk")).toBe("<ul><li>bread</li><li>milk</li><li>a loaf that is be-side the milk</li></ul>");
  });
  it("joins lines that were only wrapped", () => {
    const r = textToResult("The Harbour\nWe walked down to the harbour before eight and sat by\nthe water. Nobody was there, but we waited all the same\nuntil the shops opened.");
    expect(r.title).toBe("The Harbour");
    expect(r.html).toBe("<p>We walked down to the harbour before eight and sat by the water. Nobody was there, but we waited all the same until the shops opened.</p>");
  });
  it("never makes one paragraph of 5,000 words that has line breaks", () => {
    const paragraphs = (html: string) => [...bodyOf(html).querySelectorAll("p")].map((p) => p.textContent!.split(/\s+/).length);
    const oneEach = paragraphs(textToHTML(Array.from({ length: 120 }, () => `${LONG} ${LONG}`).join("\n")));
    expect(oneEach).toHaveLength(120);
    const wrapped = paragraphs(textToHTML(Array.from({ length: 220 }, () => wrap(LONG, 60)).join("\n")));
    expect(Math.max(...wrapped)).toBeLessThan(200);
  });
  it("tells the language", async () => {
    expect(textToResult("राम नदी के किनारे रहता था और वह हर दिन वहाँ जाता था। उसने पानी को देखा।").lang).toBe("hi");
    expect((await extractPasted("<p>राम नदी के किनारे रहता था और वह हर दिन वहाँ जाता था। उसने पानी को देखा।</p>")).lang).toBe("hi");
  });
});
