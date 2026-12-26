import { describe, expect, it } from "vitest";
import { allowedHost, sharedLink } from "./shareLinks";

const urls = (a: string) => { const s = sharedLink(a); return s && "urls" in s ? s.urls : s; };

describe("share links", () => {
  it.each([
    ["https://www.dropbox.com/s/tok/a.pdf?dl=0", "https://www.dropbox.com/s/tok/a.pdf?dl=1"],
    ["https://www.dropbox.com/scl/fi/tok/a.epub?rlkey=k&st=x&dl=0", "https://www.dropbox.com/scl/fi/tok/a.epub?rlkey=k&st=x&dl=1"],
    ["http://dropbox.com/s/tok/a.txt?raw=1", "https://dropbox.com/s/tok/a.txt?dl=1"],
  ])("Dropbox %s", (from, to) => expect(urls(from)).toEqual([to]));
  it("Google documents as EPUB, else Markdown; slides as PDF", () => {
    expect(urls("https://docs.google.com/document/u/1/d/abcdefghij_-12/edit?usp=sharing")).toEqual(["https://docs.google.com/document/d/abcdefghij_-12/export?format=epub", "https://docs.google.com/document/d/abcdefghij_-12/export?format=md"]);
    expect(urls("https://docs.google.com/presentation/d/abcdefghij12/edit")).toEqual(["https://docs.google.com/presentation/d/abcdefghij12/export/pdf"]);
  });
  it("says what to do where there is no way", () => {
    for (const a of ["https://drive.google.com/file/d/abc/view", "https://drive.google.com/open?id=abc"]) expect((sharedLink(a) as { tell: string }).tell).toContain("Download");
    for (const a of ["https://www.dropbox.com/sh/x/y", "https://drive.google.com/drive/folders/abc"]) expect((sharedLink(a) as { tell: string }).tell).toContain("folder");
    expect((sharedLink("https://docs.google.com/spreadsheets/d/abcdefghij12/edit") as { tell: string }).tell).toContain("spreadsheet");
  });
  it("leaves every other link to the article reader", () => {
    for (const a of ["https://example.com/s/x", "https://docs.google.com/document/d/e/2PACX-1abcdefghij/pub", "https://dropbox.com/blog", "not a link", "ftp://dropbox.com/s/a/b"]) expect(sharedLink(a)).toBeNull();
  });
  it("lets the server go only where each service keeps its files", () => {
    expect(allowedHost("dropbox", new URL("https://uc1.dropboxusercontent.com/x"))).toBe(true);
    expect(allowedHost("google", new URL("https://doc-0g-docstext.googleusercontent.com/x"))).toBe(true);
    for (const bad of ["http://docs.google.com/", "https://accounts.google.com/", "https://dropbox.com.evil.example/", "https://evildropbox.com/"]) {
      expect(allowedHost("google", new URL(bad)) || allowedHost("dropbox", new URL(bad))).toBe(false);
    }
  });
});
