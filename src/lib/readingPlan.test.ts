import { describe, expect, it } from "vitest";
import { allocateTime, connectionsFor, forToday, missedRecently } from "./readingPlan";
import { dayMark } from "./tasks";
import { normalizeCard, normalizeTask } from "./studyRows";
import type { Doc } from "./types";

const now = new Date(2026, 5, 17, 12).getTime(), day = 86_400_000;
const book = (id: string, title: string, extras: Partial<Doc> = {}) => ({
  id, title, tags: [], progress: 0, summary: "", text: "", folderId: "", addedAt: 1, ...extras,
} as Doc);
const current = book("b", "My handbook", { goal: "Improve my focus while coding", folderId: "project" });
const missed = normalizeCard({ id: "c", docId: "b", front: "How does retrieval improve retention?", back: "Hidden answer", history: [{ grade: "again", at: now - day }] });

describe("what to read next", () => {
  it("distinguishes an earlier read from an unread item and names the evidence for each", () => {
    const past = book("p", "Coding without interruptions", { progress: 0.5 });
    const next = book("n", "Practice", { summary: "How retrieval exercises affect retention." });
    const distractor = book("d", "Hidden answer");
    const found = connectionsFor(current, [current, past, distractor, next], [missed], now);
    expect(found.previous?.doc.id).toBe("p");
    expect(found.previous?.reason).toContain("coding");
    expect(found.next?.doc.id).toBe("n");
    expect(found.next?.reason).toContain("missed question");
    expect(found.next?.reason).toContain("retrieval");
  });

  it("uses shared tags and the project folder to order recommendations, never a folder alone", () => {
    const source = { ...current, tags: ["café"] };
    const same = book("same", "Making espresso", { tags: ["Cafe"], folderId: "project" });
    const other = book("other", "Beans", { tags: ["Cafe"] });
    const onlyFolder = book("folder", "Planets", { folderId: "project" });
    expect(connectionsFor(source, [onlyFolder], [], now).next).toBeUndefined();
    const best = connectionsFor(source, [other, same], [], now).next;
    expect(best?.doc).toBe(same);
    expect(best?.reason).toContain("Same folder");
  });

  it("can connect the present passage to a previously read item", () => {
    const past = book("old", "The neuroscience of attention", { done: true, text: "Introduction. Attention is limited." });
    const previous = connectionsFor(current, [past], [], now, "Studying attention and its limits.").previous;
    expect(previous?.doc).toBe(past);
    expect(previous?.place).toEqual({ offset: 14, snippet: "Attention is limited." });
  });

  it("does not recommend private, trashed or missing texts, generic word overlaps, or unseen plot points", () => {
    const items = [
      current, book("p", "Coding", { noAi: true }), book("t", "Focus", { deleted: true }),
      book("later", "Coding", { extractor: "later" }), book("f", "A novel", { kind: "book", text: "Focus on coding." }),
      book("common", "How to improve my reading"), book("partial", "Decoding a signal"),
    ];
    expect(connectionsFor(current, items, [], now)).toEqual({ missed: [] });
    expect(connectionsFor({ ...current, noAi: true }, [book("a", "Coding")], [missed], now)).toEqual({ missed: [] });
  });

  it("skips a gap after a successful review, or when a card is old, suspended or removed", () => {
    expect(missedRecently([missed], now)).toEqual([missed]);
    expect(missedRecently([{ ...missed, history: [...missed.history, { grade: "good", at: now }] },
      { ...missed, suspended: true }, { ...missed, deleted: true }, { ...missed, history: [{ grade: "again", at: now - 10 * day }] }], now)).toEqual([]);
  });
});

describe("the daily plan", () => {
  it("fits all four kinds of step into five minutes and gives reviews more time on a longer day", () => {
    const short = allocateTime(5, 30, 20, 4, 1), longer = allocateTime(25, 30, 20, 4, 1);
    expect(short).toMatchObject({ read: 1, measure: 1, actionCount: 1, review: 2, perAction: 1 });
    expect(longer.cards).toBeGreaterThan(short.cards);
    expect(longer.read).toBeGreaterThan(short.read);
    expect(longer.actionCount).toBe(2);
  });

  it("never spends more time than requested or invents work", () => {
    for (const budget of [0, 1, 2, 5, 10, 15, 25, 60]) for (const count of [0, 1, 20]) {
      const p = allocateTime(budget, count, count, count, count);
      expect(p.read + p.measure + p.review + p.perAction * p.actionCount).toBeLessThanOrEqual(budget);
      expect(Object.values(p).every((n) => n >= 0)).toBe(true);
      expect(Math.max(p.cards, p.measure, p.read, p.actionCount)).toBeLessThanOrEqual(count);
    }
  });

  it("selects open, due actions and habits plus undated steps for this project", () => {
    const others = [book("o", "Other"), book("related", "Related", { folderId: "project" }), book("secret", "Off", { noAi: true })];
    const tasks = [
      { id: "unrelated", docId: "o" }, { id: "denied", docId: "secret", repeat: "daily" },
      { id: "future", due: dayMark(now + day) }, { id: "paused", repeat: "daily", paused: true },
      { id: "checked", repeat: "daily", log: [now] }, { id: "habit", repeat: "daily" },
      { id: "done", done: true }, { id: "related", docId: "related" }, { id: "due", docId: "o", due: dayMark(now) },
    ].map((t) => normalizeTask({ docId: current.id, ...t }));
    expect(forToday(tasks, [current, ...others], current, now).map((t) => t.id)).toEqual(["habit", "due", "related"]);
  });
});
