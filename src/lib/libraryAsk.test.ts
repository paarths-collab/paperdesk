import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fill, newDoc } from "../ui/ask/library.fixture";
import { sendableNote } from "../ui/notesAi";
import { setCurrentUser } from "./db";
import { askLibrary, comparePassages, findPassages, isQuestion, otherWords, type FindOptions } from "./libraryAsk";
import { docToText } from "./notesMarkdown";
import { newNote, putHighlight, saveDoc, saveNote, setSettings, updateDoc } from "./repo";
import { question } from "./retrieve";

let ids: Map<string, string>;
beforeEach(async () => { setCurrentUser(`ask-${crypto.randomUUID()}`); ids = await fill(); });
afterEach(() => { vi.unstubAllGlobals(); setCurrentUser(null); });

const find = (q: string, opts: Partial<FindOptions> = {}) => findPassages(question(q), { forAi: false, ...opts });
const mark = (id: string, title: string, text: string, note = "", start = 0) =>
  putHighlight({ id, docId: ids.get(title)!, color: "yellow", text, note, start, end: start + text.length, prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });

/** Stands in for the server; keeps what was sent. */
function server(answer: string) {
  const bodies: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.body) bodies.push(String(init.body));
    return new Response(`data: ${JSON.stringify({ t: answer })}\n\ndata: ${JSON.stringify({ done: true, model: "Stand-in", sources: [] })}\n\n`, { headers: { "content-type": "text/event-stream" } });
  }));
  return bodies;
}

describe("finding passages in the whole library", () => {
  it("brings up the right items for fifteen questions", async () => {
    const asked: [string, string][] = [
      ["What have I read about procrastination across all my books?", "Putting it off"],
      ["How does sleep help memory?", "The evening brain"],
      ["Does caffeine keep you tired or awake at midnight?", "Coffee at noon"],
      ["What did I read about walking and concentration?", "Walking and thinking"],
      ["How do I stop forgetting things when reviewing?", "How forgetting works"],
      ["How were Roman roads built?", "The Roman roads"],
      ["Why does sourdough rise?", "Bread at home"],
      ["Where are an octopus's neurons?", "Octopus minds"],
      ["Does a silent smartphone affect attention?", "The phone in the room"],
      ["How does a habit form?", "Small habits"],
      ["Why is coral turning white?", "The warming seas"],
      ["What does stress do to working memory?", "Stress before exams"],
      ["How do bees find flowers?", "Bees and flowers"],
      ["What happens when people make many choices?", "Decision fatigue"],
      ["What changed when wolves returned?", "Wolves in the park"],
    ];
    for (const [q, title] of asked) {
      const out = await find(q);
      expect([q, out.passages[0]?.item, out.strong]).toEqual([q, title, true]);
      expect(out.passages.length).toBeLessThanOrEqual(12);
    }
    expect((await find("procrastination")).items).toBe(40);
  });
  it("finds Hindi", async () => {
    const out = await find("पढ़ने की आदत के बारे में क्या पढ़ा है?");
    expect(out.passages[0].item).toBe("पढ़ने की आदत");
  });
  it("counts highlights and notes most, and does not say the same words twice", async () => {
    await mark("h1", "The evening brain", "Sleep sorts the day.", "for the sleep essay");
    await saveNote({ ...newNote(), id: "n1", title: "Plan", text: "Sleep earlier this week." });
    const out = await find("sleep");
    expect(out.passages.map((p) => p.kind).slice(0, 2).sort()).toEqual(["highlight", "note"]);
    expect(out.passages.find((p) => p.kind === "highlight")!.text).toBe("Sleep sorts the day.\nMy note: for the sleep essay");
    expect(out.passages.filter((p) => p.docId === ids.get("The evening brain") && p.kind === "text")).toHaveLength(0);
  });
  it("spreads over items: no more than three from one long book", async () => {
    const long = await saveDoc(newDoc("All about tides", Array.from({ length: 200 }, (_, i) => `Tides, chapter ${i}. The moon pulls the sea and the tides follow. ${"The harbour waits for water. ".repeat(30)}`), { kind: "article" }));
    await saveDoc(newDoc("A note on tides", ["Spring tides are the highest."]));
    const out = await find("tides");
    expect(out.passages.filter((p) => p.docId === long.id)).toHaveLength(3);
    expect(out.passages.some((p) => p.item === "A note on tides")).toBe(true);
  });
  it("looks in an unfinished story only as far as it was read", async () => {
    const d = await saveDoc(newDoc("The mystery", ["A quiet village. ".repeat(20), "The gardener did it."], { kind: "book" }));
    const out = await find("gardener");
    expect(out.passages.some((p) => p.docId === d.id)).toBe(false);
    expect(out.held).toBe(true);
  });
  it("says when nothing is really about it, and shows the nearest", async () => {
    const out = await find("medieval falconry gloves stone");
    expect(out.strong).toBe(false);
    expect(out.passages.length).toBeGreaterThan(0);
    expect((await find("zyzzyva")).passages).toEqual([]);
  });
  it("finds nothing in an empty library", async () => {
    setCurrentUser(`empty-${crypto.randomUUID()}`);
    expect(await find("sleep")).toMatchObject({ passages: [], strong: false, items: 0 });
  });
  it("can be stopped", async () => {
    const stop = new AbortController();
    await expect(find("sleep", { signal: stop.signal, onProgress: () => stop.abort() })).rejects.toThrow();
  });
});

describe("what is sent", () => {
  const SECRET = "Zebrafinch secret words";
  async function secrets() {
    const d = await saveDoc(newDoc("Private sleep diary", [`Sleep was poor. ${SECRET}.`]));
    ids.set("Private sleep diary", d.id);
    await updateDoc(d.id, { noAi: true });
    await mark("s1", "Private sleep diary", `${SECRET} about sleep`, "sleep secret note");
    await saveNote({ ...newNote(), id: "np", docId: d.id, title: "Private sleep diary", text: `${SECRET} sleep notepad` });
    await saveNote({ ...newNote(), id: "nq", title: "Mixed", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Sleep plans." }] }, { type: "quoteCard", attrs: { docId: d.id, text: SECRET, title: "Private sleep diary", highlightId: "s1" } }] }, text: `Sleep plans.\n${SECRET}` });
    return d.id;
  }
  const forAi = (id: string): Partial<FindOptions> => ({
    forAi: true, away: (x) => x === id,
    clean: (n) => { const c = sendableNote(n.doc, n.title, { has: (x: string) => x === id, titles: ["Private sleep diary"] } as never); return { title: c.title, text: docToText(c.doc) }; },
  });

  it("nothing of an item kept away from AI, in any share setting; without AI it is searched like the rest", async () => {
    const id = await secrets();
    expect((await find("sleep")).passages.some((p) => p.docId === id)).toBe(true);
    for (const marksOnly of [false, true]) {
      const out = await find("sleep secret", { ...forAi(id), marksOnly });
      expect(out.away).toBe(1);
      const bodies = server("Fine [p1].");
      await askLibrary("What about sleep?", out.passages, {});
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).not.toContain("Zebrafinch");
      expect(bodies[0]).not.toContain("Private sleep diary");
      expect(bodies[0]).toContain("Sleep");
    }
  });
  it("only highlights and notes when only what is selected may be sent", async () => {
    await mark("h1", "Coffee at noon", "Caffeine blocks the signal");
    const out = await find("caffeine tired", { forAi: true, marksOnly: true });
    expect(out.passages.map((p) => p.kind)).toEqual(["highlight"]);
    const bodies = server("x");
    await askLibrary("caffeine?", out.passages, {});
    expect(bodies[0]).not.toContain("still be at work at midnight");
  });
  it("sends numbered passages, never the whole library, within the limits", async () => {
    const out = await find("sleep");
    const bodies = server("x");
    await askLibrary("What about sleep?", out.passages, {});
    const body = JSON.parse(bodies[0]);
    expect(body.task).toBe("library");
    expect(body.context).toHaveLength(1);
    expect(body.context[0].text).toMatch(/^\[p1\] \(/);
    expect(bodies[0].length).toBeLessThan(20_000);
    expect(bodies[0]).not.toContain("Gutenberg");
  });
  it("asks for other words with the question only, and goes on without them when that fails", async () => {
    await setSettings({});
    const bodies = server("delay, putting off, - dithering.");
    expect(await otherWords("procrastination")).toEqual(["delay", "putting off", "dithering"]);
    expect(JSON.parse(bodies[0]).context).toEqual([]);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("no network"); }));
    expect(await otherWords("procrastination")).toEqual([]);
  });
});

describe("comparing two items", () => {
  it("takes passages from both, about what they share", async () => {
    const two: [string, string] = [ids.get("The evening brain")!, ids.get("Night shifts")!];
    const out = await comparePassages(two, { forAi: false });
    expect(new Set(out.passages.map((p) => p.docId))).toEqual(new Set(two));
    expect(out.shared).toContain("sleep");
    expect(out.missing).toEqual([]);
  });
  it("says which one has nothing that may be sent", async () => {
    const two: [string, string] = [ids.get("The evening brain")!, ids.get("Night shifts")!];
    expect((await comparePassages(two, { forAi: true, away: (x) => x === two[1] })).missing).toEqual(["Night shifts"]);
    await mark("h1", "The evening brain", "Sleep sorts the day.");
    expect((await comparePassages(two, { forAi: true, marksOnly: true })).missing).toEqual(["Night shifts"]);
  });
});

it("knows a question from words to look for", () => {
  expect(["what helps me sleep", "Is coffee bad for sleep?", "क्या पढ़ना आदत है?"].map(isQuestion)).toEqual([true, true, true]);
  expect(["sleep", "the lamp room", "what now"].map(isQuestion)).toEqual([false, false, false]);
});
