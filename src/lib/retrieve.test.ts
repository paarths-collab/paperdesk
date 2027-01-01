import { describe, expect, it } from "vitest";
import { aboutAll, asksForAll, cut, look, PASSAGE, question, rank, retrieve, spread } from "./retrieve";

// A small library. Many of its texts use the same everyday words, as real ones do.
const LIBRARY: Record<string, string> = {
  "Getting started": `Why we put things off
Procrastination is rarely laziness. People put a task off because it makes them feel bad: bored, unsure, afraid of failing. Delaying it lifts the mood for a moment, and that small reward teaches them to delay again.
What helps
The best cure is a very small first step. Open the document and write one bad sentence. Those who procrastinate most gain most from beginning before they feel ready.`,
  "The habit book": `Cue and reward
A habit begins with a cue, such as the smell of coffee, and ends with a reward. Repeat the loop and the action starts to run by itself.
Bad habits and work
Checking messages is a habit too. It steals the first hour of work, and many people who are procrastinating at a desk are only following an old loop.`,
  "Memory": `Testing yourself
People who close the book and try to recall it remember more a week later than those who read it twice. Psychologists call this the testing effect.
Sleep
During deep sleep the brain replays the day. Without enough sleep new memories fade quickly.
Working memory
Working memory holds about four things at once. A long sentence can fill it before the sentence is finished.`,
  "Bread": `Starting a sourdough
Mix flour and water and wait a week. The dough rises because wild yeast eats the sugar in the flour and gives off gas.
Baking
Bake it hot. Steam in the first ten minutes keeps the crust soft, so the bread can rise.`,
  "A short history of tea": `From China to the world
Tea was first drunk as a medicine in China. Merchants carried it along the old roads, and by the seventeenth century ships brought it to Europe.
Tea and money
The tax on tea angered the colonies. In Boston they threw whole chests of tea into the harbour.`,
  "Working less": `The working week
Work fills the time it is given. Companies that tried four days found that people did the same work and slept better.
Memory of a job
Few people remember a single meeting from last year. What they remember is what they finished.`,
  "आदतें": `आदत कैसे बनती है
हर आदत एक इशारे से शुरू होती है। जब हम कोई काम रोज़ एक ही समय पर करते हैं, तो दिमाग़ उसे अपने आप करने लगता है।
टालमटोल
लोग काम को इसलिए टालते हैं क्योंकि उससे उन्हें बेचैनी होती है। पहला क़दम बहुत छोटा रखिए।`,
};
const best = async (q: string, options: Parameters<typeof rank>[2] = {}, also: string[] = []) => {
  const asked = question(q, { also });
  return rank(await Promise.all(Object.entries(LIBRARY).map(([name, text]) => look(text, asked, name))), asked, options).map((p) => ({ from: p.of, words: LIBRARY[p.of].slice(p.start, p.end), has: p.has }));
};

describe("finding what a question is about", () => {
  it.each([
    ["What have I read about procrastination across all my books?", "Getting started", "rarely laziness"],
    ["मैंने टालमटोल के बारे में अपनी किताबों में क्या पढ़ा है?", "आदतें", "बेचैनी"],
    ["Where did I read that people feel bad about a task?", "Getting started", "makes them feel bad"],
    ["how do habits begin", "The habit book", "begins with a cue"],
    ["Does testing help me remember?", "Memory", "testing effect"],
    ["What is the limit of working memory?", "Memory", "about four things"],
    ["why does dough rise", "Bread", "wild yeast"],
    ["When did tea come to Europe?", "A short history of tea", "seventeenth century"],
    ["Is a four-day working week a good idea?", "Working less", "four days"],
    ["Why is sleep important for memories?", "Memory", "deep sleep"],
    ["आदतें कैसे बनती हैं?", "आदतें", "इशारे"],
    ["लोग काम क्यों टालते हैं", "आदतें", "बेचैनी"],
    ["रोज का काम दिमाग़ में", "आदतें", "रोज़"],
  ])("%s", async (q, from, words) => {
    const [top] = await best(q);
    expect(top.from).toBe(from);
    expect(top.words).toContain(words);
  });

  it("brings together what several items say, in other forms of the words too", async () => {
    const list = await best("procrastination");
    expect(new Set(list.map((p) => p.from))).toEqual(new Set(["Getting started", "The habit book"]));
    expect(list.some((p) => p.words.includes("who are procrastinating"))).toBe(true);
  });

  it("goes further with other words for the same thing, which count for less", async () => {
    expect(await best("postponing chores")).toEqual([]);
    const list = await best("postponing chores", {}, ["delay", "putting off"]);
    expect(list[0].from).toBe("Getting started");
  });

  it("keeps to the limits", async () => {
    const all = await best("people work memory");
    expect(all.length).toBeGreaterThan(2);
    expect((await best("people work memory", { max: 2 })).length).toBe(2);
    const one = await best("people work memory", { perText: 1 });
    expect(new Set(one.map((p) => p.from)).size).toBe(one.length);
    expect((await best("people work memory", { budget: 500 })).reduce((n, p) => n + p.words.length, 0)).toBeLessThanOrEqual(500);
  });

  it("finds nothing rather than something else", async () => {
    expect(await best("quantum computers")).toEqual([]);
    expect(await best("")).toEqual([]);
    expect(await best("???")).toEqual([]);
  });
});

describe("one long text", () => {
  const chapter = (n: number, about: string) => `Chapter ${n}\n` + Array.from({ length: 12 }, (_, i) => `The ship sailed on through the grey morning and nobody spoke of ${about} until the bell had rung ${i + 2} times. Then the captain looked at the sky, and the crew went back to the ropes without a word.`).join("\n");
  const book = [chapter(1, "the storm"), chapter(2, "the stolen map"), chapter(3, "the murder of the cook"), chapter(4, "the island")].join("\n");

  it("never looks at, or gives, what hasn't been read yet", async () => {
    const upTo = book.indexOf("Chapter 3");
    expect(await retrieve(book, "Who murdered the cook?", { upTo })).toEqual([]);
    expect((await retrieve(book, "Who murdered the cook?"))[0].start).toBeGreaterThanOrEqual(upTo);
    for (const p of await retrieve(book, "the captain and the sky", { upTo, max: 50 })) expect(p.end).toBeLessThanOrEqual(upTo);
    for (const [, b] of spread(book, { upTo, budget: 3000 })) expect(b).toBeLessThanOrEqual(upTo);
  });

  it("prefers what is near, and sections whose title says it", async () => {
    const near = book.indexOf("Chapter 4") + 1500, [p] = await retrieve(book, "What did the captain look at?", { near });
    expect(Math.abs(p.start - near)).toBeLessThan(2500);
    const at = book.indexOf("Chapter 2"), [t] = await retrieve(book, "the ropes in the lost chart", { titles: [{ at: 0, text: "Storm" }, { at, text: "The lost chart" }, { at: book.indexOf("Chapter 3"), text: "The cook" }] });
    expect(t.start).toBeGreaterThanOrEqual(at);
    expect(t.start).toBeLessThan(book.indexOf("Chapter 3"));
  });

  it("tells a question about the whole from one that points at something in it", () => {
    for (const q of ["Summarise this book", "Summarise this article", "Summarize the whole text", "Summarise this whole thing", "What are the main ideas of this book?", "What is this story about?",
      "What are the themes in the text?", "Summarise it all", "Summarise this whole essay", "इस किताब का सारांश बताओ"]) expect(asksForAll(q), q).toBe(true);
    for (const q of ["Summarise this paragraph", "Summarise this", "Summarise this for me", "Can you recap that?", "What is the main point here?", "What does this word mean in the text?",
      "Why is that important in the story?", "Summarise the last page", "Main points of these two paragraphs?", "What is the message of the passage?", "Summarise this section", "इस पैराग्राफ़ का सारांश बताओ"]) expect(asksForAll(q), q).toBe(false);
  });

  it("takes going through it piece by piece, and a long name for the whole, as the whole", () => {
    for (const q of ["Summarise this article section by section", "Explain this text paragraph by paragraph", "Summarise this very long article",
      "Summarise this article section-by-section", "Summarise all of this", "Give me a summary of all of it", "Summarise the whole of this", "Give me a summary of this as a whole",
      "Give me a summary of this book", "What is the main point of this article?"]) expect(asksForAll(q), q).toBe(true);
  });

  it("keeps the passage when “this” or “that” stands for it", () => {
    for (const q of ["Give me a summary of this", "What is the main point of this?", "Sum this up", "What’s the gist of that?", "What does this mean in the article?", "Why is this important in the book?",
      "What does it mean in the article?", "Why is this so important in the book?", "What do these mean in the article?",
      "Explain this paragraph sentence by sentence"]) expect(asksForAll(q), q).toBe(false);
  });

  it("knows a question about the whole, and answers it with pieces from everywhere", () => {
    for (const q of ["What is this about?", "Summarise the chapter so far", "main points please", "इस अध्याय का सारांश बताओ", ""]) expect(aboutAll(q), q).toBe(true);
    for (const q of ["What is the storm about?", "How do I import a module?", "Who is Anna?"]) expect(aboutAll(q), q).toBe(false);
    const starts = [1, 2, 3, 4].map((n) => book.indexOf(`Chapter ${n}\n`)), list = spread(book, { budget: 5000, starts });
    expect(starts.every((s) => list.some(([a]) => a === s))).toBe(true);
    expect(list.reduce((n, [a, b]) => n + b - a, 0)).toBeLessThanOrEqual(5000);
    expect(list).toEqual([...list].sort((a, b) => a[0] - b[0]));
    expect(spread("Short.\nText.")).toEqual([[0, 12]]);
  });

  it("copes with 300,000 words without holding up the page", async () => {
    const big = Array.from({ length: 60 }, (_, i) => book.replaceAll("Chapter ", `Part ${i} chapter `)).join("\n") + "\nIn the end the lighthouse keeper opened the letter.";
    expect(big.split(" ").length).toBeGreaterThan(100_000);
    const [p] = await retrieve(big, "Who opened the letter at the lighthouse?");
    expect(big.slice(p.start, p.end)).toContain("lighthouse keeper");
  });

  it("stops when it is told to", async () => {
    const stop = new AbortController();
    stop.abort();
    const slow = "The ship sailed. ".repeat(400_000);
    await expect(retrieve(slow, "ship", { signal: stop.signal }).then((l) => l.length)).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("passages", () => {
  it("cover the text in order, without overlaps, headings with what follows them", () => {
    const text = Object.values(LIBRARY).join("\n"), list = cut(text);
    let at = 0;
    for (const [a, b] of list) { expect(a).toBeGreaterThanOrEqual(at); expect(text.slice(at, a).trim()).toBe(""); expect(b - a).toBeLessThanOrEqual(PASSAGE * 1.4); at = b; }
    expect(text.slice(at).trim()).toBe("");
    // With other sizes the cuts come at other places; a heading is never the last line of a passage.
    const headings = new Set(Object.values(LIBRARY).flatMap((t) => t.split("\n").filter((_, i) => i % 2 === 0)));
    for (const size of [150, 300, 500, 800, PASSAGE]) for (const [a, b] of cut(text, size)) expect(headings.has(text.slice(a, b).split("\n").at(-1)!), text.slice(a, b)).toBe(false);
  });
  it("cut an endless paragraph at sentences, and one without any at words", () => {
    const long = "This is one sentence of nine words, more or less. ".repeat(100), bare = "word ".repeat(2000), solid = "x".repeat(5000);
    for (const [a, b] of cut(long)) expect(long.slice(a, b)).toMatch(/^This .*less\.$/s);
    expect(cut(bare).every(([a, b]) => bare.slice(a, b).startsWith("word") && b - a <= PASSAGE * 1.4)).toBe(true);
    expect(cut(solid).reduce((n, [a, b]) => n + b - a, 0)).toBe(5000);
    expect(cut("")).toEqual([]);
  });
  it("don't grow without end in a long list of short lines", () => {
    const list = cut(Array.from({ length: 400 }, (_, i) => `Item number ${i}`).join("\n"));
    expect(list.length).toBeGreaterThan(3);
    expect(Math.max(...list.map(([a, b]) => b - a))).toBeLessThanOrEqual(PASSAGE * 1.4);
  });
  it("finds words in languages without spaces", async () => {
    const text = "東京は日本の首都です。\n京都には古い寺が多い。";
    const [p] = await retrieve(text, "京都の寺");
    expect(text.slice(p.start, p.end)).toContain("寺");
  });
});
