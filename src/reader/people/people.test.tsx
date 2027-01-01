// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { forgetService, noteService } from "../../lib/service";
import { getKept } from "../../lib/study";
import { selectWords, showPart, type Shown, type ShowOptions } from "../test-reader";
import { absorb, asOf, loadCharacters, NOBODY, sizes } from "./known";
import { People } from "./People";

const ai = vi.hoisted(() => ({ on: false, asked: vi.fn(), share: "all" }));
vi.mock("../../lib/ai", async (real) => ({
  ...(await real<object>()), askData: ai.asked,
  useAiSettings: () => ({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: ai.share, sort: false, available: ai.on }),
}));

const HTML = `<p>“My dear Mr. Bennet,” said his wife. Mr. Bennet replied that he had not heard.</p>
<p>Elizabeth was the daughter of Mr. Bennet. Everyone liked Elizabeth.</p>
<p>Much later Wickham came, and Elizabeth liked Wickham.</p>`;
let s: Shown | null = null;
beforeEach(async () => { ai.on = false; ai.share = "all"; forgetService(); ai.asked.mockReset(); await Promise.all(db().tables.map((t) => t.clear())); });
afterEach(async () => { await s?.close(); s = null; });
const sheet = () => document.querySelector('[role="dialog"]')!.textContent!;
const wait = () => s!.act(() => new Promise((r) => setTimeout(r, 120)));
/** Someone who has read the first two paragraphs. */
async function show(o: ShowOptions = {}) {
  s = await showPart(<People />, { html: HTML, doc: { kind: "book", id: `d${Math.random()}` }, ...o });
  const second = s.api.text().indexOf("Everyone liked");
  await s.act(() => { s!.r.attention!.steady = () => second; });
  return s;
}
const open = async (arg?: { text?: string }) => { await s!.run("who", arg); await wait(); };

describe("who is who", () => {
  it("lists only the people read about, and counts only what was read", async () => {
    await show();
    await open();
    expect(sheet()).toContain("Elizabeth");
    expect(sheet()).toContain("Mr. Bennet");
    expect(sheet()).not.toContain("Wickham");
    await s!.press(/^Elizabeth/);
    expect(sheet()).toContain("Named 2 times so far.");
    expect(sheet()).toContain("Elizabeth was the daughter of Mr. Bennet.");
    await s!.press("First time");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it("shows everything to someone who has read it before, and remembers that", async () => {
    await show();
    await open();
    await s!.press("I’ve read this before");
    await wait();
    expect(sheet()).toContain("Wickham");
    expect((await getKept<{ all: boolean }>(s!.r.doc.id, "characters", "setup"))!.data.all).toBe(true);
  });
  it("answers about a selected name", async () => {
    await show();
    await s!.act(() => selectWords(s!.page, "Elizabeth"));
    await s!.run("who");
    await wait();
    expect(document.getElementById(document.querySelector('[role="dialog"]')!.getAttribute("aria-labelledby")!)!.textContent).toBe("Elizabeth");
  });
  it("sends nothing from beyond the place read, and leaves out what has no quote there", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: { people: [
      { name: "Elizabeth", also: ["Lizzy"], who: "Mr. Bennet’s daughter.", links: [{ name: "Mr. Bennet", how: "daughter" }], quote: "Elizabeth was the daughter of Mr. Bennet." },
      { name: "Mr. Bennet", also: [], who: "Her father.", links: [], quote: "Elizabeth was the daughter of Mr. Bennet." },
      { name: "Wickham", also: [], who: "A soldier who will cause trouble.", links: [], quote: "Much later Wickham came" },
    ] } });
    await show();
    await open();
    await s!.press("Tell me who they are");
    await wait();
    expect(ai.asked).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(ai.asked.mock.calls[0][1])).not.toContain("Wickham");
    expect(sheet()).toContain("Mr. Bennet’s daughter.");
    expect(sheet()).not.toContain("trouble");
    expect(sheet()).toContain("Who belongs to whom");
    // Kept: nothing new is asked for the same place.
    await s!.press("Close");
    await open();
    expect(sheet()).toContain("Mr. Bennet’s daughter.");
    expect(s!.button("Tell me who they are")).toBeNull();
  });
  it("says what still works without AI", async () => {
    await show();
    await open();
    expect(sheet()).toContain("The names above come from the text itself.");
  });
});

describe("what the AI said", () => {
  const text = "Ann is a baker. Later, Ann is a queen.";
  const say = (who: string, quote: string) => ({ people: [{ name: "Ann", also: [], who, links: [], quote }] });
  it("is never shown to someone who is not that far yet", () => {
    const early = absorb(NOBODY, say("A baker.", "Ann is a baker"), text, 16, "T");
    const later = absorb(early, say("A queen.", "Ann is a queen"), text, text.length, "T");
    expect(asOf(later, 16).map((p) => p.who)).toEqual(["A baker."]);
    expect(asOf(later, text.length).map((p) => p.who)).toEqual(["A queen."]);
    expect(asOf(later, 5)).toEqual([]);
  });
});

type Told = { name: string; also?: string[]; quote: string; links?: { name: string; how: string }[] };
const told = (...people: Told[]) => ({ people: people.map((p) => ({ also: [], links: [], who: `About ${p.name}.`, ...p })) });

describe("nothing is given away", () => {
  const text = "Harry fed Scabbers every day. Nobody had seen Peter Pettigrew.\nLater it was plain that Scabbers was Peter Pettigrew.";
  const early = text.indexOf("\n");
  const two = told({ name: "Scabbers", quote: "Harry fed Scabbers" }, { name: "Peter Pettigrew", quote: "Nobody had seen Peter Pettigrew" });
  const one = told({ name: "Scabbers", also: ["Peter Pettigrew"], quote: "Scabbers was Peter Pettigrew" });
  it("keeps two people apart for someone who has gone back, however they were asked", () => {
    const first = absorb(NOBODY, two, text, early, "T"), all = absorb(first, one, text, text.length, "T");
    expect(asOf(all, text.length)).toMatchObject([{ name: "Scabbers", also: ["Peter Pettigrew"] }]);
    for (const data of [all, absorb(all, two, text, early, "T"), absorb(absorb(NOBODY, one, text, text.length, "T"), two, text, early, "T")])
      expect(asOf(data, early).map((p) => [p.name, p.also]).sort()).toEqual([["Peter Pettigrew", []], ["Scabbers", []]]);
  });
  it("does not use a name that was only learned further on", () => {
    const book = "Tom Riddle was a quiet boy.\nTom Riddle is Lord Voldemort.", at = book.indexOf("\n");
    const first = absorb(NOBODY, told({ name: "Tom Riddle", quote: "Tom Riddle was a quiet boy" }), book, at, "T");
    const later = absorb(first, told({ name: "Lord Voldemort", also: ["Tom Riddle"], quote: "Tom Riddle is Lord Voldemort" }), book, book.length, "T");
    expect(asOf(later, at)).toMatchObject([{ name: "Tom Riddle", also: [] }]);
    // Nor one the AI brings along by itself, before the text has said it.
    expect(asOf(absorb(NOBODY, told({ name: "Tom Riddle", also: ["Lord Voldemort"], quote: "Tom Riddle was a quiet boy" }), book, at, "T"), at)[0].also).toEqual([]);
    expect(asOf(absorb(NOBODY, told({ name: "Lord Voldemort", also: ["Tom Riddle"], quote: "Tom Riddle was a quiet boy" }), book, at, "T"), at)).toEqual([]);
  });
  it("takes no short or beside-the-point quote, unwritten name or link between people who never meet", () => {
    const page = "Mr. Darcy looked at Elizabeth.\nThe weather was very fine.\nWickham rode to town.";
    const said = (quote: string) => asOf(absorb(NOBODY, told({ name: "Mr. Darcy", quote }), page, page.length, "T"), page.length);
    expect(said("at")).toEqual([]);
    expect(said("weather was very fine")).toEqual([]);
    expect(said("looked at Elizabeth")).toHaveLength(1);
    const [darcy] = asOf(absorb(NOBODY, told(
      { name: "Mr. Darcy", also: ["Fitzwilliam", "Wickham"], quote: "Mr. Darcy looked at Elizabeth", links: [{ name: "Elizabeth", how: "looks at her" }, { name: "Wickham", how: "her future husband" }] },
      { name: "Elizabeth", quote: "Mr. Darcy looked at Elizabeth" },
      { name: "Wickham", quote: "Wickham rode to town" },
    ), page, page.length, "T"), page.length).filter((p) => p.name === "Mr. Darcy");
    expect(darcy).toMatchObject({ also: [], links: [{ name: "Elizabeth", how: "looks at her" }] });
  });
  it("reads what was kept before without its other names", async () => {
    await db().kept.clear();
    const { keep } = await import("../../lib/study");
    await keep("old", "characters", "ai", { reach: 9, by: "T", people: [{ name: "Ann", also: ["The Queen"], notes: [{ upTo: 9, who: "A baker.", links: [] }] }] }, "T");
    const data = await loadCharacters("old");
    expect(data.sent).toEqual([]);
    expect(asOf(data, 9)).toMatchObject([{ name: "Ann", also: [], who: "A baker." }]);
  });
});

describe("asking again", () => {
  const answer = { by: "Test", data: told({ name: "Elizabeth", quote: "Elizabeth was the daughter" }) };
  it("is offered to someone who switched “read before” on, asked, and switched it off", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue(answer);
    await show();
    await open();
    await s!.press("I’ve read this before");
    await wait();
    await s!.press("Tell me who they are");
    await wait();
    expect(s!.button("Tell me who they are")).toBeNull();
    await s!.press("I’ve read this before");
    await wait();
    expect(sheet()).not.toContain("About Elizabeth.");
    await s!.press("Tell me who they are");
    await wait();
    expect(sheet()).toContain("About Elizabeth.");
    expect(JSON.stringify(ai.asked.mock.calls.at(-1)![1])).not.toContain("Wickham");
    expect(s!.button("Tell me who they are")).toBeNull();
  });
  const LONG = Array.from({ length: 70 }, (_, i) => `<p>Paragraph ${i}. Anna met Boris and they talked for a long while about the weather, the harvest and the price of corn in the town, and then Anna went home.</p>`).join("\n");
  async function long(id: string) {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: told({ name: "Anna", quote: "Anna met Boris" }) });
    s = await showPart(<People />, { html: LONG, doc: { kind: "book", id } });
    await s.act(() => { s!.r.attention!.steady = () => s!.api.text().length - 5; });
    await open();
  }
  const sent = () => ai.asked.mock.calls.map((c) => (c[1] as { context: { label: string; text: string }[] }).context);
  it("records only what was really sent, so the earlier part can be asked about later", async () => {
    ai.share = "part";
    await long("part");
    expect(sheet()).toContain("About 1 AI answer. About the last two pages you read are sent.");
    await s!.press("Tell me who they are");
    await wait();
    expect(sent()).toHaveLength(1);
    expect(JSON.stringify(sent())).not.toContain("Paragraph 0.");
    expect(s!.button("Tell me who they are")).toBeNull();
    await s!.press("Close");
    ai.share = "all";
    await open();
    await s!.press("Tell me who they are");
    await wait();
    expect(JSON.stringify(sent().slice(1))).toContain("Paragraph 0.");
    expect(s!.button("Tell me who they are")).toBeNull();
  });
  it("makes its steps fit a service that keeps less of a request", async () => {
    noteService({ service: { name: "Mine", openAi: false, contextChars: 4000 } });
    await long("small");
    await s!.press("Tell me who they are");
    await wait();
    const calls = sent();
    expect(calls).toHaveLength(4);
    for (const context of calls) expect(context.reduce((n, c) => n + c.text.length, 0)).toBeLessThan(3900);
    // Not all of it was seen, so the rest is still offered.
    expect(s!.button("Tell me who they are")).not.toBeNull();
    expect(sizes(false, 12_000).text + sizes(false, 12_000).known).toBeLessThan(12_000);
  });
});

describe("an answer that was paid for is not dropped", () => {
  const kept = (text: string, name: string, quote: string) => asOf(absorb(NOBODY, told({ name, quote }), text, text.length, "T"), text.length).length;
  it.each([
    ["a straight apostrophe for a curly one", "Then O’Brien came in. O’Brien was a tall man.", "O'Brien", "O'Brien was a tall man"],
    ["a title without its dot", "Mr. Darcy was a proud man of ten thousand a year.", "Mr Darcy", "Mr. Darcy was a proud man"],
    ["a fuller name than the sentence has", "Miss Bennet smiled. Elizabeth was the second daughter.", "Miss Elizabeth Bennet", "Elizabeth was the second daughter"],
    ["a quote that says “she”", "Elizabeth Bennet came. She was the second daughter of the house.", "Elizabeth Bennet", "She was the second daughter"],
    ["a name in another case, in Russian", "Раскольникова знали все. Соня любила Раскольникова.", "Раскольников", "Соня любила Раскольникова"],
    ["a name in another case, in Finnish", "Matin veli Pekka tuli. Matille annettiin kirja.", "Matti", "Matille annettiin kirja"],
    ["Chinese", "贾宝玉是贾政的儿子。林黛玉来到贾府。", "林黛玉", "林黛玉来到贾府"],
    ["Japanese", "メロスは激怒した。セリヌンティウスは石工である。", "メロス", "メロスは激怒した"],
    ["Korean", "철수는 영희의 오빠이다. 철수가 웃었다.", "철수", "철수는 영희의 오빠이다"],
  ])("with %s", (_what, text, name, quote) => expect(kept(text, name, quote)).toBe(1));

  it("lists someone whose name the text writes another way, with the words the answer rests on", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: told({ name: "Раскольников", quote: "Соня любила Раскольникова" }) });
    s = await showPart(<People />, { html: "<p>Все знали Раскольникова. Соня любила Раскольникова.</p><p>Конец.</p>", doc: { kind: "book", id: "ru" } });
    await s.act(() => { s!.r.attention!.steady = () => s!.api.text().indexOf("Конец") + 2; });
    await open();
    await s.press("Tell me who they are");
    await wait();
    expect(sheet()).toContain("About Раскольников.");
    await s.press(/^Раскольников/);
    expect(sheet()).toContain("Named 2 times so far.");
    expect(sheet()).toContain("From the text: Соня любила Раскольникова");
  });
  it("says when nothing could be used, and keeps the button", async () => {
    ai.on = true;
    ai.asked.mockResolvedValue({ by: "Test", data: told({ name: "Elizabeth", quote: "words that are not there" }) });
    await show();
    await open();
    await s!.press("Tell me who they are");
    await wait();
    expect(sheet()).toContain("Nothing in the AI’s answer could be checked");
    expect(s!.button("Tell me who they are")).not.toBeNull();
    expect((await loadCharacters(s!.r.doc.id)).sent).toEqual([]);
  });
});

describe("another name the AI brings", () => {
  const also = (text: string, name: string, other: string, quote: string) => asOf(absorb(NOBODY, told({ name, also: [other], quote }), text, text.length, "T"), text.length)[0].also;
  it("is not taken just because both come in one paragraph", () => {
    const text = "Scabbers was a rat. Peter was dead, they said. That night Ron told of Scabbers and of Peter.";
    expect(also(text, "Scabbers", "Peter", "Scabbers was a rat")).toEqual([]);
    expect(also(text, "Scabbers", "Peter", "told of Scabbers and of Peter")).toEqual([]);
  });
  it("is taken when it shares a word, or the quote says they are one", () => {
    expect(also("Elizabeth Bennet came. Elizabeth sat down.", "Elizabeth", "Elizabeth Bennet", "Elizabeth Bennet came")).toEqual(["Elizabeth Bennet"]);
    expect(also("The man they called Strider rose. Aragorn, known as Strider, rose.", "Aragorn", "Strider", "Aragorn, known as Strider, rose")).toEqual(["Strider"]);
  });
});
