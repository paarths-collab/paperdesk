// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { startWork } from "./steps";
import { fileOf, prose } from "./testing";
import { textToItem } from "./text";
import { headingIn } from "./text-headings";

const open = (text: string, name = "story.txt") => textToItem(text, fileOf(text, name), startWork());
const html = async (text: string, name?: string) => (await open(text, name)).result.html;
/** Breaks a paragraph into lines of at most `width` letters, as old text files have them. */
const wrap = (s: string, width = 70, indent = "") => s.split(" ").reduce((a, w) => { const last = a.length - 1; if ((a[last] + " " + w).length > width) a.push(w); else a[last] += (a[last].trim() ? " " : "") + w; return a; }, [indent]).join("\n");
const P = (n: number, words = 60) => prose(words, n);
const heads = (s: string) => [...s.matchAll(/<(h\d)>(.*?)<\/h\d>/g)].map((m) => `${m[1]} ${m[2]}`);

describe("headingIn", () => {
  it.each(["CHAPTER ONE", "Chapter 12: The Storm", "Chapter the First", "Part II", "BOOK THE SECOND", "1. Kapitel", "Erstes Kapitel", "Chapitre premier", "Capítulo 3", "अध्याय १", "अध्याय 2: घर वापसी", "पहला अध्याय", "अध्याय ३", "Глава 5", "第三章 風", "PREFACE.", "Introduction", "Preface to the second edition"])("takes %s for a heading", (s) => { expect(headingIn(s)).toMatchObject({ sure: true }); });
  it.each(["Chapter one was the hardest to write.", "Part of me wanted to go", "Notes were taken by Sam", "I went home", "The end came quickly", "He read the first chapter", "Introduction was hard for me"])("leaves %s alone", (s) => { expect(headingIn(s)).toBeNull(); });
  it("isn't sure of numbers and capitals", () => {
    expect(headingIn("IV.")).toMatchObject({ sure: false, n: 4 });
    expect(headingIn("II. The Red-Headed League")).toMatchObject({ sure: false, n: 2, titled: true });
    expect(headingIn("THE STORM")).toMatchObject({ sure: false, n: 0 });
  });
});

describe("textToItem", () => {
  it("puts broken lines back together and keeps verse as it is", async () => {
    const verse = "O wild West Wind, thou\nbreath of Autumn’s being,\nThou, from whose";
    const out = await html([wrap(P(1)), wrap(P(2)), verse, wrap(P(3)), wrap(P(4))].join("\n\n"));
    expect(out.split("\n")).toEqual([P(1), P(2), "O wild West Wind, thou<br>breath of Autumn’s being,<br>Thou, from whose", P(3), P(4)].map((t) => `<p>${t}</p>`));
  });

  it("joins words cut at the end of a line, but not those with a hyphen of their own", async () => {
    const out = await html(`${wrap(P(1, 80))}\n\nIt was a truly remarkable day for everybody who had come from remark-\nable places near and far to see the well-\nknown river and the people who lived there\n\n${wrap(P(2, 80))}`);
    expect(out).toContain("come from remarkable places near and far to see the well-known river");
  });

  it("finds chapters, with the title below the number", async () => {
    const text = `CHAPTER ONE\n\nThe Harbour\n\n${wrap(P(1))}\n\n${wrap(P(2))}\n\nCHAPTER TWO\nThe Storm\n\n${wrap(P(3))}\n\nCHAPTER THREE\n\nIt was cold.\n\n${wrap(P(4))}`;
    expect(heads(await html(text))).toEqual(["h2 CHAPTER ONE: The Harbour", "h2 CHAPTER TWO: The Storm", "h2 CHAPTER THREE"]);
    expect(await html(text)).toContain("<p>It was cold.</p>");
  });

  it("takes a title of several lines, and a story's own numbers for its parts", async () => {
    const text = `CHAPTER ONE\nIN WHICH A SHIP COMES IN, AND NOBODY\nIN THE WHOLE TOWN KNOWS WHOSE IT IS\n\n${wrap(P(1))}\n\nCHAPTER TWO\n${wrap(P(2))}\n\n${wrap(P(3))}`;
    expect(await html(text)).toBe(`<h2>CHAPTER ONE: IN WHICH A SHIP COMES IN, AND NOBODY IN THE WHOLE TOWN KNOWS WHOSE IT IS</h2>\n<p>${P(1)}</p>\n<h2>CHAPTER TWO</h2>\n<p>${P(2)}</p>\n<p>${P(3)}</p>`);
    const stories = ["I. THE HARBOUR", "I.", wrap(P(1)), "II.", wrap(P(2)), "III.", wrap(P(3)), "II. THE STORM", wrap(P(4)), "III. HOME", wrap(P(5))].join("\n\n");
    expect(heads(await html(stories))).toEqual(["h2 I. THE HARBOUR", "h3 I.", "h3 II.", "h3 III.", "h2 II. THE STORM", "h2 III. HOME"]);
  });

  it("finds chapters that only the list of contents gives away", async () => {
    const list = "Contents\n\nThe harbour\nA storm at night\nHome\n\n", body = ["The harbour", "A storm at night", "Home"].map((t, i) => `${t}\n\n${wrap(P(i + 1))}`).join("\n\n");
    expect(await html(list + body)).toBe([1, 2, 3].map((n) => `<h2>${["The harbour", "A storm at night", "Home"][n - 1]}</h2>\n<p>${P(n)}</p>`).join("\n"));
  });

  it("doesn't take names under letters or printers' lines for chapters", async () => {
    const text = ["LONDON", "PRINTED BY THE TWO BROTHERS", "CHAPTER I", wrap(P(1)), "“CAROLINE BINGLEY.”", wrap(P(2)), "THE SECOND LETTER", wrap(P(3)), "CHAPTER II", wrap(P(4))].join("\n\n");
    expect(heads(await html(text))).toEqual(["h2 CHAPTER I", "h3 THE SECOND LETTER", "h2 CHAPTER II"]);
  });

  it("takes chapters numbered in words, and a story named in capitals right above its text", async () => {
    for (const names of [["अध्याय एक", "अध्याय दो", "अध्याय तीन"], ["Kapitel Eins", "Kapitel Zwei", "Kapitel Drei"], ["Fünftes Kapitel", "Sechstes Kapitel", "Siebtes Kapitel"]]) {
      expect(heads(await html(names.flatMap((n, i) => [n, wrap(P(i + 1))]).join("\n\n")))).toEqual(names.map((n) => `h2 ${n}`));
    }
    const stories = ["Some words first.", "THE SISTERS", wrap(P(1)), wrap(P(4)), wrap(P(5)), "AN ENCOUNTER", wrap(P(2)), wrap(P(6)), wrap(P(7)), "EVELINE", wrap(P(3)), wrap(P(8)), wrap(P(9))].join("\n\n");
    expect(heads(await html(stories)).map((h) => h.slice(3))).toEqual(["THE SISTERS", "AN ENCOUNTER", "EVELINE"]);
    // Three short lines that only happen to mention a chapter are not three chapters.
    expect(heads(await html([wrap(P(1)), "The last chapter", wrap(P(2)), "A new chapter?", wrap(P(3))].join("\n\n")))).toEqual([]);
  });

  it("joins lines of uneven length, and one row of stars is enough", async () => {
    const uneven = (s: string) => s.split(" ").reduce((a, w) => { const last = a.length - 1; if ((a[last] + " " + w).length > 66 + ((a.length * 7) % 10)) a.push(w); else a[last] += (a[last] ? " " : "") + w; return a; }, [""]).join("\n"), stars = "*    *    *    *";
    const out = await html([uneven(P(1)), stars, stars, stars, uneven(P(2)), uneven(P(3))].join("\n\n"));
    expect(out).toBe(`<p>${P(1)}</p>\n<hr>\n<p>${P(2)}</p>\n<p>${P(3)}</p>`);
  });

  it("nests chapters under parts, and takes numbers for chapters when they go up", async () => {
    expect(heads(await html(["Part One", "I.", wrap(P(1)), "II.", wrap(P(2)), "Part Two", "III.", wrap(P(3))].join("\n\n")))).toEqual(["h2 Part One", "h3 I.", "h3 II.", "h2 Part Two", "h3 III."]);
    // A stray number isn't a chapter.
    expect(heads(await html([wrap(P(1)), "7", wrap(P(2)), "3", wrap(P(3))].join("\n\n")))).toEqual([]);
  });

  it("leaves out the list of contents, and keeps a list that isn't one", async () => {
    const list = "CONTENTS\n\n   Chapter 1. The Harbour\n   Chapter 2. The Storm\n   Chapter 3. Home\n   Chapter 4. The End of It\n\n", body = ["The Harbour", "The Storm", "Home", "The End of It"].map((t, i) => `Chapter ${i + 1}. ${t}\n\n${wrap(P(i + 1))}`).join("\n\n");
    expect(heads(await html(list + body))).toEqual(["h2 Chapter 1. The Harbour", "h2 Chapter 2. The Storm", "h2 Chapter 3. Home", "h2 Chapter 4. The End of It"]);
    expect(await html(list + body)).not.toContain("CONTENTS");
    expect(await html(list + wrap(P(1)))).toContain("Chapter 1. The Harbour<br>Chapter 2. The Storm");
  });

  it("takes each long line for a paragraph, and an empty line for a pause", async () => {
    const lines = [1, 2, 3, 4, 5, 6, 7].map((n) => P(n, 50));
    expect(await html([...lines.slice(0, 4), "", ...lines.slice(4)].join("\n"))).toBe([...lines.slice(0, 4).map((l) => `<p>${l}</p>`), "<hr>", ...lines.slice(4).map((l) => `<p>${l}</p>`)].join("\n"));
    expect(await html(lines.join("\n\n"))).toBe(lines.map((l) => `<p>${l}</p>`).join("\n"));
  });

  it("finds headings among lines that are all paragraphs", async () => {
    const text = ["Chapter 1", P(1), P(2), "Chapter 2", P(3), "- milk", "- eggs"].join("\n");
    expect(await html(text)).toBe(`<h2>Chapter 1</h2>\n<p>${P(1)}</p>\n<p>${P(2)}</p>\n<h2>Chapter 2</h2>\n<p>${P(3)}</p>\n<p>- milk</p>\n<p>- eggs</p>`);
  });

  it("starts paragraphs at indents where there are no empty lines", async () => {
    const out = await html([1, 2, 3, 4, 5].map((n) => wrap(P(n, 40), 60, "   ")).join("\n"));
    expect(out).toBe([1, 2, 3, 4, 5].map((n) => `<p>${P(n, 40)}</p>`).join("\n"));
  });

  it("makes lists of lines with dots, and keeps columns", async () => {
    expect((await open("Shopping\n\n- milk\n- eggs from\n  the market\n\n1. Mix\n2. Bake\n\n- Hello.\n- Goodbye.")).result).toMatchObject({ title: "Shopping", html: "<ul><li>milk</li><li>eggs from the market</li></ul>\n<ol><li>Mix</li><li>Bake</li></ol>\n<p>- Hello.<br>- Goodbye.</p>" });
    expect(await html(`${wrap(P(1))}\n\n  River     Level\n  Severn    4.1\n  Thames    3.2\n\n${wrap(P(2))}`)).toContain("<pre>River     Level\nSevern    4.1\nThames    3.2</pre>");
  });

  it("finds the title and the author in the first lines, else in the file's name", async () => {
    expect((await open(`The Tides\nby Ada Brook\n\n${wrap(P(1))}`)).result).toMatchObject({ title: "The Tides", author: "Ada Brook", html: `<p>${P(1)}</p>` });
    expect((await open(`Title: The Tides\nAuthor: Ada Brook\n\n${wrap(P(1))}`)).result).toMatchObject({ title: "The Tides", author: "Ada Brook", html: `<p>${P(1)}</p>` });
    expect((await open(`${P(1)}\n\n${P(2)}`, "the_tides.txt")).result).toMatchObject({ title: "the tides", author: "", siteName: "the_tides.txt", extractor: "text", lang: "en" });
    expect((await open(`The Tides\n\n${P(1)}\n\n${P(2)}`)).result).toMatchObject({ title: "The Tides", html: `<p>${P(1)}</p>\n<p>${P(2)}</p>` });
    // A greeting may become the title, but it stays in the text.
    expect((await open(`Dear Sam\n\n${P(1)}`)).result).toMatchObject({ title: "Dear Sam", html: `<p>Dear Sam</p>\n<p>${P(1)}</p>` });
    expect((await open(`Chapter 1\n\n${P(1)}`)).result).toMatchObject({ title: "story", html: `<h2>Chapter 1</h2>\n<p>${P(1)}</p>` });
  });

  it("cuts a Project Gutenberg text to the book and one line that says where it is from", async () => {
    const text = `The Project Gutenberg eBook of The Tides\n\nThis ebook is for the use of anyone anywhere.\n\nTitle: The Tides\n\nAuthor: Ada Brook\n\nRelease date: May 1, 2001 [eBook #1234]\n\n*** START OF THE PROJECT GUTENBERG EBOOK THE TIDES ***\n\nProduced by Someone Kind\n\n\nTHE TIDES\n\nby Ada Brook\n\n\nCHAPTER I\n\n${wrap(P(1))}\n\nHe _never_ went--or so\nthey said.\n\n*       *       *       *       *\n\n${wrap(P(2))}\n\n[Illustration]\n\nCHAPTER II\n\n${wrap(P(3))}\n\n*** END OF THE PROJECT GUTENBERG EBOOK THE TIDES ***\n\nUpdated editions will replace the previous one.`;
    const { result } = await open(text, "pg1234.txt");
    expect(result).toMatchObject({ title: "The Tides", author: "Ada Brook", siteName: "Project Gutenberg" });
    expect(result.html.split("\n")).toEqual(["<h2>CHAPTER I</h2>", `<p>${P(1)}</p>`, "<p>He <em>never</em> went—or so they said.</p>", "<hr>", `<p>${P(2)}</p>`, "<h2>CHAPTER II</h2>", `<p>${P(3)}</p>`, "<p>This text comes from Project Gutenberg (www.gutenberg.org), ebook 1234.</p>"]);
  });

  it("reads Hindi", async () => {
    const line = "राम एक छोटे से गाँव में रहता था और वह हर दिन नदी के किनारे जाता था जहाँ उसे बहुत शांति मिलती थी।", text = `अध्याय १\n\nनदी\n\n${wrap(Array(6).fill(line).join(" "), 60)}\n\nअध्याय २\n\n${wrap(Array(6).fill(line).join(" "), 60)}`;
    const { result } = await open(text, "कहानी.txt");
    expect(result).toMatchObject({ title: "कहानी", lang: "hi" });
    expect(result.html).toBe(`<h2>अध्याय १: नदी</h2>\n<p>${Array(6).fill(line).join(" ")}</p>\n<h2>अध्याय २</h2>\n<p>${Array(6).fill(line).join(" ")}</p>`);
  });

  it("shows signs of HTML as they are", async () => {
    expect(await html("Use <b> & </b> here.\n\nAnd <script>alert(1)</script>.")).toBe("<p>Use &lt;b&gt; &amp; &lt;/b&gt; here.</p>\n<p>And &lt;script&gt;alert(1)&lt;/script&gt;.</p>");
  });
});
