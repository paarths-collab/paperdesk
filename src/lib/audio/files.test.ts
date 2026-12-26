import { describe, expect, it } from "vitest";
import { id3Chapters, readAudio } from "./files";

const bytes = (...parts: (string | number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((p) => [...(typeof p === "string" ? new TextEncoder().encode(p) : p)]));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => be32(n).reverse();
/** One silent MPEG-1 layer III frame: 128 kbit/s at 44.1 kHz. */
const FRAME = (() => { const f = new Uint8Array(417); f.set([0xff, 0xfb, 0x90, 0x00]); return f; })();
const frames = (n: number) => bytes(...Array.from({ length: n }, () => FRAME));
const chap = (title: string, ms: number) => {
  const name = bytes("TIT2", be32(title.length + 1), [0, 0, 3], title);
  const body = bytes(title, [0], be32(ms), be32(ms + 1), be32(0), be32(0), name);
  return bytes("CHAP", be32(body.length), [0, 0], body);
};
const id3 = (...tags: Uint8Array[]) => { const body = bytes(...tags); return bytes("ID3", [3, 0, 0], [0, 0, (body.length >> 7) & 127, body.length & 127], body); };

describe("sound files", () => {
  it("measures an MP3 by its frames, past a tag and junk, and cuts it at frame boundaries", async () => {
    const file = new Blob([id3(chap("One", 0), chap("Two", 5000)), new Uint8Array([0, 1, 2]), frames(1000), "TAG" + " ".repeat(125)]);
    const info = (await readAudio(file))!;
    expect(info.seconds).toBeCloseTo((1000 * 1152) / 44100, 2);
    expect(info.chapters).toEqual([{ title: "One", start: 0 }, { title: "Two", start: 5 }]);
    const chunks = info.chunks(10);
    expect(chunks.map((c) => Math.round(c.t0))).toEqual([0, 10, 20]);
    for (const c of chunks) expect([...new Uint8Array(await (await c.blob()).slice(0, 2).arrayBuffer())]).toEqual([0xff, 0xfb]);
  });
  it("reads ID3 chapter marks in order", () => {
    expect(id3Chapters(id3(chap("B", 2000), chap("A", 1000)))).toEqual([{ title: "A", start: 1 }, { title: "B", start: 2 }]);
  });
  it("cuts a WAV into WAVs of its own", async () => {
    const data = new Uint8Array(16000 * 30), fmt = bytes("fmt ", le32(16), [1, 0, 1, 0], le32(8000), le32(16000), [2, 0, 16, 0]);
    const info = (await readAudio(new Blob([bytes("RIFF", le32(36 + data.length), "WAVE", fmt, "data", le32(data.length)), data])))!;
    expect(info.seconds).toBe(30);
    const chunks = info.chunks(12);
    expect(chunks.map((c) => [c.t0, c.t1])).toEqual([[0, 12], [12, 24], [24, 30]]);
    expect((await readAudio(await chunks[2].blob()))!.seconds).toBe(6);
  });
  it("takes nothing else for sound, and survives damage", async () => {
    for (const bad of [new Blob([]), new Blob(["just some words, and no sound at all"]), new Blob([bytes("RIFF", le32(9), "WAVE")]), new Blob(["OggS"]), new Blob([bytes(be32(24), "ftyp", "M4A ", be32(0))])]) {
      expect(await readAudio(bad)).toBeNull();
    }
  });
});
