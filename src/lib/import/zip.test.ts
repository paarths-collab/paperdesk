import { describe, expect, it } from "vitest";
import { makeZip, zipFile } from "./testing";
import { ENTRY_MAX, openZip } from "./zip";

const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe("openZip", () => {
  it("lists and unpacks deflated and stored entries", async () => {
    const files = { mimetype: "application/epub+zip", "a/one.txt": "One ".repeat(500), "a/ünö.txt": "Two" };
    for (const stored of [false, true]) {
      const zip = await openZip(zipFile(files, "x.zip", { stored }));
      expect(zip.names).toEqual(["mimetype", "a/one.txt", "a/ünö.txt"]);
      expect(text(await zip.bytes("a/one.txt"))).toBe(files["a/one.txt"]);
      expect(text(await zip.bytes("mimetype"))).toBe("application/epub+zip");
    }
  });

  it("finds names whatever their letter case or %20", async () => {
    const zip = await openZip(zipFile({ "OEBPS/My Chapter.xhtml": "x" }, "x.zip"));
    expect(zip.find("OEBPS/My%20Chapter.xhtml")).toBe("OEBPS/My Chapter.xhtml");
    expect(zip.find("oebps/my chapter.XHTML")).toBe("OEBPS/My Chapter.xhtml");
    expect(zip.find("other")).toBe("");
    expect(text(await zip.bytes("oebps/my%20chapter.xhtml"))).toBe("x");
  });

  it("finds a name whose accents are written the other way", async () => {
    const mac = "Capítulo é.xhtml".normalize("NFD"), zip = await openZip(zipFile({ [mac]: "x" }, "x.zip"));
    expect(zip.find("Capítulo é.xhtml".normalize("NFC"))).toBe(mac);
    expect(zip.find(encodeURIComponent("Capítulo é.xhtml".normalize("NFC")))).toBe(mac);
  });

  it("opens archives with something in front of them or a comment behind", async () => {
    const zip = await openZip(zipFile({ a: "hello" }, "x.zip", { before: new Uint8Array(37), comment: "a note PK at the end" }));
    expect(text(await zip.bytes("a"))).toBe("hello");
  });

  it("gives only the beginning of an entry when that is enough", async () => {
    const zip = await openZip(zipFile({ a: "x".repeat(900_000) }, "x.zip"));
    const start = await zip.bytes("a", 1000);
    expect(start.length).toBeGreaterThanOrEqual(1000);
    expect(start.length).toBeLessThan(900_000);
    expect((await zip.bytes("a")).length).toBe(900_000);
  });

  it("doesn't believe the sizes in the headers", async () => {
    // Says 4 GB, holds five letters: they come out.
    const small = await openZip(zipFile({ a: "hello" }, "x.zip", { claim: { a: { size: 0xfffffffe } } }));
    expect(text(await small.bytes("a"))).toBe("hello");
    // Says ten bytes, unpacks to more than one entry may hold: stopped.
    const swells = await openZip(zipFile({ a: new Uint8Array(ENTRY_MAX + 1_000_000) }, "x.zip", { claim: { a: { size: 10 } } }));
    await expect(swells.bytes("a")).rejects.toMatchObject({ code: "too-big" });
  });

  it("stops when all entries together are too much, but may read one again and again", async () => {
    const big = new Uint8Array(70 * 1024 * 1024), zip = await openZip(zipFile({ a: big, b: big, c: big, d: big, e: big }, "x.zip"));
    for (let i = 0; i < 6; i++) expect((await zip.bytes("a")).length).toBe(big.length);
    for (const n of ["b", "c", "d"]) await zip.bytes(n);
    await expect(zip.bytes("e")).rejects.toMatchObject({ code: "too-big" });
  }, 30_000);

  it("says what is wrong with archives it can't open", async () => {
    const whole = makeZip({ a: "hello ".repeat(2000), b: "there" });
    const cut = new Blob([whole.slice(0, whole.length - 40) as Uint8Array<ArrayBuffer>]);
    await expect(openZip(cut)).rejects.toThrow("damaged or incomplete");
    await expect(openZip(new Blob(["not a zip at all"]))).rejects.toThrow("damaged or incomplete");
    await expect(openZip(new Blob([]))).rejects.toThrow("damaged or incomplete");
    await expect(openZip(zipFile({ a: "x" }, "x.zip", { zip64: true }))).rejects.toThrow("packed in a way");
    const odd = await openZip(zipFile({ a: "x", b: "y" }, "x.zip", { claim: { a: { flags: 1 }, b: { method: 14 } } }));
    await expect(odd.bytes("a")).rejects.toThrow("locked with a password");
    await expect(odd.bytes("b")).rejects.toThrow("packed in a way");
    await expect(odd.bytes("nowhere")).rejects.toThrow("damaged");
  });

  it("notices packed bytes that were changed or cut off", async () => {
    const bytes = makeZip({ a: "The quick brown fox. ".repeat(3000) });
    const bent = bytes.slice(); bent.fill(0xff, 60, 90);
    await expect((await openZip(new Blob([bent as Uint8Array<ArrayBuffer>]))).bytes("a")).rejects.toThrow("damaged");
    const long = await openZip(zipFile({ a: "x" }, "x.zip", { claim: { a: { packed: 5_000_000 } } }));
    await expect(long.bytes("a")).rejects.toThrow("damaged");
  });
});
