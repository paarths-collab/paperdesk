// @vitest-environment jsdom
// What the map keeps: the words picked out of each item, what the person changed, and the links in highlight notes.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as ai from "./ai";
import { askable, editIdea, findIdeas, linkName, linkedFrom, moreToRead, readLinks, readMap, rememberLink, targets, updateIndex, WIKI } from "./conceptStore";
import { db, setCurrentUser } from "./db";
import { exportAll, exportNotesMarkdown, importAll } from "./exporter";
import { putHighlight, removeDoc, saveDoc, saveNote, setSettings, updateDoc } from "./repo";
import { keep, listKept } from "./study";

beforeEach(() => setCurrentUser(`map-${crypto.randomUUID()}`));
const save = (id: string, text: string, over: Record<string, unknown> = {}) => saveDoc({ id, kind: "article", title: `Title ${id}`, author: "", siteName: "", url: "", sourceKey: `t:${id}`, html: `<p>${text}</p>`, text, words: text.split(" ").length, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...over });
const SLEEP = "Sleep helps memory. Memory grows during sleep. Sleep and memory belong together.";
const mark = (id: string, docId: string, note: string) => putHighlight({ id, docId, color: "yellow", note, start: 0, end: 5, text: "Sleep", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });
const note = (id: string, title: string, content: unknown[]) => saveNote({ id, title, doc: { type: "doc", content: [{ type: "paragraph", content }] }, text: title, docId: "", quotes: [] });

describe("the words picked out of each item", () => {
  it("are kept in pieces, brought up to date for what changed, and dropped for what was removed", async () => {
    await save("a", SLEEP); await save("b", SLEEP);
    expect((await readMap()).waiting).toBe(2);
    await updateIndex();
    const map = await readMap();
    expect(map.waiting).toBe(0);
    expect(map.graph.ideas.get("sleep")!.items.sort()).toEqual(["a", "b"]);
    const before = await listKept("", "concepts");
    await updateIndex();
    expect((await listKept("", "concepts")).map((r) => r.updatedAt)).toEqual(before.map((r) => r.updatedAt));
    await removeDoc("b");
    await updateIndex();
    expect((await readMap()).graph.ideas.size).toBe(0);
    expect(JSON.stringify((await listKept("", "concepts")).map((r) => r.data))).not.toContain('"b":');
  });
});

describe("what the person changes", () => {
  it("is kept apart for each idea, travels with a backup, and can be taken back", async () => {
    await save("a", "one", { tags: ["focus"] }); await save("b", "two", { tags: ["attention"] });
    const was = await editIdea("focus", { into: "attention" });
    await editIdea("attention", { name: "Paying attention" });
    expect((await readMap()).graph.ideas.get("attention")).toMatchObject({ name: "Paying attention", items: expect.arrayContaining(["a", "b"]) });
    const file = new File([await exportAll()], "backup.json");
    setCurrentUser(`other-${crypto.randomUUID()}`);
    await importAll(file);
    expect((await readMap()).graph.ideas.get("attention")!.name).toBe("Paying attention");
    await editIdea("focus", was);
    expect((await readMap()).graph.ideas.size).toBe(2);
  });
});

describe("a story that hasn’t been read to the end", () => {
  const BEGIN = "The gravedigger arrived. Lanterns burned and the lanterns swung.";
  const END = "The murderer was the sexton. The sexton confessed.";
  const story = (over: Record<string, unknown>) => save("s", `${BEGIN}\n${END}`, { kind: "book", html: `<p>${BEGIN}</p><p>${END}</p>`, ...over });
  const picked = async () => JSON.stringify((await listKept("", "concepts")).filter((r) => r.key.startsWith("index:")).map((r) => r.data));
  it("gives no words of what hasn’t been read, and more once it has", async () => {
    await story({});
    await updateIndex();
    expect(await picked()).not.toMatch(/sexton|lantern|gravedigger/i);
    expect((await readMap()).waiting).toBe(0);
    await updateDoc("s", { progress: 0.3 });
    await updateIndex();
    expect(await picked()).toMatch(/lantern/i);
    expect(await picked()).not.toMatch(/sexton/i);
    await updateDoc("s", { done: true, progress: 1 });
    await updateIndex();
    expect(await picked()).toMatch(/sexton/i);
  });
  it("is looked at again when a good deal more has been read since its words were picked", async () => {
    await story({});
    await updateIndex();
    // Reading moves the place without the item counting as changed.
    const row = (await db().docs.get("s"))!;
    await db().docs.put({ ...row, progress: 0.5 });
    await db().meta.put({ key: "docsRev", value: 999 });
    expect((await readMap()).waiting).toBe(1);
    await updateIndex();
    expect(await picked()).toMatch(/lantern/i);
  });
  it("can be asked about again once more has been read or it is finished", async () => {
    const asked = vi.spyOn(ai, "askData").mockResolvedValue({ data: { concepts: [], links: [] }, by: "Model" });
    await story({});
    await updateDoc("s", { progress: 0.05 });
    expect(await findIdeas("s")).toBe("found");
    const look = async () => { const m = await readMap(); return moreToRead(m.items.get("s")!, m.readAt.get("s")); };
    expect(await look()).toBe(false);
    await updateDoc("s", { done: true });
    expect(await look()).toBe(true);
    await findIdeas("s", undefined, true);
    expect(asked).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(asked.mock.calls[1][1].context)).toContain("sexton");
    expect(await look()).toBe(false);
    asked.mockRestore();
  });
  it("isn’t counted for asking before it is begun, nor is an item without words", async () => {
    await story({}); await save("blank", " "); await save("a", SLEEP);
    const map = await readMap();
    expect(askable(map.items.values(), map.asked).map((i) => i.id)).toEqual(["a"]);
  });
});

describe("asking the AI", () => {
  const answer = { data: { concepts: [{ name: "spacing", what: "Waiting between reviews.", quote: "q" }], links: [] }, by: "Model" };
  it("keeps the answer with the item and asks once", async () => {
    const asked = vi.spyOn(ai, "askData").mockResolvedValue(answer);
    await save("a", SLEEP);
    expect(await findIdeas("a")).toBe("found");
    await findIdeas("a");
    expect(asked).toHaveBeenCalledTimes(1);
    const map = await readMap();
    expect(map.graph.ideas.get("spacing")!.what[0]).toEqual({ text: "Waiting between reviews.", by: "Model", docId: "a" });
    expect(askable(map.items.values(), map.asked)).toEqual([]);
    asked.mockRestore();
  });
  it("sends nothing of an item kept away, or when only selected words may go", async () => {
    const asked = vi.spyOn(ai, "askData").mockResolvedValue(answer);
    await save("a", SLEEP, { noAi: true }); await save("b", SLEEP);
    expect(await findIdeas("a")).toBe("skipped");
    await setSettings({ ai: { enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "passage", sort: false } });
    await expect(findIdeas("b")).rejects.toThrow("only words you select");
    expect(asked).not.toHaveBeenCalled();
    asked.mockRestore();
  });
});

describe("links between notes", () => {
  it("lead each highlight’s note to what was picked in it, also when two things have one name", async () => {
    await save("a", SLEEP, { title: "Introduction" }); await save("b", SLEEP, { title: "Introduction" });
    await mark("h1", "a", "[[Introduction]]"); await mark("h2", "a", "[[Introduction]]");
    await rememberLink({ kind: "item", id: "a", name: "Introduction" }, "h1");
    await rememberLink({ kind: "item", id: "b", name: "Introduction" }, "h2");
    const links = await readLinks();
    expect([links.find("Introduction", "h1")!.id, links.find("Introduction", "h2")!.id]).toEqual(["a", "b"]);
    expect((await linkedFrom("item", "a")).highlights.map((h) => h.id)).toEqual(["h1"]);
    expect((await linkedFrom("item", "b")).highlights.map((h) => h.id)).toEqual(["h2"]);
    await removeDoc("a");
    expect((await readLinks()).find("Introduction", "h1")).toBeUndefined();
  });
  it("can lead to a title with brackets, or a very long one", async () => {
    const long = `${"A very long title about attention ".repeat(4)}end`;
    expect(long.length).toBeGreaterThan(120);
    await save("a", SLEEP, { title: "Attention [second edition]" }); await save("b", SLEEP, { title: long });
    for (const [id, title] of [["a", "Attention [second edition]"], ["b", long]]) {
      const written = linkName(title);
      expect(`[[${written}]]`).toMatch(new RegExp(`^${WIKI.source}$`));
      expect((await readLinks()).find(written)?.id).toBe(id);
      await rememberLink({ kind: "item", id, name: title }, "h");
      await updateDoc(id, { title: `New ${id}` });
      expect((await readLinks()).find(written, "h")).toMatchObject({ id, name: `New ${id}` });
    }
  });
  it("export an idea under the name it has now", async () => {
    await save("a", SLEEP, { tags: ["focus"] });
    await note("n1", "Mine", [{ type: "wikiLink", attrs: { kind: "idea", id: "focus", name: "focus" } }]);
    await editIdea("focus", { name: "Paying attention" });
    expect(await (await exportNotesMarkdown()).text()).toContain("[[Paying attention]]");
    await editIdea("focus", { into: "attention" });
    await editIdea("attention", { name: "Concentration" });
    expect(await (await exportNotesMarkdown()).text()).toContain("[[Concentration]]");
  });
  it("still lead to the thing after it is renamed", async () => {
    await save("a", SLEEP);
    await rememberLink({ kind: "item", id: "a", name: "Title a" }, "h");
    await mark("h", "a2", "See [[Title a]] and [[Nothing]]");
    await updateDoc("a", { title: "A new name" });
    const links = await readLinks();
    expect(links.find("Title a")).toEqual({ kind: "item", id: "a", name: "A new name" });
    expect(links.find("Nothing")).toBeUndefined();
    expect((await linkedFrom("item", "a")).highlights.map((h) => h.id)).toEqual(["h"]);
  });
  it("are listed under what they point to, and export under the name it has now", async () => {
    await save("a", SLEEP, { tags: ["focus"] });
    await note("n1", "Mine", [{ type: "wikiLink", attrs: { kind: "item", id: "a", name: "Title a" } }, { type: "text", text: " and " }, { type: "wikiLink", attrs: { kind: "idea", id: "focus", name: "focus" } }]);
    expect((await linkedFrom("item", "a")).notes).toEqual([{ id: "n1", title: "Mine" }]);
    await editIdea("focus", { into: "attention" });
    expect((await linkedFrom("idea", "attention")).notes).toHaveLength(1);
    expect((await targets()).map((t) => t.name)).toContain("Title a");
    await updateDoc("a", { title: "A new name" });
    expect(await (await exportNotesMarkdown()).text()).toContain("[[A new name]] and [[focus]]");
    expect((await db().notes.get("n1"))!.doc).toBeTruthy();
  });
});

describe("ideas the AI found further on", () => {
  const shown = async () => [...(await readMap()).graph.ideas.values()].map((i) => i.name);
  const found = () => keep("n", "concepts", "", { concepts: [{ name: "confession", what: "The gravedigger did it.", quote: "The gravedigger confessed" }], links: [] }, "m");
  it("wait while the reader has gone back, or has marked a story unread", async () => {
    await save("n", "One. Two. The gravedigger confessed.", { genre: "Fiction" });
    await found();
    await keep("n", "concepts", "read", { upTo: 0.62, at: 0.6 });
    await updateDoc("n", { progress: 0.6 });
    expect(await shown()).toEqual(["confession"]);
    await updateDoc("n", { progress: 0.2 });
    expect(await shown()).toEqual([]);
    expect((await readMap()).asked.has("n")).toBe(true);
    await updateDoc("n", { done: true });
    expect(await shown()).toEqual(["confession"]);
  });
  it("wait when something read as an article turns out to be a story not begun", async () => {
    await save("n", "One. Two. The gravedigger confessed.");
    await found();
    await keep("n", "concepts", "read", { upTo: 1 });
    expect(await shown()).toEqual(["confession"]);
    await updateDoc("n", { genre: "Fiction", progress: 0 });
    expect(await shown()).toEqual([]);
  });
});
