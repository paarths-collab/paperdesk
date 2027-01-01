import { describe, expect, it } from "vitest";
import { curriculum, interestsFrom, pathProgress, pathSources } from "./curriculum";
import { normalizeDoc } from "./repo";
import { normalizeCard } from "./studyRows";
import type { Doc } from "./types";

const now = new Date(2026, 3, 12, 12).getTime();
const book = (id: string, extra: Partial<Doc> = {}) => normalizeDoc({ id, title: id, kind: "book", words: 5000, ...extra });
const focus = book("Memory", { goal: "Master retrieval and attention", folderId: "p", progress: .3 });
const missed = normalizeCard({ id: "a", docId: "Memory", front: "Why does spacing matter?", back: "Private answer", history: [{ grade: "again", at: now - 60000 }] });

describe("a local curriculum", () => {
  it("visits the missed idea, then distinct concepts related to the goal before repeating it", () => {
    const docs = [book("Retrieval"), book("Spacing"), book("Spacing techniques"), book("Attention"), book("Private answer")];
    const path = curriculum(focus, docs, [missed], now);
    expect(path.ids).toEqual(["Memory", "Spacing", "Retrieval", "Attention", "Spacing techniques"]);
    expect(path.next?.evidence).toBe("missed");
    expect(curriculum(focus, docs, [{ ...missed, history: [{ grade: "good", at: now }] }], now).ids).not.toContain("Spacing");
  });

  it("uses a project to find unresolved questions without including other folders or private sources", () => {
    const local = book("Learning", { folderId: "p" }), foreign = book("Unrelated", { folderId: "q" });
    const other = book("Hidden", { folderId: "p", noAi: true });
    const docs = [focus, local, foreign, other, book("Spacing"), book("Gravity"), book("Velocity")];
    const cards = [local, foreign, other].map((d, i) => ({ ...missed, id: String(i), docId: d.id, front: ["Spacing?", "Gravity?", "Velocity?"][i] }));
    const result = curriculum(focus, docs, cards, now, { project: true });
    expect(result.ids).toEqual(["Memory", "Spacing"]);
    expect(result.missed).toHaveLength(1);
    expect(curriculum(focus, docs, [], now, { folderOnly: true }).ids).toEqual(["Memory", "Learning"]);
    expect(curriculum(focus, docs, [], now, { interest: "gravity" }).ids).toEqual(["Memory", "Gravity"]);
  });

  it("finds repeated tags only from distinct reads and never spoils an unfinished book or a hidden answer", () => {
    const previous = [book("A", { tags: ["Café", "Cafe", "music"], done: true }), book("B", { tags: ["cafe"], progress: .25 })];
    const docs = [...previous, book("C", { tags: ["music"] }), book("D", { tags: ["music"], noAi: true, done: true }),
      book("Retrieval secrets", { deleted: true }), book("Other", { text: "Retrieval is the answer." }), book("Moonlight")];
    expect(interestsFrom(docs)).toEqual([{ tag: "Café", count: 2 }]);
    expect(curriculum(focus, docs, [{ ...missed, front: "It was {{moonlight}}." }], now).ids).toEqual(["Memory"]);
    expect(pathSources([...docs, focus], [], now)[0]).toBe(focus);
  });

  it("advances from actual progress, including items completed without reaching the last page", () => {
    const prior = book("Old", { done: true });
    expect(pathProgress([prior, focus])).toEqual({ done: 1, percent: 65, next: focus });
    expect(pathProgress([prior])).toEqual({ done: 1, percent: 100, next: undefined });
    expect(pathProgress([]).percent).toBe(0);
  });

  it("finds word forms and exact short tags without losing the original words for evidence", () => {
    const target = book("Work", { goal: "Protect focused writing" });
    const options = [book("Sustained focus"), book("Models", { tags: ["AI"] })];
    expect(curriculum(target, options, [], now).next?.reason).toContain("focused");
    expect(curriculum(target, options, [], now, { interest: "AI" }).ids).toEqual(["Work", "Models"]);
  });
});
