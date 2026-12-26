import { describe, expect, it } from "vitest";
import { signs } from "./symbols";

const all = (font: string, from = 0x21, to = 0xfe) => Array.from({ length: to - from + 1 }, (_, i) => signs(String.fromCharCode(0xf000 + from + i), font));

describe("signs", () => {
  it("knows every code of the Symbol font", () => {
    // Without a sign: 7F, 80 to 9F, and the apple at F0.
    expect(all("Symbol").reduce((n, s) => n + s.unknown, 0)).toBe(1 + 32 + 1);
    expect(all("Symbol", 0x41, 0x5a).map((s) => s.text).join("")).toBe("ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ");
    expect(all("Symbol", 0xb0, 0xbc).map((s) => s.text).join("")).toBe("°±″≥×∝∂•÷≠≡≈…");
    expect(all("Symbol", 0xe5, 0xe5)[0].text + all("Symbol", 0xf2, 0xf2)[0].text).toBe("∑∫");
  });
  it("knows what Word puts in by itself, and the common ones of Wingdings", () => {
    const code = (...c: number[]) => signs(String.fromCharCode(...c.map((x) => 0xf000 + x)), "Wingdings").text;
    expect(code(0xe0, 0xdf, 0xe8, 0xf3, 0x4a, 0x4b, 0x4c)).toBe("→←➔⇔☺😐☹");
    expect(code(0xfb, 0xfc, 0xfd, 0xfe, 0x6f, 0xa8, 0xa7, 0x6c, 0x6e, 0x76, 0xd8, 0xab, 0x81, 0x8c)).toBe("✗✓☒☑☐☐▪●■❖➢★①❶");
  });
  it("leaves ordinary words and real signs alone", () => {
    expect(signs("Straße □ → β", "Calibri")).toEqual({ text: "Straße □ → β", unknown: 0 });
    expect(signs("→ ✓", "Wingdings")).toEqual({ text: "→ ✓", unknown: 0 });
  });
});
