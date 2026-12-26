import { describe, expect, it } from "vitest";
import { appearsWith, byHand, findPeople, mentionsOf, tellingPassages, type Span } from "./people";

// Pride and Prejudice (public domain), a few paragraphs typed in.
const PRIDE = [
  "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.",
  "“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”",
  "Mr. Bennet replied that he had not. “But it is,” returned she; “for Mrs. Long has just been here.”",
  "Mr. Bennet was among the earliest of those who waited on Mr. Bingley. Lizzy was his favourite.",
  "Elizabeth Bennet had been obliged, by the scarcity of gentlemen, to sit down. Mr. Darcy had been standing near enough for Elizabeth to hear.",
  "Mr. Darcy walked about the room. Elizabeth was the daughter of Mr. Bennet. Elizabeth’s spirits soon rose, and Darcy was looking at her.",
  "Later Wickham arrives, and Elizabeth likes him. Wickham is charming.",
];
const HISTORY = [
  "The Treaty was signed in Vienna in 1815. Metternich had guided the talks, and Talleyrand spoke for France.",
  "Talleyrand had served Napoleon before. In Vienna he outplayed Metternich more than once.",
];
const HOWTO = ["Open the lid. Press the Start button and wait.", "When the light turns green, open the drawer. Then press Start again."];

const make = (paragraphs: string[]) => {
  const blocks: Span[] = [];
  let text = "";
  for (const p of paragraphs) { blocks.push({ start: text.length, end: text.length + p.length }); text += p; }
  return { text, blocks };
};
const find = async (paragraphs: string[], upTo = Infinity) => { const d = make(paragraphs); return findPeople(d.text, d.blocks, upTo); };
const names = (people: { name: string }[]) => people.map((p) => p.name);

describe("names found in a text", () => {
  it("finds people in a novel, with titles, possessives and first names put together", async () => {
    const people = await find(PRIDE);
    expect(names(people)).toEqual(expect.arrayContaining(["Mr. Bennet", "Elizabeth", "Mr. Darcy", "Wickham"]));
    const elizabeth = people.find((p) => p.name === "Elizabeth")!;
    expect(elizabeth.also).toContain("Elizabeth Bennet");
    expect(elizabeth.mentions).toHaveLength(5);
    expect(people.find((p) => p.name === "Mr. Darcy")!.also).toContain("Darcy");
    expect(names(people)).not.toContain("Later");
  });
  it("finds those in a history, and nobody in instructions", async () => {
    expect(names(await find(HISTORY))).toEqual(expect.arrayContaining(["Metternich", "Talleyrand"]));
    expect(names(await find(HISTORY))).not.toContain("Vienna");
    expect(names(await find(HOWTO)).filter((n) => n !== "Start")).toEqual([]);
  });
  it("neither lists nor counts anyone from beyond the place read", async () => {
    const d = make(PRIDE), upTo = d.blocks[3].end;
    const people = await findPeople(d.text, d.blocks, upTo);
    expect(names(people)).not.toContain("Wickham");
    expect(names(people)).not.toContain("Mr. Darcy");
    expect(people.every((p) => p.mentions.every((m) => m.end <= upTo))).toBe(true);
    expect(mentionsOf(d.text, ["Wickham"], upTo)).toEqual([]);
    expect(mentionsOf(d.text, ["Wickham"], d.text.length)).toHaveLength(2);
  });
  it("looks for a picked name in any script", () => {
    const text = "राम घर गया। रामायण पढ़ी। राम ने कहा।";
    expect(mentionsOf(text, ["राम"], text.length)).toHaveLength(2);
  });
  it("does not take an ordinary word for a name picked with a capital", () => {
    const text = "“Come here,” said Will. He knew it will rain. It will not stop. WILL was on the door.";
    expect(mentionsOf(text, ["Will"], text.length).map((m) => text.slice(m.start, m.end))).toEqual(["Will", "WILL"]);
    expect(mentionsOf("Then MARK ran. Mark it.", ["MARK"], 30)).toHaveLength(2);
    // Picked in small letters, it is found either way.
    expect(mentionsOf(text, ["will"], text.length)).toHaveLength(4);
  });
  it("picks the sentences that say the most, and who appears alongside", async () => {
    const d = make(PRIDE), people = await findPeople(d.text, d.blocks, d.text.length);
    const elizabeth = people.find((p) => p.name === "Elizabeth")!;
    const said = tellingPassages(d.text, d.blocks, elizabeth.mentions, d.text.length, "en").map((p) => p.text);
    expect(said[0]).toContain("Elizabeth Bennet had been obliged");
    expect(said).toContain("Elizabeth was the daughter of Mr. Bennet.");
    expect(appearsWith(elizabeth, people, d.blocks)[0]).toBe("Mr. Darcy");
  });
  it("lets two entries be joined and taken apart again", async () => {
    const d = make(PRIDE), people = await findPeople(d.text, d.blocks, d.text.length);
    people.push({ name: "Lizzy", also: [], mentions: mentionsOf(d.text, ["Lizzy"], d.text.length) });
    const joined = byHand(people, d.text, d.text.length, { joins: [["Elizabeth", "Lizzy"]], apart: [] });
    expect(joined.find((p) => p.name === "Elizabeth")!.also).toContain("Lizzy");
    const apart = byHand(people, d.text, d.text.length, { joins: [], apart: ["Darcy"] });
    expect(names(apart)).toContain("Darcy");
    expect(apart.find((p) => p.name === "Mr. Darcy")!.also).not.toContain("Darcy");
  });
  it("goes through a long book", async () => {
    const people = await find(Array.from({ length: 6000 }, (_, i) => PRIDE[i % PRIDE.length]));
    expect(people[0].mentions.length).toBeGreaterThan(1000);
  });
});

describe("a picked name written another way in the text", () => {
  const found = (text: string, name: string) => mentionsOf(text, [name], text.length).map((m) => text.slice(m.start, m.end));
  it("is found with a capital at the start of a sentence", () => expect(found("Van Gogh painted. Later van Gogh left.", "van Gogh")).toEqual(["Van Gogh", "van Gogh"]));
  it("is found whatever the apostrophe, accent or dot after a title", () => {
    expect(found("O’Brien sat.", "O'Brien")).toEqual(["O’Brien"]);
    expect(found("André came.", "Andre")).toEqual(["André"]);
    expect(found("Mr. Darcy bowed.", "Mr Darcy")).toEqual(["Mr. Darcy"]);
  });
  it("needs no word edges where words aren’t spaced", () => expect(found("メロスは激怒した。", "メロス")).toEqual(["メロス"]));
});
