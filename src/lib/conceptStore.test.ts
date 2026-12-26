// @vitest-environment jsdom
// What the map keeps: the words picked out of each item, what the person changed, and the links in highlight notes.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as ai from "./ai";
import { askable, editIdea, findIdeas, linkedFrom, readLinks, readMap, rememberLink, targets, updateIndex } from "./conceptStore";
import { db, setCurrentUser } from "./db";
import { exportAll, exportNotesMarkdown, importAll } from "./exporter";
import { putHighlight, removeDoc, saveDoc, saveNote, setSettings, updateDoc } from "./repo";
import { listKept } from "./study";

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
  it("still lead to the thing after it is renamed", async () => {
    await save("a", SLEEP);
    await rememberLink({ kind: "item", id: "a", name: "Title a" });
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
