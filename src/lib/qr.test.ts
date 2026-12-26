import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { qr, qrPath } from "./qr";

// The expected squares were made with another encoder (python-qrcode, level M, mask 2) from the same words.
const known: [string, number, string][] = [
  ["x".repeat(14), 21, "3603b79680a32d38a1126ca03118af0396297c0086baa2c5e8e1274745f0cb2b"],
  ["https://example.com/a?b=1", 25, "c181d8179c3dc3a8381604ef53301eece87dd4c7f07f3d43f733f8d8e71c29ee"],
  ["w".repeat(152), 49, "db3cbe01507210fa1f23785910390dc64add976e0cda70a7cc923a1277fd9d4e"],
];

it("draws the same squares as the known codes", () => {
  for (const [text, side, sum] of known) {
    const m = qr(text, 2)!;
    expect(m.length).toBe(side);
    expect(createHash("sha256").update(m.map((r) => r.map(Number).join("")).join("")).digest("hex")).toBe(sum);
  }
});

it("takes up to 213 bytes, and says no to more", () => {
  expect(qr("u".repeat(213))!.length).toBe(57);
  expect(qr("u".repeat(214))).toBeNull();
  expect(qr("न".repeat(72))).toBeNull();
  expect(qrPath([[true, false]])).toBe("M4 4h1v1h-1z");
});
