// @vitest-environment jsdom
// Made-up files in the shape of real exports, with words from books long out of copyright.
import { describe, expect, it } from "vitest";
import { detectAll } from "./testing";

const SEP = "==========";
const clip = (entries: [string, string, string][]) => entries.map(([title, meta, text]) => `\ufeff${title}\r\n- ${meta}\r\n\r\n${text}\r\n${SEP}\r\n`).join("");
const MOBY = "Moby Dick (Herman Melville)";

describe("My Clippings.txt", () => {
  it("reads highlights, notes and places, and puts a note with its highlight", () => {
    const read = detectAll("My Clippings.txt", clip([
      [MOBY, "Your Highlight on page 5 | Location 62-64 | Added on Monday, March 5, 2024 2:12:00 PM", "Call me Ishmael."],
      [MOBY, "Your Note on page 5 | Location 64 | Added on Monday, March 5, 2024 2:13:00 PM", "The most famous first line"],
      [MOBY, "Your Bookmark on page 9 | Location 120 | Added on Monday, March 5, 2024 2:14:00 PM", ""],
      [MOBY, "Your Note on Location 900 | Added on Tuesday, March 6, 2024 9:00:00 AM", "A note on its own"],
    ]));
    expect(read.books).toHaveLength(1);
    const [book] = read.books;
    expect(book).toMatchObject({ title: "Moby Dick", author: "Herman Melville", source: "kindle" });
    const [first, bookmark, note] = [book.marks.find((m) => m.text)!, book.marks.find((m) => m.kind === "bookmark"), book.marks.find((m) => m.kind === "note")!];
    expect(first).toMatchObject({ text: "Call me Ishmael.", note: "The most famous first line", place: "Page 5", range: [62, 64] });
    expect(new Date(first.created).getFullYear()).toBe(2024);
    expect(bookmark).toBeDefined();
    expect(note).toMatchObject({ note: "A note on its own", place: "Location 900" });
  });

  it.each([
    ["German", "Ihre Markierung bei Position 22-23 | Hinzugefügt am Donnerstag, 14. Juni 2018 23:06:53", "Ihre Notiz bei Position 23 | Hinzugefügt am Donnerstag, 14. Juni 2018 23:07:00", [2018, 5, 14]],
    ["French", "Votre surlignement à l'emplacement 22-23 | Ajouté le jeudi 14 juin 2018 23:06:53", "Votre note à l'emplacement 23 | Ajouté le jeudi 14 juin 2018 23:07:00", [2018, 5, 14]],
    ["Spanish", "Tu subrayado en la posición 22-23 | Añadido el jueves, 14 de junio de 2018 23:06:53", "Tu nota en la posición 23 | Añadido el jueves, 14 de junio de 2018 23:07:00", [2018, 5, 14]],
    ["Italian", "La tua evidenziazione alla posizione 22-23 | Aggiunto in data giovedì 14 giugno 2018 23:06:53", "La tua nota alla posizione 23 | Aggiunto in data giovedì 14 giugno 2018 23:07:00", [2018, 5, 14]],
    ["Portuguese", "Seu destaque na posição 22-23 | Adicionado: quinta-feira, 14 de junho de 2018 23:06:53", "Sua nota na posição 23 | Adicionado: quinta-feira, 14 de junho de 2018 23:07:00", [2018, 5, 14]],
    ["Japanese", "位置No. 22-23のハイライト |作成日: 2018年6月14日木曜日 23:06:53", "位置No. 23のメモ |作成日: 2018年6月14日木曜日 23:07:00", [2018, 5, 14]],
    ["Chinese", "您在位置 #22-23的标注 | 添加于 2018年6月14日星期四 下午11:06:53", "您在位置 #23 的笔记 | 添加于 2018年6月14日星期四 下午11:07:00", [2018, 5, 14]],
  ])("reads %s", (_, highlight, note, [y, m, d]) => {
    const read = detectAll("My Clippings.txt", clip([[MOBY, highlight, "Words"], [MOBY, note, "Mine"]]));
    const [only] = read.books[0].marks;
    expect(read.books[0].marks).toHaveLength(1);
    expect(only).toMatchObject({ kind: "highlight", text: "Words", note: "Mine", place: "Location 22" });
    const date = new Date(only.created);
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([y, m, d, 23]);
  });

  it("keeps only the last of a stretched highlight and of a note typed letter by letter", () => {
    const read = detectAll("My Clippings.txt", clip([
      [MOBY, "Your Highlight on Location 10-11 | Added on Monday, March 5, 2024 2:12:00 PM", "Some years ago"],
      [MOBY, "Your Highlight on Location 10-12 | Added on Monday, March 5, 2024 2:12:10 PM", "Some years ago, never mind how long"],
      [MOBY, "Your Note on Location 12 | Added on Monday, March 5, 2024 2:13:00 PM", "L"],
      [MOBY, "Your Note on Location 12 | Added on Monday, March 5, 2024 2:13:01 PM", "Lo"],
      [MOBY, "Your Note on Location 12 | Added on Monday, March 5, 2024 2:13:02 PM", "Long"],
    ]));
    expect(read.books[0].marks).toMatchObject([{ text: "Some years ago, never mind how long", note: "Long" }]);
  });

  it("marks what the publisher’s limit kept back, and leaves clipped articles out", () => {
    const read = detectAll("My Clippings.txt", clip([
      ["Emma (Austen, Jane)", "Your Highlight on Location 5-6 | Added on Monday, March 5, 2024", "<You have reached the clipping limit for this item>"],
      ["Emma (Austen, Jane)", "Your Highlight on Location 50-51 | Added on Monday, March 5, 2024", "<您已达到本内容的剪贴上限>"],
      ["The Times", "Clip This Article on Location 1 | Added on Monday, March 5, 2024", "News"],
    ]));
    expect(read.books[0].marks.map((m) => [m.cut, m.text])).toEqual([["limit", ""], ["limit", ""]]);
    expect(read.notes).toContain("One clipped web article was left out.");
  });

  it("takes the last brackets of the first line as the writer", () => {
    const read = detectAll("My Clippings.txt", clip([["Walden (Life in the Woods) (Henry David Thoreau (ed.))", "Your Highlight on Location 1-2 | Added on Monday, March 5, 2024", "I went to the woods"]]));
    expect(read.books[0]).toMatchObject({ title: "Walden (Life in the Woods)", author: "Henry David Thoreau (ed.)" });
  });

  it("reads 20,000 entries in a few seconds", () => {
    const entries: [string, string, string][] = Array.from({ length: 20_000 }, (_, i) => [`Book ${i % 40} (A Writer)`, `Your Highlight on Location ${i * 3}-${i * 3 + 1} | Added on Monday, March 5, 2024 2:12:00 PM`, `Passage number ${i} of the sea`]);
    const from = performance.now();
    const read = detectAll("My Clippings.txt", clip(entries));
    expect(read.books).toHaveLength(40);
    expect(read.books.reduce((n, b) => n + b.marks.length, 0)).toBe(20_000);
    expect(performance.now() - from).toBeLessThan(15_000);
  });
});

describe("the Kindle app’s notebook page", () => {
  const page = `<html><body><div class="bodyContainer"><div class="notebookFor">Notebook Export</div>
<div class="bookTitle">Moby Dick</div><div class="authors">Melville, Herman</div><hr/>
<div class="sectionHeading">Loomings</div>
<h3 class='noteHeading'>Highlight (<span class="highlight_blue">blue</span>) - Page 5 · Location 62</div><div class="noteText">Call me Ishmael.</div>
<div class="noteHeading">Note - Page 5 · Location 64</div><div class="noteText">The first line</div>
<div class="noteHeading">Bookmark - Page 8 · Location 90</div>
<div class="sectionHeading">The Carpet-Bag</div>
<div class="noteHeading">Markierung(<span class="highlight_yellow">gelb</span>) - Position 1968</div><div class="noteText">I stuffed a shirt or two</div>
</div></body></html>`;

  it("keeps chapters, colours and notes", () => {
    const read = detectAll("Moby Dick - Notebook.html", page);
    expect(read.books[0]).toMatchObject({ title: "Moby Dick", author: "Melville, Herman" });
    expect(read.books[0].marks.filter((m) => m.kind !== "bookmark")).toMatchObject([
      { text: "Call me Ishmael.", note: "The first line", color: "blue", chapter: "Loomings", place: "Page 5" },
      { text: "I stuffed a shirt or two", color: "yellow", chapter: "The Carpet-Bag", place: "Location 1968" },
    ]);
  });
});

describe("the e-mailed table", () => {
  const rows = [["Your Kindle Notes For:"], ["MOBY DICK"], ["by Herman Melville"], ["Free Kindle instant preview:"], ["http://a.co/x"], ["----------------------------------------------"], [""],
    ["Annotation Type", "Location", "Starred?", "Annotation"], ["Highlight (Yellow)", "Page 7", "", "Call me Ishmael; \"some years\" ago."], ["Note", "Page 7", "", "Mine"], ["Highlight (Blue)", "Location 384", "*", ""]];

  it.each([
    ["as Amazon sends it", (r: string[]) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(","), "\r\n", "\ufeff"],
    ["saved again by Excel", (r: string[]) => r.join("\t"), "\r", ""],
    ["saved again with semicolons", (r: string[]) => r.map((c) => (/[;"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";"), "\r\n", ""],
  ])("reads it %s", (_, line, end, start) => {
    const read = detectAll("MOBY DICK-Notebook.csv", start + rows.map(line).join(end));
    expect(read.books[0]).toMatchObject({ title: "MOBY DICK", author: "Herman Melville" });
    expect(read.books[0].marks).toMatchObject([
      { text: 'Call me Ishmael; "some years" ago.', note: "Mine", color: "yellow", place: "Page 7" },
      { text: "", cut: "limit", color: "blue", place: "Location 384" },
    ]);
  });
});
