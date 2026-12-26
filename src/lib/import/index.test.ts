// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fileKey, importFile, wasStopped, type Progress } from "./index";
import { epubFile, fileOf, para, pngOf, prose, wordFile, wordPicture, zipFile } from "./testing";

// pdf.js needs a real browser; what it makes of a PDF is tested in extract/pdf.test.ts.
const pdf = vi.hoisted(() => ({ pages: 3, words: 900 }));
vi.mock("../extract/pdf", async (real) => ({
  ...(await real<typeof import("../extract/pdf")>()),
  pdfToResult: async (file: File, say?: (done: number, total: number) => void) => {
    for (let p = 1; p <= pdf.pages; p++) say?.(p, pdf.pages);
    return { title: "Tides", author: "", siteName: file.name, published: "", url: "", html: "<p>x</p>", text: prose(60), words: pdf.words, leadImage: "", previewOnly: false, extractor: "pdf", notes: [], sourceKey: `pdf:${file.name}:${file.size}`, pages: pdf.pages };
  },
}));
beforeEach(() => { pdf.pages = 3; });

const P = (n: number) => `<p>${prose(60, n)}</p>`;
const small = { pages: { "a.xhtml": `<h1>One</h1>${P(1)}`, "b.xhtml": `<h1>Two</h1>${P(2)}` }, contents: [["One", "a.xhtml"], ["Two", "b.xhtml"]] as [string, string][] };

describe("importFile", () => {
  it("goes by what is in a file, not by its name", async () => {
    expect(await importFile(epubFile(small, "book.zip"))).toMatchObject({ kind: "book", kick: "Book · book.zip", keepOriginal: true, result: { extractor: "epub" } });
    expect(await importFile(new File([await wordFile(para("Hello there.")).arrayBuffer()], "letter.txt"))).toMatchObject({ kind: "article", kick: "Word · letter.txt", keepOriginal: false, result: { extractor: "docx" } });
    expect(await importFile(fileOf("%PDF-1.7 …", "scan.epub"))).toMatchObject({ kind: "pdf", kick: "PDF · scan.epub", keepOriginal: true, sourceKey: expect.stringMatching(/^file:/), pages: 3, result: { lang: "en" } });
    expect(await importFile(fileOf("<!doctype html><p>Hello there.</p>", "page.txt"))).toMatchObject({ kick: "Web page · page.txt", result: { extractor: "html" } });
    expect(await importFile(fileOf("# Plan\n\n- **one**\n- [two](https://sea.example/)", "plan"))).toMatchObject({ kick: "Markdown · plan", result: { title: "Plan" } });
    expect(await importFile(fileOf("Just some words.", "a.txt"))).toMatchObject({ kick: "Text · a.txt", kind: "article", left: 0 });
  });

  it("files long texts and long PDFs as books", async () => {
    expect((await importFile(fileOf(Array.from({ length: 430 }, (_, i) => prose(60, i)).join("\n\n"), "long.txt"))).kind).toBe("book");
    pdf.pages = 90;
    expect(await importFile(fileOf("%PDF-1.7", "a.pdf"))).toMatchObject({ kind: "book", kick: "Book · a.pdf" });
  });

  it("keeps a Word file's original only when pictures stayed in it", async () => {
    const big = pngOf(300, 300, 1_600_000), body = para("Look here.") + ["r1", "r2"].map((r) => `<w:p>${wordPicture(r)}</w:p>`).join("");
    const file = wordFile(body, { links: { r1: "media/1.png", r2: "media/2.png" }, files: { "word/media/1.png": big, "word/media/2.png": pngOf(301, 300, 1_600_000) } });
    expect(await importFile(file)).toMatchObject({ left: 2, keepOriginal: true });
  });

  it("knows the same bytes under any name", async () => {
    const [a, b, c] = await Promise.all([fileOf("abc", "a.txt"), fileOf("abc", "b.md"), fileOf("abd", "a.txt")].map(fileKey));
    expect(a).toBe("file:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    // A PDF too: two weekly timetables can share a name and a size, and are still two files.
    const [one, two] = await Promise.all([fileOf("%PDF-1.7 wk11", "times.pdf"), fileOf("%PDF-1.7 wk12", "times.pdf")].map(fileKey));
    expect(one).toMatch(/^file:/);
    expect(two).not.toBe(one);
    expect((await importFile(fileOf("Just some words.", "a.txt"), undefined, { key: "file:known" })).sourceKey).toBe("file:known");
  });

  it("reads older encodings and other scripts", async () => {
    const old = new Uint8Array([...`The caf\xe9 on the corner, \x93open late\x94, was where we met and we had to wait for the others to come. `.repeat(6)].map((c) => c.charCodeAt(0)));
    expect((await importFile(fileOf(old, "cafe.txt"))).result).toMatchObject({ lang: "en", text: expect.stringContaining("The café on the corner, “open late”, was") });
    const hindi = "---\ntitle: नदी\n---\n\n# अध्याय १\n\nराम **नदी** के किनारे रहता था और वह हर दिन वहाँ जाता था।";
    expect((await importFile(fileOf(hindi, "नदी.md"))).result).toMatchObject({ title: "नदी", lang: "hi", html: "<h2>अध्याय १</h2>\n<p>राम <strong>नदी</strong> के किनारे रहता था और वह हर दिन वहाँ जाता था।</p>" });
  });

  it("says in its own words that a file nested thousands deep can't be read", async () => {
    await expect(importFile(fileOf(`${">".repeat(5000)} deep`, "deep.md"))).rejects.toThrow("This file is built in a way Paperdesk can’t read.");
  });

  it("says how far it is, and stops when asked", async () => {
    const seen: Progress[] = [], stop = new AbortController();
    const done = importFile(epubFile(small), (p) => { seen.push(p); if (p.done === 2) stop.abort(); }, { signal: stop.signal });
    await expect(done).rejects.toSatisfy(wasStopped);
    expect(seen.map((p) => p.text)).toEqual(["Opening the file", "Chapter 1 of 2", "Chapter 2 of 2"]);
    const pdfStop = new AbortController(), pages: string[] = [];
    await expect(importFile(fileOf("%PDF-1.7", "a.pdf"), (p) => { pages.push(p.text); if (p.done === 2) pdfStop.abort(); }, { signal: pdfStop.signal })).rejects.toSatisfy(wasStopped);
    expect(pages).toEqual(["Opening the file", "Page 1 of 3", "Page 2 of 3"]);
    expect(wasStopped(new Error("no"))).toBe(false);
  });

  it("says in plain words why a file can't be opened", async () => {
    const why = (f: File) => importFile(f).then(() => "", (e: Error) => e.message);
    expect(await why(epubFile({ ...small, top: { "META-INF/encryption.xml": '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><CipherData><CipherReference URI="OEBPS/a.xhtml"/></CipherData></EncryptedData></encryption>' } }))).toMatch(/^This book is copy-protected\. .*Highlights and notes you make there can still come to Paperdesk later\.$/);
    expect(await why(zipFile({ "a.jpg": "x", "b.jpg": "y" }, "comic.cbz"))).toContain("a set of pictures");
    expect(await why(fileOf("  \n ", "empty.txt"))).toContain("This file is empty");
    const gone = fileOf("x", "gone.txt");
    gone.arrayBuffer = gone.slice = () => { throw new DOMException("gone", "NotFoundError"); };
    expect(await why(gone)).toMatch(/^Paperdesk couldn’t read this file\./);
  });

  it("doesn't read a film or a huge file whole to find out", async () => {
    const huge = (f: File) => { Object.defineProperty(f, "size", { value: 400 * 1024 * 1024 }); f.arrayBuffer = () => { throw new Error("read whole"); }; return importFile(f).then(() => "", (e: Error) => e.message); };
    expect(await huge(new File(["\0\0\0\x18ftypmp42"], "film.mp4", { type: "video/mp4" }))).toContain("a sound or video file");
    expect(await huge(fileOf("One line, then another.", "log.txt"))).toContain("more text than Paperdesk can hold");
  });
});
