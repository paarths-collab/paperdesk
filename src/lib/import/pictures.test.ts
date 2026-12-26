// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fit, picturesIn, sizeOf, typeOf } from "./pictures";
import { startWork } from "./steps";
import { pngOf } from "./testing";
import type { Bytes } from "./zip";

const bytes = (...parts: (string | number[])[]): Bytes => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const two = (n: number) => [n >> 8, n & 255], low = (n: number) => [n & 255, n >> 8], three = (n: number) => [n & 255, (n >> 8) & 255, n >> 16];
/** A JPEG's first parts: perhaps the camera's own (Exif) with how it was held, then the frame with the size. */
const jpeg = (w: number, h: number, held = 0) => bytes([0xff, 0xd8], held ? [0xff, 0xe1, ...two(34)] : [], held ? "Exif\0\0MM\0*" : "", held ? [0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, held, 0, 0, 0, 0, 0, 0] : [], [0xff, 0xc0, 0, 17, 8, ...two(h), ...two(w), 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const pack = (files: Record<string, Bytes>) => picturesIn({ bytes: async (n, most = Infinity) => { if (!files[n]) throw new Error("not there"); return files[n].subarray(0, most) as Bytes; } });

describe("sizeOf", () => {
  it.each<[string, Bytes, string, number, number]>([
    ["PNG", pngOf(320, 200) as Bytes, "image/png", 320, 200],
    ["GIF", bytes("GIF89a", low(12), low(34), [0, 0, 0]), "image/gif", 12, 34],
    ["JPEG", jpeg(640, 480), "image/jpeg", 640, 480],
    ["a photo taken sideways", jpeg(640, 480, 6), "image/jpeg", 480, 640],
    ["a photo taken upright", jpeg(640, 480, 1), "image/jpeg", 640, 480],
    ["WebP", bytes("RIFF\0\0\0\0WEBPVP8 ", [0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a], low(300), low(200)), "image/webp", 300, 200],
    ["WebP with more in it", bytes("RIFF\0\0\0\0WEBPVP8X", [10, 0, 0, 0, 0, 0, 0, 0], three(2999), three(1999)), "image/webp", 3000, 2000],
    ["SVG", bytes('<?xml version="1.0"?><svg xmlns="x" viewBox="0 0 120 60">'), "image/svg+xml", 120, 60],
    ["SVG in points", bytes('<svg width="100pt" height="50.4pt" viewBox="0 0 9 9">'), "image/svg+xml", 100, 50],
  ])("knows a %s", (_, b, type, width, height) => { expect(sizeOf(b)).toEqual({ type, width, height }); });

  it("isn't misled by broken files", () => {
    expect(sizeOf(jpeg(640, 480).subarray(0, 9) as Bytes)).toBeNull();
    expect(sizeOf(bytes("GIF89a", [0]))).toBeNull();
    expect(typeOf(bytes("<html><p>Not found"))).toBe("");
  });
});

describe("picturesIn", () => {
  const html = (...tags: string[]) => tags.map((t) => `<figure>${t}</figure>`).join("\n");

  it("keeps room for a picture's size, and never enlarges it", async () => {
    expect(fit(4000, 3000)).toEqual({ width: 1000, height: 750 });
    expect(fit(80, 60)).toEqual({ width: 80, height: 60 });
    const pics = pack({ "a b.png": pngOf(2000, 500) as Bytes });
    expect(await pics.tag("a b.png", 'A "wide" view')).toBe('<img data-asset="a b.png" alt="A &quot;wide&quot; view" width="1000" height="250">');
    expect(await pics.tag("lost.png", "")).toBe("");
    expect(pics.lost()).toBe(1);
  });

  it("puts pictures in until the item is full, and leaves the rest in the file", async () => {
    const files = Object.fromEntries([1, 2, 3, 4].map((n) => [`${n}.png`, pngOf(400 + n, 400, 600_000) as Bytes])), pics = pack(files), tags: string[] = [];
    for (const n of Object.keys(files)) tags.push(await pics.tag(n, n));
    const { html: out, left } = await pics.fill(html(...tags), "words", startWork());
    // 600,000 bytes are 800,000 letters: two of them fit into two million.
    expect(out.match(/src="data:image\/png;base64,/g)).toHaveLength(2);
    expect(left).toBe(2);
    expect(out).toContain(`<figure>${tags[3]}</figure>`);
    expect(out.length).toBeLessThan(2_001_000);
  });

  it("counts a picture that is used again each time, and leaves less room in a long book", async () => {
    const pics = pack({ "star.png": pngOf(40, 40, 20_000) as Bytes, "big.png": pngOf(400, 400, 700_000) as Bytes }), star = await pics.tag("star.png", ""), big = await pics.tag("big.png", "");
    const many = await pics.fill(html(...Array(100).fill(star), big), "words", startWork());
    expect(many.left).toBe(1);
    expect(many.html).toContain('src="data:');
    expect(many.html.match(/<img src/g)).toHaveLength(1);
    const long = await pics.fill(html(big), "word ".repeat(1_250_000), startWork());
    expect(long.left).toBe(1);
  });
});
