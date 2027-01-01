// @vitest-environment jsdom
// The author's line, from whole files and saved pages: it leaves the text only when it surely is one, is the only one,
// and its name is shown. Everything else stays.
import { describe, expect, it } from "vitest";
import { extractArticle } from "../extract/article";
import { importFile } from "./index";
import { fileOf, para, wordFile } from "./testing";

const REST = [
  "The street was quiet that morning, and nobody came to the door for a long time, so we went back to the kitchen and waited there with the lamp on until the rain had stopped.",
  "Nobody said a word about it afterwards. The letter lay on the table for a week, and then it was gone, and we never found out who had taken it or what had been in it.",
];
const paras = (lines: string[]) => lines.map((l) => `<p>${l}</p>`).join("");
const read = async (text: string, name: string) => (await importFile(fileOf(text, name))).result;
const link = (title: string, body: string) =>
  extractArticle(`<!doctype html><html><head><title>${title}</title></head><body><nav><a href="/">Home</a></nav><main><article><h1>${title}</h1>${body}${paras([...REST, ...REST.map((r) => `${r} Later it all came out.`)])}</article></main></body></html>`, "https://stories.example.com/one");
const files = {
  md: (title: string, lines: string[]) => read(`# ${title}\n\n${[...lines, ...REST].join("\n\n")}\n`, "the-file.md"),
  txt: (title: string, lines: string[]) => read(`${title}\n\n${[...lines, ...REST].join("\n\n")}\n`, "the-file.txt"),
  docx: async (title: string, lines: string[]) => (await importFile(wordFile(para(title, "Title") + [...lines, ...REST].map((l) => para(l)).join(""), {}, "the-file.docx"))).result,
  html: (title: string, lines: string[]) => read(`<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1>${paras([...lines, ...REST])}</body></html>`, "the-file.html"),
};
const kinds = Object.entries(files);

describe.each(kinds)("a %s file", (_kind, open) => {
  it("takes the whole name from the line under the title", async () => {
    const r = await open("Jane Eyre", ["By Charlotte Brontë"]);
    expect([r.title, r.author]).toEqual(["Jane Eyre", "Charlotte Brontë"]);
    expect(r.text).not.toContain("Charlotte");
  });
  it.each(["BY THE TIME WE GOT HOME, THE HOUSE WAS EMPTY.", "Von Neumann Architecture", "Door County, Wisconsin"])("keeps “%s”", async (line) => {
    const r = await open("Lecture 3", [line]);
    expect(r.author).toBe("");
    expect(r.text).toContain(line);
  });
});

describe("a .txt file", () => {
  const verse = "The river runs red in the evening light\nAnd nobody knows where it goes";
  it.each([["a blank line follows the verse", `${verse}\n\nI followed it down.\n`], ["there is no blank line at all", `${verse}\n`]])("keeps what stands right under the author's line: %s", async (_, under) => {
    const r = await read(`Red River\nBy Ada Brook\n${under}`, "song.txt");
    expect([r.title, r.author]).toEqual(["Red River", "Ada Brook"]);
    expect(r.text).toContain("The river runs red");
    expect(r.text).not.toContain("Ada Brook");
  });
  it("leaves a poem alone whose second line only looks like one", async () => {
    const r = await read("We walked the whole night long\nBy Hill and Dale\nuntil the morning came\nand found us at the gate\n", "poem.txt");
    expect([r.title, r.author]).toEqual(["poem", ""]);
    expect(r.text).toContain("We walked the whole night long");
    expect((await read(`Night Walk\nby the river\n\n${REST[0]}\n`, "walk.txt")).author).toBe("");
  });
  it.each([
    ["We walked the whole night long", "by hill and stream and stone"], ["Leaving", "by train to Rome"], ["Leaving", "By Train to Rome"],
    ["The Road North", "by foot from Leeds to York"], ["We crossed the frozen lake at dawn", "by sledge and on our feet"], ["Night Walk", "by moonlight"],
  ])("keeps the verse that begins “%s” and names nobody", async (first, under) => {
    const r = await read(`${first}\n${under}\n\n${REST.join("\n\n")}\n`, "walked.txt");
    expect([r.title, r.author]).toEqual(["walked", ""]);
    for (const line of [first, under]) for (const l of line.split("\n")) expect(r.text).toContain(l);
  });
  it.each(["A. A. Milne", "A. S. Byatt", "I. A. Richards", "Edgar A. Poe", "He Jiankui", "Nguyen Thi An"])("finds title and author over “By %s” and a paragraph right below", async (name) => {
    const r = await read(`The Harbour\nBy ${name}\n${REST[0]}\n\n${REST[1]}\n`, "the-file.txt");
    expect([r.title, r.author]).toEqual(["The Harbour", name]);
  });
  it.each([
    ["By bell hooks", "bell hooks", false], ["by e. e. cummings", "e. e. cummings", false], ["By Ada Brook, 12 March 2024", "Ada Brook", true],
    ["By Ada Brook, staff writer", "Ada Brook", true], ["By Ada Brook, Staff Writer", "Ada Brook", true], ["By Ada Brook, translated by Sam Lee", "Ada Brook", true],
    ["By Ada Brook and Sam Lee, staff writers", "Ada Brook and Sam Lee", true],
  ])("keeps the title over “%s”", async (line, author, stays) => {
    const r = await read(`The Harbour\n${line}\n\n${REST.join("\n\n")}\n`, "the-file.txt");
    expect([r.title, r.author]).toEqual(["The Harbour", author]);
    expect(r.text.includes(line)).toBe(stays);
  });
});

it("keeps a Markdown poem's first line when it is also the title", async () => {
  const r = await read("# Who am I?\n\nWho am I?\n\nI am a boat.\n", "poem.md");
  expect(r.text.startsWith("Who am I?")).toBe(true);
});

describe("a saved page", () => {
  const poems = ["He stands on one thin leg all day.", "It carries all of us across.", "The water goes on talking to itself."];
  it("keeps every short piece and name when several have their own author", async () => {
    const names = ["Ada Brook", "Sam Lee", "Kim Roe"];
    const r = await link("Three small poems", "<p>Three readers sent us a poem of their own about the river.</p>" + poems.map((poem, i) => `<h2>Poem ${i + 1}</h2><p>By ${names[i]}</p><p>${poem}</p>`).join(""));
    for (const poem of poems) expect(r.text).toContain(poem);
    for (const name of names) expect(`${r.author} ${r.text}`).toContain(name);
  });
  it("keeps every short piece when each has an author and a date", async () => {
    const names = ["Ada Brook", "Sam Lee", "Kim Roe"];
    const r = await link("Three dated poems", poems.map((poem, i) => `<h2>Poem ${i + 1}</h2><p>By ${names[i]}</p><p>March ${i + 1}, 2024</p><p>${poem}</p>`).join(""));
    for (const poem of poems) expect(r.text).toContain(poem);
    for (const name of names) expect(`${r.author} ${r.text}`).toContain(name);
  });
  it("shows the one author whose line it leaves out, and keeps the line under it", async () => {
    const r = await link("The Flood", paras(["By Jane Doe", "What I learned from a winter on the island.", "March 3, 2024"]));
    expect(r.author).toBe("Jane Doe");
    expect(r.text.startsWith("What I learned")).toBe(true);
  });
  it.each(["Por Gabriel García Márquez", "Von Neumann Architecture", "“By Jove!”"])("keeps “%s” in an English text", async (line) => {
    expect((await link("Notes", paras([line]))).text).toContain(line);
  });
  it("shows the author of a page in Spanish", async () => {
    const es = "El río había crecido desde el domingo, despacio al principio y de pronto muy deprisa, y cuando alguien pensó en las barcas ya estaba por encima del camino de abajo y en los huertos de detrás de la iglesia.";
    const r = await extractArticle(`<!doctype html><html lang="es"><head><title>La crecida</title></head><body><main><article><h1>La crecida</h1>${paras(["Por Gabriel García Márquez", es, `${es} Nadie durmió.`, `${es} Por la mañana el agua se había ido.`])}</article></main></body></html>`, "https://stories.example.com/dos");
    expect(r.author).toBe("Gabriel García Márquez");
    expect(r.text.startsWith("El río")).toBe(true);
  });
  it("doesn't show a sentence as the author", async () => {
    expect((await link("The Storm", paras(["BY NOW IT WAS DARK."]))).author).toBe("");
  });
});
