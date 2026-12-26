import { describe, expect, it } from "vitest";
import { matchChapters, numberIn, shift } from "./match";

const CHAPTERS = [{ title: "Introduction", chars: 900 }, { title: "Chapter I. The River", chars: 9000 }, { title: "Chapter II. The Mill", chars: 14000 }, { title: "Chapter III. Home", chars: 6000 }];
const at = (name: string, minutes: number) => ({ name, seconds: minutes * 60 });

describe("matching a recording to the chapters", () => {
  it("reads chapter numbers from names", () => {
    expect([numberIn("emma_01_austen_64kb.mp3"), numberIn("Chapter IV.ogg"), numberIn("12 - Home.m4a"), numberIn("XII"), numberIn("The end.mp3")]).toEqual([1, 4, 12, 12, null]);
  });
  it("goes by numbers, order and length, with a file for the credits", () => {
    const got = matchChapters([at("book_00_intro.mp3", 1), at("book_01.mp3", 10), at("book_02.mp3", 15), at("book_03.mp3", 7)], CHAPTERS);
    expect(got.map((r) => (r.count ? r.chapter : -1))).toEqual([0, 1, 2, 3]);
    expect(matchChapters([at("01.mp3", 10), at("02.mp3", 15), at("03.mp3", 7)], CHAPTERS).map((r) => r.chapter)).toEqual([1, 2, 3]);
  });
  it("gives one file the whole book, and halves of a chapter to the same one", () => {
    expect(matchChapters([at("book.mp3", 32)], CHAPTERS)).toEqual([{ chapter: 0, count: 4 }]);
    const halves = matchChapters([at("01.mp3", 10), at("02 part a.mp3", 7.5), at("02 part b.mp3", 7.5), at("03.mp3", 7)], CHAPTERS);
    expect(halves.map((r) => r.chapter)).toEqual([1, 2, 2, 3]);
  });
  it("moves what follows along when one is put right", () => {
    const reads = [{ chapter: 0, count: 1 }, { chapter: 1, count: 1 }, { chapter: 2, count: 1 }];
    expect(shift(reads, 0, 1, 4)).toEqual([{ chapter: 1, count: 1 }, { chapter: 2, count: 1 }, { chapter: 3, count: 1 }]);
    expect(shift(reads, 1, -1, 4)[1].count).toBe(0);
    expect(shift(reads, 1, 3, 4)).toEqual([{ chapter: 0, count: 1 }, { chapter: 3, count: 1 }, { chapter: 3, count: 0 }]);
  });
  it("copes with nothing", () => {
    expect(matchChapters([], CHAPTERS)).toEqual([]);
    expect(matchChapters([at("a.mp3", 1)], [])).toEqual([{ chapter: 0, count: 0 }]);
  });
});
