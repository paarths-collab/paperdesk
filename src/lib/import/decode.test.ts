import { describe, expect, it } from "vitest";
import { decodeText, isText, namedEncoding } from "./decode";

const utf16 = (s: string, big = false, mark = true) => {
  const out: number[] = mark ? (big ? [0xfe, 0xff] : [0xff, 0xfe]) : [];
  for (const c of s) { const n = c.charCodeAt(0); out.push(...(big ? [n >> 8, n & 255] : [n & 255, n >> 8])); }
  return new Uint8Array(out);
};
const utf8 = (s: string) => new TextEncoder().encode(s);

describe("decodeText", () => {
  it("reads UTF-8, with or without its mark", () => {
    expect(decodeText(utf8("Café, नमस्ते"))).toBe("Café, नमस्ते");
    expect(decodeText(utf8("\ufeffCafé"))).toBe("Café");
  });
  it("reads UTF-16 in both orders, also without a mark", () => {
    for (const big of [false, true]) for (const mark of [false, true]) expect(decodeText(utf16("A café in the rain", big, mark))).toBe("A café in the rain");
  });
  it("falls back to the old Windows encoding", () => {
    // “It’s a café” – written with curly quotes as Windows-1252 has them.
    expect(decodeText(new Uint8Array([0x93, 0x49, 0x74, 0x92, 0x73, 0x20, 0x61, 0x20, 0x63, 0x61, 0x66, 0xe9, 0x94, 0x20, 0x96]))).toBe("“It’s a café” –");
  });
  it("keeps the accents of a UTF-8 text with a broken byte in it", () => {
    const good = utf8("déjà vu, ".repeat(30)), bad = new Uint8Array(good.length + 1);
    bad.set(good); bad[good.length] = 0xc3;
    expect(decodeText(bad)).toBe("déjà vu, ".repeat(30) + "\ufffd");
  });
  it("believes the encoding a file names when the bytes don't tell", () => {
    const russian = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    expect(decodeText(russian, "windows-1251")).toBe("Привет");
    expect(decodeText(utf8("é"), "iso-8859-1")).toBe("é");
    expect(decodeText(russian, "no-such-thing")).toBe("Ïðèâåò");
  });
  it("finds the name of the encoding", () => {
    expect(namedEncoding(utf8('<?xml version="1.0" encoding="ISO-8859-1"?><html>'))).toBe("ISO-8859-1");
    expect(namedEncoding(utf8('<html><head><meta charset="windows-1251">'))).toBe("windows-1251");
    expect(namedEncoding(utf8('<meta http-equiv="Content-Type" content="text/html; charset=utf-8">'))).toBe("utf-8");
    expect(namedEncoding(utf8("plain words"))).toBe("");
  });
  it("tells text from other files", () => {
    expect(isText(utf8("Some words\r\n\tand more"))).toBe(true);
    expect(isText(utf16("Some words, wide", false, false))).toBe(true);
    expect(isText(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13]))).toBe(false);
    expect(isText(new Uint8Array(200).map((_, i) => (i % 7) + 1))).toBe(false);
  });
});
