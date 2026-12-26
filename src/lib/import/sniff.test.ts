// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { looksLikeMarkdown, sniff } from "./sniff";
import { fileOf, zipFile } from "./testing";

const kind = async (f: File) => (await sniff(f)).kind;
const EPUB = { mimetype: "application/epub+zip", "META-INF/container.xml": "<container/>" };
const WORD = { "[Content_Types].xml": "<Types/>", "word/document.xml": "<w:document/>" };

describe("sniff", () => {
  it("goes by what is in the file, not by its name", async () => {
    expect(await kind(zipFile(EPUB, "book.pdf"))).toBe("epub");
    expect(await kind(zipFile(EPUB, "book"))).toBe("epub");
    expect(await kind(zipFile(WORD, "letter.txt"))).toBe("docx");
    expect(await kind(fileOf("%PDF-1.7\n…", "scan.epub"))).toBe("pdf");
    expect(await kind(fileOf("junk before\n%PDF-1.4", "odd.pdf"))).toBe("pdf");
    expect(await kind(fileOf("<!DOCTYPE html><html><body><p>Hi</p></body></html>", "page.txt"))).toBe("html");
    expect(await kind(fileOf('<?xml version="1.0"?>\n<!-- saved -->\n<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>', "page"))).toBe("html");
  });

  it("uses the name for formats that are all plain text", async () => {
    expect(await kind(fileOf("Just words.", "notes.md"))).toBe("markdown");
    expect(await kind(fileOf("Just words.", "notes.txt"))).toBe("text");
    expect(await kind(fileOf("Just words.", "notes"))).toBe("text");
    expect(await kind(fileOf("<p>Just a scrap</p>", "notes.htm"))).toBe("html");
    expect(await kind(fileOf("# Title\n\nSee [this](https://example.com).", "notes.txt"))).toBe("markdown");
  });

  it("knows Markdown by two kinds of signs, not by chance", () => {
    expect(looksLikeMarkdown("---\ntitle: A\ntags: [x]\n---\nText")).toBe(true);
    expect(looksLikeMarkdown("## One\n\n**Bold** and **more**")).toBe(true);
    expect(looksLikeMarkdown("# 5 is my number\nand that is all")).toBe(false);
    expect(looksLikeMarkdown("- milk\n- eggs\n\n> said he\n> and left")).toBe(false);
  });

  const refused: [string, () => File, string][] = [
    ["PowerPoint", () => zipFile({ "[Content_Types].xml": "", "ppt/presentation.xml": "" }, "a.pptx"), "PowerPoint"],
    ["Excel", () => zipFile({ "[Content_Types].xml": "", "xl/workbook.xml": "" }, "a.xlsx"), "spreadsheet"],
    ["OpenDocument", () => zipFile({ mimetype: "application/vnd.oasis.opendocument.text", "content.xml": "" }, "a.odt"), "OpenDocument"],
    ["Pages", () => zipFile({ "Index/Document.iwa": "x" }, "a.pages"), "Pages document"],
    ["comics", () => zipFile({ "01.jpg": "x", "02.jpg": "x" }, "a.cbz"), "set of pictures"],
    ["zip archives", () => zipFile({ "a.txt": "x", "b.pdf": "x" }, "a.zip"), "Unpack it first"],
    ["old Word", () => fileOf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), "a.doc"), "older Word file"],
    ["locked Word", () => fileOf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, ...[..."EncryptedPackage"].flatMap((c) => [c.charCodeAt(0), 0])]), "a.docx"), "locked with a password"],
    ["rich text", () => fileOf("{\\rtf1\\ansi Hello}", "a.rtf"), "rich text"],
    ["Kindle", () => fileOf(new Uint8Array([...new Uint8Array(60), ...new TextEncoder().encode("BOOKMOBI"), 0, 0]), "a.azw3"), "Kindle"],
    ["Adobe tickets", () => fileOf('<?xml version="1.0"?>\n<fulfillmentToken fulfillmentType="buy" xmlns="http://ns.adobe.com/adept">…</fulfillmentToken>', "URLLink.acsm"), "only a ticket"],
    ["backups", () => fileOf('{\n  "app": "paperdesk",\n  "version": 1,\n  "docs": []}', "paperdesk.json"), "Backup and storage"],
    ["FictionBook", () => fileOf('<?xml version="1.0"?><FictionBook xmlns="x"><body/></FictionBook>', "a.fb2"), "FictionBook"],
    ["web archives", () => fileOf("From: <Saved>\nSnapshot-Content-Location: https://a.example\nMIME-Version: 1.0\nContent-Type: multipart/related;\n\n", "a.mhtml"), "saved web page"],
    ["pictures", () => fileOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0]), "a.png"), "picture"],
    ["sound", () => fileOf("ID3x", "a.mp3", "audio/mpeg"), "sound or video"],
    ["programs", () => fileOf(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 1, 2]), "a.bin"), "can’t open this kind"],
    ["sign-in pages saved as a book", () => fileOf("<!doctype html><html><body>Sign in</body></html>", "a.epub"), "asking you to sign in"],
    ["empty files", () => fileOf("", "a.txt"), "empty"],
    ["blank files", () => fileOf(" \n\t\n", "a.txt"), "empty"],
    ["broken books", () => fileOf(new Uint8Array([0, 0, 1, 2, 3, 0]), "a.epub"), "damaged"],
  ];
  for (const [what, make, says] of refused) it(`says what to do with ${what}`, async () => {
    const e = await sniff(make()).then(() => { throw new Error("opened"); }, (x: Error) => x);
    expect(e.message).toContain(says);
    expect(e.message).toMatch(/^[A-Z].{20,220}\.$/);
  });
});
