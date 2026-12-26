import { describe, expect, it } from "vitest";
import { decodeText, isText, namedEncoding, readText } from "./decode";

const utf16 = (s: string, big = false, mark = true) => {
  const out: number[] = mark ? (big ? [0xfe, 0xff] : [0xff, 0xfe]) : [];
  for (const c of s) { const n = c.charCodeAt(0); out.push(...(big ? [n >> 8, n & 255] : [n & 255, n >> 8])); }
  return new Uint8Array(out);
};
const utf8 = (s: string) => new TextEncoder().encode(s);
/** The bytes of a text in an old one-byte encoding. */
const old = (s: string, way: string) => {
  const table = new Map([...new TextDecoder(way).decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map((c, i) => [c, i]));
  return Uint8Array.from([...s], (c) => table.get(c) ?? 63);
};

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
    // A name nobody knows says nothing: the letters are looked at.
    expect(decodeText(russian, "no-such-thing")).toBe("Привет");
  });
  it.each([
    ["windows-1251", "cyrillic", "Море было тихим в то утро, и лодки стояли у старой стены."],
    ["koi8-r", "cyrillic", "Рыбаки сидели и говорили о ночи, пока не взошло солнце."],
    ["windows-1250", "central", "Zażółć gęślą jaźń. Było cicho i łodzie stały przy starym murze."],
    ["iso-8859-2", "central", "Zażółć gęślą jaźń. Wszyscy myśleli o nocy, która właśnie minęła."],
    ["windows-1253", "greek", "Η θάλασσα ήταν ήσυχη εκείνο το πρωί και οι βάρκες περίμεναν."],
    ["windows-1254", "turkish", "Şu çılgın Türkler güneşli bir gün geçirdi. Ağaçların gölgesinde çay içtiler."],
    ["windows-1256", "arabic", "كان البحر هادئا في ذلك الصباح وكانت القوارب قرب الجدار."],
    ["macintosh", "old-western", "Das Schöne an der Straße war, dass sie über den Fluß führte."],
  ])("guesses %s when the western reading looks wrong, and says that it guessed", (way, encoding, text) => {
    expect(readText(old(text, way))).toEqual({ text, encoding });
  });
  it.each([
    "Ça été très drôle : « l’été » à côté de l’église, là-bas… après le dîner.",
    "¿Dónde está el niño? ¡Aquí, señor! La canción de mañana empezó así.",
    "Þetta er íslenska og það er gaman að lesa hana. Ég veit ekki hvað það þýðir.",
    "Über den Fluß führte die schöne Straße – „Müller“ sagte: ‚Grüße‘.",
    "Não há razão para informações; a situação é ótima. 3×4 = 12, 5°C.",
  ])("leaves a western text alone and asks nothing: %s", (text) => {
    expect(readText(old(text, "windows-1252"))).toEqual({ text });
  });
  it("reads it the way the person chooses", () => {
    const bytes = old("Привет, море", "koi8-r");
    expect(readText(bytes, "", "cyrillic")).toEqual({ text: "Привет, море", encoding: "cyrillic" });
    expect(readText(bytes, "", "western").text).toBe(new TextDecoder("windows-1252").decode(bytes));
    // UTF-8 tells by itself: nothing is asked and nothing chosen.
    expect(readText(utf8("Café"), "", "cyrillic")).toEqual({ text: "Café" });
  });
  it("reads two-byte Hindi and Russian without a mark, and drops a stray zero", () => {
    for (const text of ["राम नदी के किनारे रहता था।\n", "Море было тихим.\n"]) {
      expect(decodeText(utf16(text, false, false))).toBe(text);
      expect(isText(utf16(text, false, false))).toBe(true);
    }
    const stray = utf8("First line\0 here. " + "More words. ".repeat(8));
    expect(isText(stray)).toBe(true);
    expect(decodeText(stray)).toMatch(/^First line here\./);
    // A table of figures with tabs is no two-byte text.
    expect(decodeText(utf8("1\t2\t3\t4\t5\t6\n"))).toBe("1\t2\t3\t4\t5\t6\n");
  });
  it.each([
    "Trăm năm trong cõi người ta, chữ tài chữ mệnh khéo là ghét nhau. Trải qua một cuộc bể dâu.",
    "Příliš žluťoučký kůň úpěl ďábelské ódy. Šťastný čtenář četl večer při svíčce.",
    "Wszyscy ludzie rodzą się wolni i równi. Zażółć gęślą jaźń. ".repeat(3),
  ])("reads western two-byte text without a mark, however many accents it has: %s", (text) => {
    for (const big of [false, true]) {
      expect(isText(utf16(text, big, false))).toBe(true);
      expect(decodeText(utf16(text, big, false))).toBe(text);
    }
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
