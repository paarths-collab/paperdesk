// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { htmlToResult } from "./html";
import { startWork } from "./steps";
import { fileOf, pngOf, prose } from "./testing";

const open = (html: string, name = "page.html") => htmlToResult(html, fileOf(html, name), startWork());
const P = (n: number) => `<p>${prose(60, n)}</p>`;
const png = (side: number) => { const b = pngOf(side, side, 4000); return `data:image/png;base64,${btoa(String.fromCharCode(...b))}`; };
/** A page as a site sends it, with its menus. */
const site = (body: string, head = "") => `<!DOCTYPE html><html lang="en"><head><title>The Tides | Sea News</title><meta property="og:site_name" content="Sea News"><meta name="author" content="Ada Brook">${head}</head><body><nav><a href="/">Home</a><a href="/news">News</a></nav><main><article><h1>The Tides</h1>${body}</article></main><footer>Contact us <a href="/imprint">Imprint</a></footer></body></html>`;

describe("htmlToResult", () => {
  it("takes the article out of a page from a site, and knows where it is from", async () => {
    const page = `<!DOCTYPE html>\n<!-- saved from url=(0031)https://www.sea.example/the-tides -->\n${site(P(1) + P(2) + P(3) + P(4))}`, { result } = await open(page);
    expect(result).toMatchObject({ title: "The Tides", author: "Ada Brook", siteName: "Sea News", url: "https://www.sea.example/the-tides", lang: "en", words: 240 });
    for (const n of [1, 2, 3, 4]) expect(result.html).toContain(P(n));
    expect(result.text).not.toMatch(/Home|News|Contact/);
  });

  it.each([
    ["SingleFile", "<!--\n Page saved with SingleFile \n url: https://sea.example/a \n saved date: Fri Dec 25 2026\n-->", ""],
    ["the page's own link", "", '<link rel="canonical" href="https://sea.example/a">'],
    ["its card for sharing", "", '<meta property="og:url" content="https://sea.example/a">'],
  ])("finds the address by %s", async (_, before, head) => {
    expect((await open(before + site(P(1) + P(2), head))).result.url).toBe("https://sea.example/a");
  });

  it("leaves out a picture that only watches, also in a page taken whole", async () => {
    const { result } = await open(`<html><head><title>Notes</title></head><body><p>Words.</p><img src="https://a.example/p.gif" width="1" height="1"><img src="https://a.example/sea.jpg" alt="sea"></body></html>`);
    expect(result.html).toContain("sea.jpg");
    expect(result.html).not.toContain("p.gif");
  });

  it("gives a page that names no address no links into Paperdesk, and its file as its source", async () => {
    const body = `${P(1)}<h2 id="part">Part</h2>${P(2)}<p>See <a href="/about.html">about us</a>, <a href="maps/one.html">the map</a>, <a href="#part">below</a> and <a href="https://sea.example/">there</a>.</p>${P(3)}`;
    const { result } = await open(`<html><head><title>Saved</title></head><body><nav><a href="/">Home</a></nav><article>${body}</article></body></html>`, "saved.html");
    expect(result).toMatchObject({ url: "", siteName: "saved.html" });
    expect(result.html).not.toMatch(/page\.invalid|localhost|about\.html|maps\/one/);
    expect(result.text).toContain("See about us, the map, below and there.");
    expect(result.html).toContain('href="#rd-part"');
    expect(result.html).toContain('href="https://sea.example/"');
  });

  it("keeps pictures that are written into the page, and says when some aren't there", async () => {
    const body = `${P(1)}<figure><img src="${png(300)}" alt="A wave"><figcaption>A wave.</figcaption></figure>${P(2)}<p><img src="The%20Tides_files/gull.jpg" alt="A gull"></p>${P(3)}<img src="https://sea.example/crab.jpg" alt="A crab">${P(4)}`;
    const { result } = await open(site(body, '<link rel="canonical" href="https://sea.example/a">'));
    expect(result.html).toContain('src="data:image/png;base64,');
    expect(result.html).toMatch(/<img src="data:[^"]+" data-asset="0" alt="A wave" width="300" height="300"/);
    expect(result.html).toContain('src="https://sea.example/crab.jpg"');
    expect(result.html).not.toMatch(/gull|picture\.invalid/);
    expect(result.notes).toEqual(["One picture is in a file of its own, so it couldn’t come along."]);
  });

  it("takes a document that was saved as a web page whole", async () => {
    const page = `<html><head><title>Meeting notes</title><style>.c1{font-weight:700}.c2{font-style:italic}</style></head><body><h1>Meeting notes</h1><p>Short.</p><h2>Plan</h2><ul><li><span class="c1">Bold</span> and <span class="c2">slanted</span></li></ul><p><a href="other.html">Elsewhere</a>, <a href="https://sea.example/">there</a>.</p><img src="${png(200)}" alt=""></body></html>`, { result } = await open(page, "notes.html");
    expect(result).toMatchObject({ title: "Meeting notes", siteName: "notes.html", extractor: "html", url: "" });
    expect(result.html.replace(/data:[^"]+/, "…")).toBe('<p>Short.</p>\n<h2>Plan</h2>\n<ul><li><strong>Bold</strong> and <em>slanted</em></li></ul>\n<p>Elsewhere, <a href="https://sea.example/" target="_blank" rel="noopener noreferrer">there</a>.</p>\n<figure><img src="…" data-asset="0" alt="" width="200" height="200" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>');
  });

  it("knows a book from Project Gutenberg: its notice, its contents and its page numbers go", async () => {
    const chapters = [1, 2, 3, 4].map((n) => `<h2><a id="c${n}"></a>CHAPTER ${n}. Tide ${n}</h2><p>${prose(30, n)} <span class="pagenum" id="page${n}">[Pg ${n}]</span>${prose(30, n + 9)}</p>`).join("");
    const page = `<!DOCTYPE html><html lang="en"><head><title>The Tides | Project Gutenberg</title></head><body><section class="pg-boilerplate pgheader" id="pg-header"><h2>The Project Gutenberg eBook of The Tides</h2><p>Title: The Tides</p><p>Author: Ada Brook</p><p>Release date: May 1, 2001 [eBook #1234]</p><div>*** START OF THE PROJECT GUTENBERG EBOOK THE TIDES ***</div></section><h1>The Tides</h1><p>by Ada Brook</p><h2>Contents</h2><table>${[1, 2, 3, 4].map((n) => `<tr><td><a href="#c${n}">CHAPTER ${n}. Tide ${n}</a></td></tr>`).join("")}</table>${chapters}<section class="pg-boilerplate" id="pg-footer">The licence.</section></body></html>`;
    const { result } = await open(page, "pg1234.html");
    expect(result).toMatchObject({ title: "The Tides", author: "Ada Brook", siteName: "Project Gutenberg" });
    expect(result.html).toBe([...[1, 2, 3, 4].map((n) => `<h2>CHAPTER ${n}. Tide ${n}</h2>\n<p>${prose(30, n)} ${prose(30, n + 9)}</p>`), "<p>This text comes from Project Gutenberg (www.gutenberg.org), ebook 1234.</p>"].join("\n"));
  });

  it("counts pictures in files beside the page, and gives a picture in a heading its own place", async () => {
    const { result } = await open(`<h2><img src="${png(200)}" alt=""><span class="caption">A calm sea.</span><br>CHAPTER I</h2>${P(1)}<img src="gull.png"><img src="images/crab.png">`);
    expect(result.html.replace(/ src="[^>]*>/, ">")).toBe(`<h2>CHAPTER I</h2>\n<figure><img><figcaption>A calm sea.</figcaption></figure>\n${P(1)}`);
    expect(result.notes).toEqual(["2 pictures are in files of their own, so they couldn’t come along."]);
  });

  it("reads XHTML, where empty tags close themselves", async () => {
    const page = `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="hi" lang="hi"><head><title/></head><body><a id="x"/><p>${"राम एक गाँव में रहता था और वह हर दिन नदी के किनारे जाता था। ".repeat(4).trim()}</p></body></html>`;
    expect((await open(page, "कहानी.xhtml")).result).toMatchObject({ title: "कहानी", lang: "hi" });
  });

  it("runs nothing in the page, and says so when there is no text in it", async () => {
    const { result } = await open(`<body><p onclick="alert(1)">Hello there.</p><script>alert(2)</script><a href="javascript:alert(3)">Go</a></body>`);
    expect(result.html).toBe("<p>Hello there.</p>\n<p>Go</p>");
    await expect(open(site("<script src=app.js></script>").replace(/<h1>.*?<\/h1>|Contact us|<a .*?<\/a>/g, ""))).rejects.toMatchObject({ code: "no-article", message: expect.stringContaining("There is no text in this page") });
  });
});
