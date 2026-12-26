// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanHindi } from "./engine";
import { reflow, type OcrPage } from "./reflow";
import { judgePage } from "./scan";

const line = (text: string, y: number, x = 100, right = 900) => ({ box: [x, y, right, y + 20], words: text.split(" ").map((t, i) => ({ t, c: 95, box: [x + i * 10, y, x + i * 10 + 8, y + 20] })) });
const page = (n: number, lines: ReturnType<typeof line>[]): OcrPage => ({
  height: 1400,
  blocks: [
    { box: [300, 40, 700, 60], paragraphs: [{ lines: [line("THE QUIET ORCHARD", 40, 300, 700)] }] },
    { box: [100, 200, 900, 1100], paragraphs: [{ lines }] },
    { box: [480, 1320, 520, 1340], paragraphs: [{ lines: [line(String(n), 1320, 480, 520)] }] },
  ],
});

describe("what kind of page it is", () => {
  const base = { text: "", cover: 1, hidden: 0, shown: 0 };
  it("tells a picture from text", () => {
    expect(judgePage(base)).toBe("scan");
    expect(judgePage({ ...base, cover: 0 })).toBe("empty");
    expect(judgePage({ ...base, text: "An ordinary page of words, quite long enough.", cover: 0, shown: 40 })).toBe("text");
    expect(judgePage({ ...base, text: "A scan that carries its own hidden words already.", hidden: 40 })).toBe("scan-with-text-layer");
    expect(judgePage({ ...base, text: "\uE000\uE001\uE002\uE003\uE004\uE005\uE006\uE007\uE008\uE009\uE00A\uE00B\uE00C\uE00D\uE00E\uE00F\uE010\uE011\uE012\uE013\uE014\uE015\uE016\uE017\uE018\uE019", cover: 0 })).toBe("text-unreadable");
  });
});

describe("making pages into text", () => {
  it("drops running heads and page numbers and joins words over the page", () => {
    const { paragraphs } = reflow([
      page(11, [line("The gardener walked through the orchard and coun-", 200), line("ted the apples that had fallen in the night because", 230)]),
      page(12, [line("she believed in attention.", 200, 100, 500)]),
      page(13, [line("Another morning came.", 200, 100, 500)]),
    ], []);
    const text = paragraphs.map((p) => p.text).join("\n");
    expect(text).toContain("counted the apples");
    expect(text).toContain("because she believed");
    expect(text).not.toMatch(/QUIET|1[123]/);
  });
  it("cleans up Hindi", () => {
    expect(cleanHindi("क्\u094Dया")).toBe("क्या");
    expect(cleanHindi("है|")).toBe("है।");
  });
});
