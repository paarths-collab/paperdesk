// The interface follows the browser's own text size: letters are set in rem, never in px. (A cover is a picture of a
// cover, so its lettering goes with its size.)
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sheets = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
  f.isDirectory() ? sheets(join(dir, f.name)) : f.name.endsWith(".css") || f.name === "kit.js" ? [join(dir, f.name)] : []);
const PIXELS = /(?<![\w-])(?:font|font-size|line-height)\s*:[^;{}"`]*?(?<![\w.-])\d*\.?\d+px/;

describe("text size", () => {
  it("is set in rem, so that it grows with the browser’s setting", () => {
    const fixed = sheets(__dirname).flatMap((file) => readFileSync(file, "utf8").split("}").filter((rule) => PIXELS.test(rule) && !/\.thumb \.tt\b/.test(rule)).map((rule) => `${file}: ${rule.trim().slice(-90)}`));
    expect(fixed).toEqual([]);
  });

  it("leaves the words of the broken-screen card’s buttons room to wrap", () => {
    expect(readFileSync(join(__dirname, "styles.css"), "utf8")).toMatch(/\[role="alert"\] \.btns \.btn \{[^}]*white-space: normal/);
  });
});
