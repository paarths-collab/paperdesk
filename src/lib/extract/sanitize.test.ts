// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { embedLink, sanitizeArticle } from "./sanitize";
import { textOfHtml } from "./text";

const dom = (html: string) => new DOMParser().parseFromString(`<body>${html}`, "text/html").body;

describe("sanitizeArticle", () => {
  it("removes script, style, forms, svg and event/style attributes", () => {
    const out = sanitizeArticle(`<p onclick="x()" style="color:red" class="c">Hi<script>alert(1)</script></p><style>p{}</style>
      <form><input value="x"><button>Go</button></form><svg><circle/></svg><object data="x.swf"></object>`);
    expect(out).toBe("<p>Hi</p>");
  });
  it("keeps article structure: headings, lists, quotes, code, tables, figures, sup/sub", () => {
    const html = `<h2>A</h2><ul><li>one</li></ul><ol start="3"><li>three</li></ol><blockquote>q</blockquote><pre><code>let x = 1;</code></pre>
      <table><thead><tr><th scope="col">h</th></tr></thead><tbody><tr><td colspan="2">d</td></tr></tbody></table>
      <figure><img src="https://a.com/i.jpg" alt="alt"><figcaption>Cap</figcaption></figure><p>E=mc<sup>2</sup> H<sub>2</sub>O</p>`;
    const b = dom(sanitizeArticle(html));
    for (const sel of ["h2", "ul li", "ol[start='3']", "blockquote", "pre code", "th[scope]", "td[colspan='2']", "figure img", "figcaption", "sup", "sub"]) {
      expect(b.querySelector(sel), sel).not.toBeNull();
    }
  });
  it("keeps how a list counts, and only that", () => {
    expect(sanitizeArticle(`<ol type="a" start="2"><li type="i">b</li></ol><ol type="I"><li>one</li></ol><ol type="x"><li>1<ol type="1"><li>one</li></ol></li></ol><ul type="a"><li>dot</li></ul><p><a type="a" href="#x">x</a></p>`))
      .toBe(`<ol type="a" start="2"><li>b</li></ol><ol type="I"><li>one</li></ol><ol><li><p>1</p><ol type="1"><li>one</li></ol></li></ol><ul><li>dot</li></ul><p><a href="#rd-x">x</a></p>`);
  });
  it("keeps a formula without TeX as a line of text that keeps its value", () => {
    const math = "<math><mfrac><mn>1</mn><mn>2</mn></mfrac><mo>+</mo><msup><mn>10</mn><mn>6</mn></msup><mo>+</mo><msqrt><mn>2</mn></msqrt></math>";
    expect(textOfHtml(sanitizeArticle(`<p>${math}</p>`))).toBe("1/2+10⁶+√2");
    // What stands in a formula is only ever words.
    expect(sanitizeArticle('<p><math><mtext>&lt;img src=x onerror=alert(1)&gt;</mtext></math></p>')).not.toContain("<img");
  });
  it("keeps a span only for the language it names, and nothing else it carries", () => {
    expect(sanitizeArticle('<p>Say <span lang="fr" onclick="x()" style="x" class="c">merci</span>, <span class="c" id="a">then</span> <span lang=\'"><img src=x onerror=alert(1)>\'>go</span>.</p>'))
      .not.toMatch(/onclick|style|class|onerror=alert\(1\)>/);
    expect(sanitizeArticle('<p>Say <span lang="fr" onclick="x()">merci</span> <span>now</span></p>')).toBe('<p>Say <span lang="fr">merci</span> now</p>');
  });
  it("asks for pictures by https, and drops those that only watch the reader", () => {
    const out = sanitizeArticle('<p>a</p><img src="http://a.example/1.jpg"><img src="http://a.example/p.gif" width="1" height="1"><img src="https://b.doubleclick.net/x.gif">');
    expect(dom(out).querySelectorAll("img")).toHaveLength(1);
    expect(dom(out).querySelector("img")!.getAttribute("src")).toBe("https://a.example/1.jpg");
    expect([...dom(sanitizeArticle('<img src="javascript:alert(1)"><img src="HTTP://a.example/&quot; onerror=&quot;x">')).querySelectorAll("img")].map((i) => i.hasAttribute("onerror"))).toEqual([false]);
  });
  it("keeps the number of a list item, and no other value", () => {
    const out = sanitizeArticle('<ol><li value="7">a</li><li value="javascript:alert(1)">b</li></ol><p value="3">c</p><data value="4">d</data>');
    expect(out).toContain('<li value="7">a</li><li>b</li>');
    expect(out).not.toMatch(/javascript|value="[34]"/);
  });
  it("turns h1 into h2, and a formula with nothing to draw into its TeX", () => {
    const b = dom(sanitizeArticle(`<h1>Title</h1><p>Let <math alttext="x^2"></math> be.</p>`));
    expect(b.querySelector("h1")).toBeNull();
    expect(b.querySelector("h2")!.textContent).toBe("Title");
    expect(b.querySelector("p code")!.textContent).toBe("x^2");
  });
  it("only allows http(s) and data:image sources and web/mail/fragment links", () => {
    const b = dom(sanitizeArticle(`<p><img src="javascript:alert(1)"><img src="data:image/png;base64,iVBOR"><img src="data:text/html,x">
      <img src="https://a.com/ok.jpg"><a href="javascript:alert(1)">bad</a> <a href="mailto:a@b.c">mail</a></p>`));
    expect(Array.from(b.querySelectorAll("img")).map((i) => i.getAttribute("src"))).toEqual(["data:image/png;base64,iVBOR", "https://a.com/ok.jpg"]);
    expect(b.querySelector("a:not([href])")).toBeNull(); // the bad link is unwrapped to text
    expect(b.textContent).toContain("bad");
    expect(b.querySelector('a[href="mailto:a@b.c"]')).not.toBeNull();
  });
  it("opens external links in a new tab without a referrer", () => {
    const a = dom(sanitizeArticle(`<p><a href="https://x.com/">x</a></p>`)).querySelector("a")!;
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    const img = dom(sanitizeArticle(`<p><img src="https://a.com/i.jpg"></p>`)).querySelector("img")!;
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img.getAttribute("loading")).toBe("lazy");
  });
  it("keeps footnote links, with prefixed ids that can't clash with the app", () => {
    const out = sanitizeArticle(`<p>Text<sup><a href="#fn1" id="ref1">1</a></sup></p><ol><li id="fn1">Note <a href="#ref1">↩</a></li></ol>`);
    const b = dom(out);
    expect(b.querySelector('a[href="#rd-fn1"]')).not.toBeNull();
    expect(b.querySelector('li[id="rd-fn1"]')).not.toBeNull();
    expect(b.querySelector('a[href="#rd-fn1"]')!.hasAttribute("target")).toBe(false);
    expect(sanitizeArticle(out)).toBe(out); // safe to run again at render time
  });
  it("makes links and images absolute against the page, and same-page links into #fragments", () => {
    const b = dom(sanitizeArticle(`<p><a href="/other">o</a> <a href="https://site.com/story#fn2">n</a><img src="img/a.jpg"></p>`, "https://site.com/story"));
    expect(b.querySelector("a")!.getAttribute("href")).toBe("https://site.com/other");
    expect(b.querySelectorAll("a")[1].getAttribute("href")).toBe("#rd-fn2");
    expect(b.querySelector("img")!.getAttribute("src")).toBe("https://site.com/img/a.jpg");
    // Without a page address, relative links can't be kept.
    expect(dom(sanitizeArticle(`<p><img src="img/a.jpg">x</p>`)).querySelector("img")).toBeNull();
  });
  it("replaces videos and embeds with a plain link paragraph", () => {
    const b = dom(sanitizeArticle(`<p>Watch:</p><iframe src="https://www.youtube.com/embed/abcDEF12345?rel=0"></iframe>
      <video src="https://a.com/v.mp4"></video><iframe src="https://datawrapper.dwcdn.net/xyz/1/"></iframe><iframe></iframe>`));
    const ps = Array.from(b.querySelectorAll("p")).map((p) => p.textContent);
    expect(ps).toEqual(["Watch:", "Video: https://www.youtube.com/watch?v=abcDEF12345", "Video: https://a.com/v.mp4", "Embedded content: https://datawrapper.dwcdn.net/xyz/1/"]);
    expect(b.querySelector("iframe, video")).toBeNull();
  });
  it("turns text-only layout divs into paragraphs and splits <br><br> runs", () => {
    const b = dom(sanitizeArticle(`<div>Just text</div><div>One<br><br>Two<br>still two<h2>H</h2>tail text</div>`));
    expect(Array.from(b.querySelectorAll("p")).map((p) => p.textContent)).toEqual(["Just text", "One", "Twostill two", "tail text"]);
  });
});

describe("pictures of imported files", () => {
  const svg = "data:image/svg+xml;base64,PHN2Zy8+";
  it("keep their place without a source, with the room they need", () => {
    const html = '<figure><img data-asset="OEBPS/a b.jpg" alt="A map" width="600" height="400"></figure>', out = sanitizeArticle(html);
    expect(dom(out).querySelector("img")!.outerHTML).toBe('<img data-asset="OEBPS/a b.jpg" alt="A map" width="600" height="400" loading="lazy" decoding="async" referrerpolicy="no-referrer">');
    expect(sanitizeArticle(out)).toBe(out);
  });
  it("may be drawings (SVG), which other pictures may not", () => {
    expect(dom(sanitizeArticle(`<p>x<img data-asset="" src="${svg}"></p>`)).querySelector("img")!.getAttribute("src")).toBe(svg);
    expect(dom(sanitizeArticle(`<p>x<img src="${svg}"></p>`)).querySelector("img")).toBeNull();
  });
  it("get nothing else through", () => {
    const img = dom(sanitizeArticle('<p>x<img data-asset="a.jpg" src="javascript:alert(1)" width="50%" height="9999999" onerror="alert(1)" data-other="1" style="position:fixed"></p>')).querySelector("img")!;
    expect(img.getAttributeNames().sort()).toEqual(["data-asset", "decoding", "loading", "referrerpolicy"]);
    expect(sanitizeArticle('<p data-asset="a" width="5">x</p>')).toBe("<p>x</p>");
    // Sizes of other pictures are still left to the page.
    expect(dom(sanitizeArticle('<p>x<img src="https://a.com/a.jpg" width="600" height="400"></p>')).querySelector("img")!.hasAttribute("width")).toBe(false);
  });
  it("aren't found on pages from the web", () => {
    const b = dom(sanitizeArticle('<p>x<img data-asset="hero" width="600" src="/a.jpg"><img data-asset="lazy"></p>', "https://a.com/b"));
    expect(b.querySelectorAll("img")).toHaveLength(1);
    expect(b.querySelector("img")!.getAttributeNames().sort()).toEqual(["decoding", "loading", "referrerpolicy", "src"]);
  });
});

describe("embedLink", () => {
  it("maps YouTube and Vimeo players to their pages", () => {
    expect(embedLink("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(embedLink("https://player.vimeo.com/video/12345?h=1")).toBe("https://vimeo.com/12345");
    expect(embedLink("javascript:x")).toBe("");
  });
});

describe("line breaks", () => {
  it("drops <br> between paragraphs (paulgraham.com shape) and splits paragraphs on <br><br>", () => {
    const pg = `<div><p>July 2010</p><br><p>First paragraph.</p>\n<br>\n<p>Second paragraph.</p><br><br><h2>Part</h2><br><p>One line<br>same para<br><br>New para<br> <br>Third</p><br></div>`;
    const b = dom(sanitizeArticle(pg));
    expect(b.querySelectorAll("p > br, div > br, body > br").length).toBe(1); // only the single break inside a paragraph
    expect(Array.from(b.querySelectorAll("p")).map((p) => p.textContent)).toEqual(["July 2010", "First paragraph.", "Second paragraph.", "One linesame para", "New para", "Third"]);
    expect(sanitizeArticle(sanitizeArticle(pg))).toBe(sanitizeArticle(pg));
  });
});
