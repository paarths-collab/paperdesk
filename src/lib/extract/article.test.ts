// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";


import { ReaderError } from "../types";
import { isPreviewOnly, measure, parsePage, pickBetter, recall, runReadability, type Candidate } from "./article";
import { extractArticle, extractPasted, textToResult } from "./index";

const sentence = (i: number) => `Sentence number ${i} tells the reader something new about the island and its growers, in plain words.`;
const body = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `<p>${sentence(from + i * 3)} ${sentence(from + i * 3 + 1)} ${sentence(from + i * 3 + 2)}</p>`).join("\n");

function page({ ld = {}, extra = "", tail = "" }: { ld?: object; extra?: string; tail?: string } = {}) {
  return `<!doctype html><html><head><title>The Island Story | Example News</title>
    <meta property="og:site_name" content="Example News"><meta property="og:image" content="/lead.jpg"><meta property="og:type" content="article">
    <script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", headline: "The Island Story", author: { name: "Ann Lee" }, datePublished: "2026-11-08T10:00:00Z", ...ld })}</script>
    </head><body><header><nav><a href="/">Home</a><a href="/world">World</a></nav></header>
    <main><article><h1>The Island Story</h1>
    <p class="byline">By Ann Lee</p>
    <figure><img src="/photos/w_640,c_limit/a.jpg" alt="A greenhouse."><figcaption><span class="caption__text">Rows of plants in the greenhouse.</span> <span>Photograph: Jo Bloggs</span></figcaption></figure>
    ${body(12)}
    <p>The best pick is the <a rel="sponsored" href="https://shop.example/x">Audioengine A2+ for $269</a>, which sounds great.</p>
    ${extra}
    ${body(4, 100)}
    ${tail}
    </article></main><footer><p>© 2026 Example News. All rights reserved.</p></footer></body></html>`;
}

describe("extractArticle", () => {
  it("resolves relative links against the page's own <base href>, and keeps links within the page", async () => {
    const extra = `<p>${sentence(500)} See <a href="notes/one">note one</a>, <a href="https://www.example.com/deep/story#top">the top</a> and <a href="//other.example/x">another site</a>. ${sentence(501)}</p>`;
    const html = page({ extra }).replace("<head>", '<head><base href="/library/">');
    const r = await extractArticle(html, "https://www.example.com/deep/story");
    expect(r.url).toBe("https://www.example.com/deep/story");
    expect(r.html).toContain('href="https://www.example.com/library/notes/one"');
    expect(r.html).toContain('href="https://other.example/x"');
    expect(r.html).not.toContain("https://www.example.com/deep/story#top");
    // A base that isn't a web address is ignored.
    const odd = await extractArticle(page({ extra }).replace("<head>", '<head><base href="javascript:alert(1)">'), "https://www.example.com/deep/story");
    expect(odd.html).toContain('href="https://www.example.com/deep/notes/one"');
  });

  it("keeps a formula's value in an article that gives no TeX for it", async () => {
    const extra = `<p>${sentence(500)} Take <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> of it.</p><math display="block"><msup><mi>x</mi><mn>2</mn></msup></math>`;
    const r = await extractArticle(page({ extra }), "https://www.example.com/sums");
    expect(r.text).toContain("Take 1/2 of it.");
    expect(r.text).toContain("x²");
  });

  it("gives an article and a pasted text their language, so that they are said in it", async () => {
    const french = "<p>Le bateau est parti ce matin et la mer est calme dans le port pour la nuit qui vient avec nous.</p>".repeat(8);
    expect((await extractArticle(`<html lang="fr"><body><article><h1>La mer</h1>${french}</article></body></html>`, "https://www.example.com/mer")).lang).toBe("fr");
    expect((await extractPasted(french)).lang).toBe("fr");
    expect(textToResult("नदी के किनारे एक पुराना घर था और उसमें एक बूढ़ा आदमी रहता था।").lang).toBe("hi");
  });

  it("extracts the article with metadata from JSON-LD, the sponsored words and the real caption", async () => {
    const r = await extractArticle(page(), "https://www.example.com/world/island");
    expect(r.title).toBe("The Island Story");
    expect(r.author).toBe("Ann Lee");
    expect(r.published).toBe("2026-11-08T10:00:00Z");
    expect(r.siteName).toBe("Example News");
    expect(r.url).toBe("https://www.example.com/world/island");
    expect(r.leadImage).toBe("https://www.example.com/lead.jpg");
    expect(r.text).toContain("Audioengine A2+ for $269");
    expect(r.text).toContain("Sentence number 110");
    expect(r.html).toContain('src="https://www.example.com/photos/w_640,c_limit/a.jpg"');
    expect(r.html).toContain("Rows of plants in the greenhouse. Photograph: Jo Bloggs");
    expect(r.html).not.toMatch(/<script|<nav|All rights reserved/);
    expect(r.words).toBeGreaterThan(300);
    expect(r.previewOnly).toBe(false);
    expect(r.extractor).toMatch(/^(defuddle@0\.19\.6|readability@0\.6\.0)$/);
    expect(r).not.toHaveProperty("candidates");
  });

  it("keeps a page's own list of contents working", async () => {
    const extra = `<ul><li><a href="#food">On food</a></li><li><a href="#boats">On boats</a></li></ul><h2 id="food">Food on the island</h2><p>${"The baker opens early and closes when the bread is gone. ".repeat(8)}</p><h2 id="boats">The boats</h2><p>${"Two boats run each day when the weather allows them to. ".repeat(8)}</p>`;
    const r = await extractArticle(page({ extra }), "https://www.example.com/world/island"), out = new DOMParser().parseFromString(r.html, "text/html");
    const lead = [...out.querySelectorAll('a[href^="#"]')].map((a) => out.getElementById(a.getAttribute("href")!.slice(1))?.textContent?.trim());
    expect(lead).toEqual(["Food on the island", "The boats"]);
  });

  it.each(["li", "p"])("leads to the headings when the entries of the list (%s) have the same words", async (tag) => {
    const list = `<${tag}><a href="#tea">Tea</a></${tag}><${tag}><a href="#price">The price</a></${tag}>`;
    const extra = `${tag === "li" ? `<ul>${list}</ul>` : list}<h2 id="tea">Tea</h2><p>${"The kettle is on from early in the morning until dark. ".repeat(8)}</p><h2 id="price">The price</h2><p>${"A cup costs little and the second one costs nothing at all. ".repeat(8)}</p>`;
    const r = await extractArticle(page({ extra }), "https://www.example.com/world/island"), out = new DOMParser().parseFromString(r.html, "text/html");
    const lead = [...out.querySelectorAll('a[href^="#"]')].map((a) => out.getElementById(a.getAttribute("href")!.slice(1)));
    expect(lead.map((e) => [e?.tagName, e?.textContent?.trim()])).toEqual([["H2", "Tea"], ["H2", "The price"]]);
  });

  it("trims a newsletter box at the end", async () => {
    const r = await extractArticle(page({ tail: `<div class="promo"><p>Sign up for our daily newsletter.</p><p>Enter your email</p></div>` }), "https://example.com/a");
    expect(r.text).not.toMatch(/newsletter|Enter your email/);
  });

  it("does not call a full article a preview just because the page says it isn't free", async () => {
    const r = await extractArticle(page({ ld: { isAccessibleForFree: false } }), "https://example.com/a");
    expect(r.previewOnly).toBe(false);
  });

  it("marks a real teaser as a preview", async () => {
    const teaser = `<!doctype html><html><head><title>Big deals</title><script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", headline: "Big deals", isAccessibleForFree: false })}</script></head>
      <body><article><h1>Big deals</h1><p>${sentence(1)} ${sentence(2)}</p><p>${sentence(3)} ${sentence(4)}</p></article></body></html>`;
    const r = await extractArticle(teaser, "https://example.com/deals");
    expect(r.previewOnly).toBe(true);
    expect(r.notes.join(" ")).toMatch(/preview/i);
  });

  it("throws blocked for a challenge page", async () => {
    const html = `<html><head><title>Just a moment...</title></head><body><p>Enable JavaScript and cookies to continue</p></body></html>`;
    await expect(extractArticle(html, "https://example.com/x")).rejects.toMatchObject({ code: "blocked" });
  });

  it("throws no-article for an empty page", async () => {
    const err = await extractArticle(`<html><head><title>App</title></head><body><div id="root"></div></body></html>`, "https://example.com/app").catch((e) => e);
    expect(err).toBeInstanceOf(ReaderError);
    expect(err.code).toBe("no-article");
  });

  it("falls back to the post text on JavaScript-only pages", async () => {
    const html = `<html><head><title>@someone on Social</title><meta property="og:description" content="Short.">
      <script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", text: "The whole post is right here, with more than a dozen words in it to read." })}</script></head>
      <body><div id="root"></div><noscript><p>Enable JavaScript to use this app.</p></noscript></body></html>`;
    const r = await extractArticle(html, "https://social.example/post/1");
    expect(r.text).toBe("The whole post is right here, with more than a dozen words in it to read.");
    // Defuddle reads schema.org text itself; otherwise the fallback does.
    expect(["page-metadata", "defuddle@0.19.6"]).toContain(r.extractor);
  });
});

describe("choosing between the extractors", () => {
  // Distinct words per sentence (numbers alone don't make blocks different to the scorer).
  const word = (i: number) => String(i).replace(/\d/g, (d) => "abcdefghij"[+d]);
  const sentence = (i: number) => `Sentence ${word(i)} tells the reader something new about ${word(i * 7 + 3)} growers, in plain words.`;
  const body = (n: number) => Array.from({ length: n }, (_, i) => `<p>${sentence(i * 3)} ${sentence(i * 3 + 1)} ${sentence(i * 3 + 2)}</p>`).join("\n");
  const cand = (name: "defuddle" | "readability", html: string, ref = ""): Candidate => {
    const text = new DOMParser().parseFromString(`<body>${html}`, "text/html").body.textContent || "";
    const quality = measure(html, text, ref);
    return { name, html, text, words: quality.words, quality, title: "", author: "", published: "", siteName: "", image: "", embeds: 0 };
  };
  it("keeps Defuddle on a tie and switches only when Readability is clearly better", () => {
    const d = cand("defuddle", body(10));
    expect(pickBetter(d, cand("readability", body(10)))!.name).toBe("defuddle");
    expect(pickBetter(cand("defuddle", body(3)), cand("readability", body(12)))!.name).toBe("readability");
    expect(pickBetter(null, d)!.name).toBe("defuddle");
  });
  it("scores coverage of the JSON-LD articleBody", () => {
    const ref = Array.from({ length: 30 }, (_, i) => sentence(i)).join(" ");
    const full = cand("readability", body(10), ref);
    const half = cand("defuddle", body(5), ref);
    expect(full.quality.coverage).toBeGreaterThan(0.9);
    expect(half.quality.coverage!).toBeLessThan(0.6);
    expect(pickBetter(half, full)!.name).toBe("readability");
  });
  it("penalizes link lists and an empty closing heading", () => {
    const links = Array.from({ length: 20 }, (_, i) => `<li><a href="/${i}">${sentence(i)}</a></li>`).join("");
    expect(measure(`<ul>${links}</ul>`, "", "").linkDensity).toBeGreaterThan(0.9);
    const a = measure(body(8) + "<h2>References</h2>", "", "");
    const b = measure(body(8), "", "");
    expect(a.score).toBeLessThan(b.score);
  });
  it("measures recall of a reference text", () => {
    expect(recall("one two three four five", "zero one two three four five six")).toBe(1);
    expect(recall("one two three four five", "nothing like it")).toBe(0);
  });
});

describe("isPreviewOnly", () => {
  it("needs a not-free flag plus short text, or paywall wording at the end", () => {
    expect(isPreviewOnly({ notFree: true, articleBodyWords: 1000, wordCount: 0 }, "x", 900)).toBe(false);
    expect(isPreviewOnly({ notFree: true, articleBodyWords: 1000, wordCount: 0 }, "x", 300)).toBe(true);
    expect(isPreviewOnly({ notFree: true, articleBodyWords: 0, wordCount: 0 }, "x", 97)).toBe(true);
    expect(isPreviewOnly({ notFree: true, articleBodyWords: 0, wordCount: 0 }, "x", 1100)).toBe(false);
    expect(isPreviewOnly({ notFree: false, articleBodyWords: 0, wordCount: 0 }, "x", 97)).toBe(false);
    expect(isPreviewOnly({ notFree: false, articleBodyWords: 0, wordCount: 0 }, "Some text. Subscribe to continue reading.", 200)).toBe(true);
  });
});

describe("extractPasted and textToResult", () => {
  it("cleans pasted HTML, keeps a working image src and takes the title from the first heading", async () => {
    const r = await extractPasted(`<h2>My Pasted Story</h2><p style="color:red">First paragraph here.</p><img src="https://cdn.a.com/real.jpg" data-src="relative/lazy.jpg"><img src="//cdn.a.com/b.jpg"><script>x()</script>`, "https://www.a.com/story?utm_source=x");
    expect(r.title).toBe("My Pasted Story");
    expect(r.html).not.toContain("My Pasted Story");
    expect(r.html).toContain('src="https://cdn.a.com/real.jpg"');
    expect(r.html).toContain('src="https://cdn.a.com/b.jpg"');
    expect(r.html).not.toMatch(/script|style=/);
    expect(r.siteName).toBe("a.com");
    expect(r.url).toBe("https://www.a.com/story?utm_source=x");
    expect(r.extractor).toBe("paste");
  });
  it("rejects an empty paste", async () => {
    await expect(extractPasted("<p>  </p>")).rejects.toMatchObject({ code: "no-article" });
  });
  it("turns plain text into paragraphs and headings", () => {
    const r = textToResult("A Title Line\n\nFirst paragraph, with words, and a line that a program broke to\nmake it fit, so it is put back together.\n\nSection Two\n\nLast one.");
    expect(r.title).toBe("A Title Line");
    expect(r.html).toBe("<p>First paragraph, with words, and a line that a program broke to make it fit, so it is put back together.</p>\n<h2>Section Two</h2>\n<p>Last one.</p>");
    expect(r.words).toBe(25);
    expect(textToResult("Just one sentence here. And more.", "Given").title).toBe("Given");
    expect(r.siteName).toBe("Pasted");
  });
});

it("gives both extractors whole addresses, also where the app's policy lets no page set its own base", () => {
  const own = Object.getOwnPropertyDescriptor(Node.prototype, "baseURI")!;
  Object.defineProperty(Node.prototype, "baseURI", { configurable: true, get: () => "http://localhost:3000/" });
  try {
    const doc = parsePage(`<html><body><article><img src="/images/a.jpg">${body(6)}<p>${sentence(99)} <a href="next.html">Next</a> <a href="#top">Up</a></p></article></body></html>`, "https://news.example.com/2026/walk");
    const { html } = runReadability(doc)!;
    expect(html).toContain('src="https://news.example.com/images/a.jpg"');
    expect(html).toContain('href="https://news.example.com/2026/next.html"');
    expect(html).not.toContain("localhost:3000/images");
  } finally { Object.defineProperty(Node.prototype, "baseURI", own); }
});

it("tells the language a page is in", async () => {
  const hindi = "राम नदी के किनारे रहता था और वह हर दिन वहाँ जाता था। उसने पानी को देखा और सोचा कि यह कहाँ से आता है। ".repeat(8);
  const r = await extractArticle(`<html lang="hi"><head><title>नदी</title></head><body><article><h1>नदी</h1><p>${hindi}</p><p>${hindi}</p></article></body></html>`, "https://news.example.com/nadi");
  expect(r.lang).toBe("hi");
});
