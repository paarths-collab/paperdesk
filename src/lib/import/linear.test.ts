// @vitest-environment jsdom
// Files made to hold the page up: many openings that are never closed. And pictures a saved page doesn't hold.
import { describe, expect, it } from "vitest";
import { importFile } from "./index";
import { mobiFile } from "./mobi-testing";
import { beforeBlanks, walk } from "./blocks";
import { fileOf } from "./testing";
import { asHtml } from "./xml";

describe("a file made to be slow", () => {
  it("takes the line breaks off an end in moments, however many come before", () => {
    const cell = `${"<br>".repeat(200_000)}x<br><br>`, started = performance.now();
    expect(beforeBlanks(cell, cell.length, ["<br>"])).toBe(cell.length - 8);
    expect([beforeBlanks("<br>", 4, ["<br>"]), beforeBlanks("", 0, ["<br>"])]).toEqual([0, 0]);
    const body = new DOMParser().parseFromString(`<p><em>${"<br> ".repeat(20_000)}x <br></em></p>`, "text/html").body;
    const [made] = walk(body, { id: (id) => id, link: () => "", picture: () => "", styled: () => [], heading: () => 0, lang: "en" }, []);
    expect(made.html.endsWith("x</em>")).toBe(true);
    expect(performance.now() - started).toBeLessThan(3000);
  });
  it("reads a book with very many unfinished tags in moments", async () => {
    const started = performance.now();
    for (const open of ["<img ", "<a ", "<head ", "<mbp:pagebreak "]) {
      const made = await importFile(mobiFile({ html: `<p>Hello there words.</p>${open.repeat(100_000)}`, compression: 1 } as never));
      expect(made.result.text).toContain("Hello there");
    }
    expect(performance.now() - started).toBeLessThan(5000);
  }, 60_000);
});

describe("a page made to be slow", () => {
  it("is turned into HTML in moments, and reads as before", () => {
    for (const open of ["<![CDATA[", "<title ", "<?xml "]) {
      const page = `<p>Hello</p>${open.repeat(100_000)}`, started = performance.now();
      expect(asHtml(page)).toBe(page);
      expect(performance.now() - started).toBeLessThan(1000);
    }
    expect(asHtml(`<?xml version="1.0"?><title/><p><![CDATA[a<b]]></p>`)).toBe("<p>a&lt;b</p>");
  }, 60_000);
});

describe("a saved page in one file", () => {
  it("asks no other site for a picture it doesn't hold", async () => {
    const page = `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="b"\r\n\r\n--b\r\nContent-Type: text/html\r\nContent-Location: https://site.example/page\r\n\r\n<html><head><meta property="og:image" content="https://e.example/og.gif"></head><body><article><h1>Title</h1><p>${"Many words follow here in a row. ".repeat(30)}</p><img src="https://e.example/t.gif?x"><img data-src="/later.png"><picture><source srcset="https://e.example/s.webp"><img src="held.png"></picture></article></body></html>\r\n--b\r\nContent-Type: image/png\r\nContent-Transfer-Encoding: base64\r\nContent-Location: https://site.example/held.png\r\n\r\niVBORw0KGgo=\r\n--b--`;
    const { result } = await importFile(fileOf(page, "a.mhtml"));
    expect(result.html + result.leadImage).not.toMatch(/e\.example|later\.png/);
    expect(result.html).toContain("Many words");
  });
});
