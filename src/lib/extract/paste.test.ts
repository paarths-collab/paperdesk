// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { extractPasted, linesToPaste, textToResult, tidyPasted } from "./paste";
import { sanitizeArticle } from "./sanitize";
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

describe("line breaks in what is pasted", () => {
  const lines = "The road goes down<br>the light goes with it<br>slowly to the sea";
  it("are kept between loose lines that stand beside a block", async () => {
    for (const html of [`<h1>The Road at Dusk</h1>${lines}`, `<div>Hi all</div>${lines}`, `<ul><li>one</li></ul>\n${lines}`, `${lines}<div>After.</div>`]) {
      const r = await extractPasted(html);
      expect(r.html).toContain("The road goes down<br>the light goes with it<br>slowly to the sea");
      expect(r.text).not.toContain("downthe");
    }
  });
  it("go when they only stand between paragraphs", async () => {
    const r = await extractPasted("<p>One.</p><br>\n<br><p>Two.</p><br><br><br>");
    expect(r.html).not.toContain("<br");
  });
});

describe("a short message with a signature", () => {
  it("keeps the signature and takes its title from the first line", () => {
    const one = textToResult("Remember to ring the clinic tomorrow.\n\nSam");
    expect(one.title).toBe("Remember to ring the clinic tomorrow.");
    expect(one.text).toContain("Sam");
    const two = textToResult("Hi Ann,\n\nCan you bring the blue book on Friday?\n\nThanks\n\nSam");
    expect(two.title).toBe("Hi Ann,");
    expect(two.text).toContain("Thanks");
    expect(two.text).toContain("Sam");
  });
});

describe("a longer footer and a byline", () => {
  it("leave the sign-off of a message where it is", async () => {
    for (const [first, rest] of [
      ["See you on Friday at nine.", ["Best regards", "Sam Miller", "Harbour Office, 12 Quay Street, Leith. Phone 0131 555 0100."]],
      ["Yes, that works.", ["Thanks", "Sam", "Sent from my phone, so please forgive the spelling."]],
    ] as const) {
      const text = [first, ...rest].join("\n\n");
      // Add → Paste makes HTML of plain text first, with its short lines marked; sharing doesn't.
      for (const r of [textToResult(text), await extractPasted(linesToPaste(text))]) {
        expect(r.title).toBe(first);
        for (const line of [first, ...rest]) expect(r.text).toContain(line);
      }
    }
  });
  it("is still known for plain text after the box has been cleaned and edited, and the mark is not saved", async () => {
    const box = sanitizeArticle(tidyPasted(linesToPaste("See you on Friday at nine.\n\nThanks\n\nSam"))).replace("nine.", "ten.");
    const r = await extractPasted(box);
    expect(r.title).toBe("See you on Friday at ten.");
    expect(r.text).toContain("Thanks");
    expect(r.html).not.toContain("plain-line");
  });
  it("don't take the place of a real heading with little under it", async () => {
    const r = await extractPasted("<p>By Ann Writer, 12 May 2024, Travel section</p><h1>The Road</h1><p>It goes down.</p>");
    expect(r.title).toBe("The Road");
  });
});

describe("very long plain text", () => {
  const paragraphs = (html: string) => [...bodyOf(html).querySelectorAll("p")].map((p) => p.textContent!.split(/\s+/).length);
  const talk = "so today we are going to talk about the way that people read and what they do";
  it("of 20,000 lines takes no time to speak of", () => {
    const n = 20_000, each = (f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join("\n");
    const from = performance.now();
    for (const text of [each(() => talk), each(() => `- ${talk}.`), each(() => `1. ${talk}`), each((i) => (i === n - 1 ? `${talk} and ${talk}` : "A short one")), each((i) => `${(i % 2) + 1}. ${i % 2 ? "Two" : "One"}\nThen.`)]) textToHTML(text);
    expect(performance.now() - from).toBeLessThan(8_000);
    expect(() => textToHTML(Array.from({ length: 200_000 }, () => "word").join("\n"))).not.toThrow();
  }, 60_000);
  it("is cut where a sentence ends, also when none ends where a line does", () => {
    const some = [
      "The harbour was quiet that morning and the boats lay still beside the long wall.",
      "Nobody spoke for a while, because there was nothing that anybody wanted to say about the night before.",
      "She waited.",
      "When the tide came in at last, the children ran down the steps with their shoes in their hands and their coats open, and the old man who kept the lamp called after them that the stones were slippery.",
      "He was right, of course.",
      "It took Mr. Hale an hour to reach the point, where the wind was stronger and the birds stood in rows along the edge of the water.",
      "What they found there was not what they had expected to find.",
    ];
    for (let seed = 1; seed <= 5; seed++) {
      let n = seed, words = 0;
      const said: string[] = [];
      while (words < 5000) {
        n = (n * 1103515245 + 12345) % 2147483648;
        const one = some[Math.floor(n / 256) % some.length];
        said.push(one);
        words += one.split(" ").length;
      }
      const text = said.join(" ");
      for (const width of [36, 44, 60, 72]) {
        const html = textToHTML(wrap(text, width)), got = [...bodyOf(html).querySelectorAll("p")].map((p) => p.textContent!);
        expect(got.filter((p) => !/[.!?]$/.test(p) || /Mr\.$/.test(p))).toEqual([]);
        expect(Math.max(...paragraphs(html))).toBeLessThan(450);
        expect(got.join(" ")).toBe(text);
      }
    }
  });
  it("of 5,000 words is never one paragraph, however narrow it was wrapped", () => {
    const sentences = Array.from({ length: 230 }, () => LONG).join(" "), unmarked = sentences.replace(/\./g, "");
    for (const text of [sentences, unmarked]) for (const width of [36, 40, 44, 60]) {
      const got = paragraphs(textToHTML(wrap(text, width)));
      expect(Math.max(...got)).toBeLessThan(500);
    }
    const hindi = paragraphs(textToHTML(wrap("राम नदी के किनारे रहता था और वह हर दिन वहाँ जाता था। ".repeat(400), 40)));
    expect(Math.max(...hindi)).toBeLessThan(500);
    const poem = textToHTML(Array.from({ length: 200 }, () => "The road goes down to the water,").join("\n"));
    expect(poem.match(/<br>/g)!.length).toBeGreaterThan(190);
    expect(Math.max(...paragraphs(poem))).toBeLessThan(500);
  });
});

describe("the page's own headings", () => {
  it("is the title under a line that ends like a sentence", async () => {
    for (const lead of ["Updated 12 May 2024, 3:15 p.m.", "Long read?", "Our reporter walked the coast for a week."]) {
      for (const h of ["h2", "h3", "h4"]) {
        const r = await extractPasted(`<p>${lead}</p><${h}>The Road</${h}><p>${LONG} ${LONG}</p>`);
        expect(r.title).toBe("The Road");
        expect(r.text).toContain(lead);
      }
    }
  });
});

describe("Arabic and Urdu", () => {
  const ask = "هل يمكن أن نلتقي يوم الجمعة القادم في الساعة التاسعة صباحا أمام مكتب الميناء القديم؟";
  const say = "ہم جمعہ کو صبح نو بجے بندرگاہ کے پرانے دفتر کے سامنے آپ سے ضرور ملیں گے۔";
  it("end a sentence where the title is chosen", async () => {
    for (const first of [ask, say, "کیا آپ آئیں گے؟"]) {
      const text = [first, "شکریہ", "سام", LONG].join("\n\n");
      for (const r of [textToResult(text), await extractPasted(linesToPaste(text))]) {
        expect(first.startsWith(r.title)).toBe(true);
        expect(r.text).toContain("شکریہ");
        expect(r.text).toContain(first);
      }
    }
    expect((await extractPasted(`<p>${say} ${say}</p>`)).title).toBe(say);
    expect((await extractPasted("<p>کیا آپ آئیں گے؟ ہم انتظار کریں گے۔</p>")).title).toBe("کیا آپ آئیں گے؟");
  });
  it("end a sentence where a long text is cut into paragraphs", () => {
    for (const some of [["اس صبح بندرگاہ خاموش تھی اور کشتیاں لمبی دیوار کے پاس کھڑی تھیں۔", say], [ask, "هل رأيت القوارب بجانب الجدار الطويل في ذلك الصباح الهادئ؟"]]) {
      const text = Array.from({ length: 200 }, (_, i) => some[(i * i + i / 3 | 0) % 2]).join(" ");
      for (const width of [36, 60, 72]) {
        const got = [...bodyOf(textToHTML(wrap(text, width))).querySelectorAll("p")].map((p) => p.textContent!);
        expect(got.length).toBeGreaterThan(5);
        expect(got.filter((p) => !/[؟۔]$/.test(p))).toEqual([]);
        expect(got.join(" ")).toBe(text);
      }
    }
  });
});
