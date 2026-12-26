// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { makeZip } from "../import/testing";
import { openZip } from "../import/zip";
import { clock, parseSmil, placeInText, readOverlays } from "./overlay";

const par = (text: string, audio: string) => `<par><text src="${text}"/><audio ${audio}/></par>`;
const smil = (inner: string) => `<?xml version="1.0"?><smil xmlns="http://www.w3.org/ns/SMIL" version="3.0"><body>${inner}</body></smil>`;

describe("clock values", () => {
  it("reads every form the standard allows", () => {
    expect([["5:34:31.396", 20071.396], ["124:59:36", 449976], ["09:58", 598], ["00:56.78", 56.78], ["76.2s", 76.2], ["7.75h", 27900], ["13min", 780], ["2345ms", 2.345], ["12.345", 12.345], ["0", 0]].map(([v]) => clock(v as string)))
      .toEqual([20071.396, 449976, 598, 56.78, 76.2, 27900, 780, 2.345, 12.345, 0]);
  });
  it("says so when it is none", () => {
    for (const bad of ["", "abc", "1:2:3:4", "-4s", "12 parsecs", "00:99"]) expect(clock(bad), bad).toBeNaN();
  });
});

describe("SMIL", () => {
  it("goes through sequences however deeply nested, and leaves out what is broken", () => {
    const xml = smil(`<seq>${par("../text/c1.xhtml#a", 'src="../audio/c1.mp3" clipBegin="0:00" clipEnd="2s"')}
      <seq><seq>${par("../text/c1.xhtml#b", 'src="../audio/c1.mp3" clipBegin="2000ms"')}</seq></seq>
      ${par("../text/c1.xhtml", 'src="../audio/c1.mp3"')}
      ${par("../text/c1.xhtml#c", 'src="../audio/c1.mp3" clipBegin="9s" clipEnd="3s"')}
      ${par("../text/c1.xhtml#d", 'src="../audio/c1.mp3" clipBegin="soon"')}
      <par><text src="../text/c1.xhtml#e"/></par></seq>`);
    expect(parseSmil(xml, "OPS/smil/c1.smil")).toEqual([
      { page: "OPS/text/c1.xhtml", id: "a", audio: "OPS/audio/c1.mp3", begin: 0, end: 2 },
      { page: "OPS/text/c1.xhtml", id: "b", audio: "OPS/audio/c1.mp3", begin: 2, end: Infinity },
    ]);
  });

  it("reads a book's narration in reading order, and nothing from a book without", async () => {
    const page = (body: string) => `<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`;
    const book = (overlay: boolean) => ({
      mimetype: "application/epub+zip",
      "META-INF/container.xml": `<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>`,
      "OPS/book.opf": `<package><metadata><title>T</title></metadata><manifest>
        <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"${overlay ? ' media-overlay="s1"' : ""}/>
        <item id="s1" href="smil/c1.smil" media-type="application/smil+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
      "OPS/c1.xhtml": page('<h1 id="h">One</h1><p><span id="w1">The </span><span id="w2">fox.</span></p>'),
      "OPS/smil/c1.smil": smil(`${par("../c1.xhtml#h", 'src="../a.mp3" clipEnd="1s"')}${par("../c1.xhtml#w2", 'src="../a.mp3" clipBegin="1s" clipEnd="2s"')}${par("../c1.xhtml#nothing", 'src="../a.mp3"')}${par("../gone.xhtml#h", 'src="../a.mp3"')}`),
      "OPS/a.mp3": "sound",
    });
    const found = await readOverlays(await openZip(new Blob([makeZip(book(true)) as Uint8Array<ArrayBuffer>])));
    expect(found?.map((p) => [p.text, p.audio, p.begin])).toEqual([["One", "OPS/a.mp3", 0], ["fox.", "OPS/a.mp3", 1]]);
    expect(await readOverlays(await openZip(new Blob([makeZip(book(false)) as Uint8Array<ArrayBuffer>])))).toBeNull();
  });
});

describe("finding the words in the item", () => {
  it("goes forwards, forgives blanks and soft hyphens, and passes over what isn't there", () => {
    const text = "One\n\nThe fox ran. The fox sat. It slept.";
    const placed = placeInText([{ text: "One" }, { text: "The fox\n  ran." }, { text: "A wolf." }, { text: "The fox s\u00adat." }, { text: " " }, { text: "It slept." }], text);
    expect(placed.map((p) => text.slice(p.start, p.stop))).toEqual(["One", "The fox ran.", "The fox sat.", "It slept."]);
    expect(placeInText([{ text: "वह आया।" }], "पहले। वह आया।")[0].start).toBe(6);
  });
});
