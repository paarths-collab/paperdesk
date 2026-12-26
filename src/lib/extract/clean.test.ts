// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { captionText, collectCaptions, fixCaptions, isJunkBlock, removeTitleHeading, trimJunk, unwrapSponsoredLinks } from "./clean";
import { isBlockPage } from "./blocked";
import { cleanByline, readMeta } from "./meta";

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const para = (n: number, word = "word") => `<p>${Array.from({ length: n }, (_, i) => `${word}${i}`).join(" ")}.</p>`;
const texts = (d: Document) => Array.from(d.body.querySelectorAll("p, h2, h3, li")).map((e) => e.textContent!.trim());

describe("unwrapSponsoredLinks", () => {
  it("keeps the words of rel=sponsored links (Defuddle would delete them)", () => {
    const d = doc(`<p>Buy the <a rel="sponsored noopener" href="https://shop/x">Audioengine A2+ for $269</a> today.</p>`);
    expect(unwrapSponsoredLinks(d)).toBe(1);
    expect(d.querySelector("a")).toBeNull();
    expect(d.body.textContent).toBe("Buy the Audioengine A2+ for $269 today.");
  });
});

describe("captions", () => {
  it("reads caption and credit with a space, without screen-reader labels", () => {
    const d = doc(`<figcaption><span class="visually-hidden">Image caption, </span><span>Jontay, around 2006.</span><span>Photograph courtesy J.</span></figcaption>`);
    expect(captionText(d.querySelector("figcaption")!)).toBe("Jontay, around 2006. Photograph courtesy J.");
  });
  it("puts the page's real caption back where an extractor used the alt text", () => {
    const page = doc(`<figure><img src="https://a.com/1.jpg" alt="A photo of kids."><div class="CaptionWrapper"><span class="caption__text">Jontay, middle, with his siblings.</span></div></figure>
      <figure><img src="https://a.com/2.jpg" alt="Two people"></figure>`);
    const caps = collectCaptions(page, "https://a.com/story");
    const out = doc(`<figure><img src="https://a.com/1.jpg" alt="A photo of kids."><figcaption>A photo of kids.</figcaption></figure>
      <figure><img src="https://a.com/2.jpg" alt="Two people"><figcaption>Two people</figcaption></figure><p><img src="https://a.com/1.jpg" alt="A photo of kids."></p>`);
    fixCaptions(out.body, caps);
    const figs = out.querySelectorAll("figure");
    expect(figs[0].querySelector("figcaption")!.textContent).toBe("Jontay, middle, with his siblings.");
    expect(figs[1].querySelector("figcaption")).toBeNull(); // alt text is not a caption
    expect(figs[2].querySelector("figcaption")!.textContent).toBe("Jontay, middle, with his siblings."); // lone image wrapped
  });
});

describe("removeTitleHeading", () => {
  it("drops a first heading that repeats the title", () => {
    const d = doc(`<div><h1>The Title!</h1><p>Body</p></div>`);
    removeTitleHeading(d.body, "The title");
    expect(d.querySelector("h1")).toBeNull();
  });
});

describe("trimJunk", () => {
  it("removes newsletter, app and privacy boxes at the end, and follow-ups after them", () => {
    const d = doc(`<div>${para(80)}${para(60)}<p>Follow topics and authors from this story to see more like this.</p><p>The Verge Daily</p><p>Email (required)</p></div>`);
    trimJunk(d.body);
    expect(texts(d)).toHaveLength(2);
  });
  it("removes a comments or related section that starts with a heading", () => {
    const d = doc(`<div>${para(150)}${para(120)}<h2>Comments (4)</h2>${para(40, "nice")}${para(30, "thanks")}</div>`);
    trimJunk(d.body);
    expect(d.querySelector("h2")).toBeNull();
    expect(texts(d)).toHaveLength(2);
    const r = doc(`<div>${para(150)}<p>Related</p><ul><li><a href="/a">A headline about something else</a></li><li><a href="/b">Another headline about more news</a></li></ul></div>`);
    trimJunk(r.body);
    expect(r.querySelector("ul")).toBeNull();
  });
  it("removes skip links, reading time and video labels at the start", () => {
    const d = doc(`<div><p>Skip to main content</p><p>1:33 • Source: CNN</p><p>5 min read</p>${para(100)}</div>`);
    trimJunk(d.body);
    expect(texts(d)).toHaveLength(1);
  });
  it("keeps real endings: a short last paragraph, references and a post's own link list", () => {
    const d = doc(`<div>${para(120)}<p>Reuters contributed reporting.</p><h2>References</h2><ol><li><a href="/1">Smith, A study of things, 2020</a></li><li><a href="/2">Jones, Another study, 2021</a></li></ol></div>`);
    trimJunk(d.body);
    expect(d.body.textContent).toContain("Reuters contributed reporting.");
    expect(d.querySelector("h2")!.textContent).toBe("References");
    expect(d.querySelectorAll("li")).toHaveLength(2);
    const w = doc(`<div>${para(120)}<ul><li><a href="/a">Get a faster, more secure website: update PHP today</a></li><li><a href="/b">PHP Compatibility and WordPress Versions</a></li><li><a href="/c">FAQ My site was hacked</a></li></ul></div>`);
    trimJunk(w.body);
    expect(w.querySelectorAll("li")).toHaveLength(3);
  });
  it("drops a doubled introduction, but keeps a line said again further down", () => {
    const d = doc(`<p>The dek of this story, said once.</p><p>The dek of this story, said once.</p>${para(40)}${para(40, "more")}${para(40, "again")}<p>The boats are coming home tonight</p><p>The boats are coming home tonight</p>${para(40, "end")}`);
    trimJunk(d.body);
    expect(texts(d).filter((t) => t.startsWith("The dek"))).toHaveLength(1);
    expect(texts(d).filter((t) => t.startsWith("The boats"))).toHaveLength(2);
  });

  it("never takes more than about a third of the text", () => {
    const d = doc(`<div>${para(30)}<h2>Related</h2>${para(200)}</div>`);
    trimJunk(d.body);
    expect(d.querySelector("h2")).not.toBeNull();
  });
  it("flags boilerplate blocks", () => {
    const b = (h: string) => doc(h).body.firstElementChild!;
    expect(isJunkBlock(b("<p>Subscribe today for unlimited access.</p>"), "end")).toBe(true);
    expect(isJunkBlock(b("<p>BBC World Service के नए ऐप को डाउनलोड करें</p>"), "end")).toBe(true);
    expect(isJunkBlock(b("<p>0 / 0</p>"), "end")).toBe(true);
    // An author's line isn't boilerplate: it is weighed on its own, so that no poem between two of them goes.
    expect(isJunkBlock(b("<p>By Ada Brook and Sam Lee</p>"), "start")).toBe(false);
    expect(isJunkBlock(b("<p>By Monday the town was under water.</p>"), "start")).toBe(false);
    expect(isJunkBlock(b("<h2>By Design</h2>"), "start")).toBe(false);
    expect(isJunkBlock(b("<p>Apple said the App Store change would reach more users next year, after a long fight with regulators over fees and over how developers could reach customers.</p>"), "end")).toBe(false);
  });
});

describe("isBlockPage", () => {
  const check = (html: string) => isBlockPage(doc(html), html);
  it("wants more than a title from a page the person has in their own browser", () => {
    const article = `<head><title>Just a moment on the pier</title></head><body>${para(300)}</body>`, stub = `<head><title>Just a moment...</title></head><body><p>Checking.</p></body>`;
    expect(isBlockPage(doc(article), article)).toBe(true);
    expect(isBlockPage(doc(article), article, true)).toBe(false);
    expect(isBlockPage(doc(stub), stub, true)).toBe(true);
  });

  it("detects Cloudflare, DataDome, PerimeterX and similar checks", () => {
    expect(check(`<html><head><title>Just a moment...</title></head><body><p>Checking your browser</p></body></html>`)).toBe(true);
    expect(check(`<html><head><title>Attention Required! | Cloudflare</title></head><body>Sorry, you have been blocked</body></html>`)).toBe(true);
    expect(check(`<html><head><title>nytimes.com</title></head><body><p>Please enable JS and disable any ad blocker</p><script src="https://ct.captcha-delivery.com/c.js"></script></body></html>`)).toBe(true);
    expect(check(`<html><head><title>Access to this page has been denied</title></head><body><div id="px-captcha"></div>Press &amp; Hold to confirm you are a human</body></html>`)).toBe(true);
    expect(check(`<html><head><title>Example</title></head><body><a href="/go">Click here</a> <a href="/home">Home</a></body></html>`)).toBe(true);
  });
  it("does not flag a normal article that loads Cloudflare's challenge script", () => {
    const body = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i} of a real article with enough words to read like one.</p>`).join("");
    expect(check(`<html><head><title>Story | WIRED</title><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></head><body>${body}</body></html>`)).toBe(false);
  });
});

describe("readMeta", () => {
  it("reads JSON-LD (in @graph), the paywall flag and the articleBody", () => {
    const d = doc(`<html><head><meta property="og:site_name" content="Site"><script type="application/ld+json">{"@graph":[{"@type":"WebSite","name":"Site"},
      {"@type":"NewsArticle","headline":"Head &amp; line","author":[{"@type":"Person","name":"Ann Lee"},{"name":"By Bo Chan"}],"datePublished":"2026-11-07T15:15:47Z",
      "isAccessibleForFree":"False","articleBody":"one two three","wordCount":"900","image":{"url":"https://a.com/i.jpg"}}]}</script></head><body></body></html>`);
    const m = readMeta(d);
    expect(m.title).toBe("Head & line");
    expect(m.author).toBe("Ann Lee, Bo Chan");
    expect(m.published).toBe("2026-11-07T15:15:47Z");
    expect(m.notFree).toBe(true);
    expect(m.articleBodyWords).toBe(3);
    expect(m.wordCount).toBe(900);
    expect(m.siteName).toBe("Site");
    expect(m.image).toBe("https://a.com/i.jpg");
    expect(m.isArticle).toBe(true);
  });
  it("falls back to citation and article meta tags", () => {
    const d = doc(`<head><meta name="citation_author" content="Gu, Jinfa"><meta name="citation_author" content="Zhang, Yu"><meta name="citation_date" content="2026/11/05"></head>`);
    const m = readMeta(d);
    expect(m.author).toBe("Gu, Jinfa, Zhang, Yu");
    expect(m.published).toBe("2026-11-05");
  });
  it("cleans bylines and rejects junk ones", () => {
    expect(cleanByline("By Jane Doe")).toBe("Jane Doe");
    expect(cleanByline("[Submitted on 5 Nov 2026]")).toBe("");
    expect(cleanByline("Friday, 6 November 2026")).toBe("");
    expect(cleanByline("https://facebook.com/someone")).toBe("");
    expect(cleanByline("Jinfa Gu,")).toBe("Jinfa Gu");
  });
});
