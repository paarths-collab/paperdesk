import { describe, expect, it } from "vitest";
import { hashes, joinRows, keepUnsaid, quiet } from "./joinRows";
import type { Card, Doc, Highlight, Position, Task } from "./types";

describe("rows two devices changed at once", () => {
  it("joins places and study rows quietly, but never items, notes or highlights", () => {
    expect((["positions", "cards", "tasks", "sessions", "presets", "kept"] as const).every(quiet)).toBe(true);
    expect((["docs", "highlights", "notes", "folders"] as const).some(quiet)).toBe(false);
  });

  it("keeps the later place, and when the item was last opened anywhere", () => {
    const a = { docId: "d", offset: 10, snippet: "a", progress: 0.1, openedAt: 900, by: "phone", updatedAt: 100 } as Position;
    const b = { docId: "d", offset: 50, snippet: "b", progress: 0.5, openedAt: 200, by: "desk", updatedAt: 200 } as Position;
    expect(joinRows("positions", a, b).row).toEqual({ ...b, openedAt: 900 });
    expect(joinRows("positions", b, a).row).toEqual({ ...b, openedAt: 900 });
    expect(joinRows("positions", { ...a, openedAt: 1 }, b).row).toBe(b);
  });

  it("keeps every answer to a flashcard and every tick of a habit, once each", () => {
    const card = (updatedAt: number, ...at: number[]) => ({ id: "c", step: at.length, history: at.map((t) => ({ at: t, grade: "good" })), updatedAt }) as unknown as Card;
    const joined = joinRows("cards", card(5, 1, 2, 5), card(9, 1, 2, 9)).row;
    expect(joined.history.map((h) => h.at)).toEqual([1, 2, 5, 9]);
    expect(joined.updatedAt).toBe(9);
    const task = (updatedAt: number, ...log: number[]) => ({ id: "t", log, updatedAt }) as unknown as Task;
    expect(joinRows("tasks", task(7, 1, 3), task(4, 1, 2)).row).toMatchObject({ log: [1, 2, 3], updatedAt: 7 });
  });
});

describe("joining what the server had, this device and the server", () => {
  const doc = (o: Partial<Doc> = {}) => ({ id: "d", title: "Letter", tags: [], done: false, noAi: false, userSet: {}, updatedAt: 1, ...o }) as unknown as Doc;
  const mark = (o: Partial<Highlight> = {}) => ({ id: "h", color: "yellow", note: "", tags: [], start: 1, end: 4, text: "abc", updatedAt: 1, ...o }) as unknown as Highlight;
  const join = <T extends { updatedAt: number }>(table: "docs" | "highlights" | "cards" | "kept", was: T | undefined, mine: T, theirs: T) =>
    joinRows(table, mine, theirs, { base: was && hashes(table, was) });

  it("takes each field from the side that changed it", () => {
    const got = join("docs", doc(), doc({ noAi: true }), doc({ done: true, updatedAt: 9 }));
    expect(got.row).toMatchObject({ noAi: true, done: true, updatedAt: 9 });
    expect(got.lost).toBeUndefined();
    expect(join("highlights", mark(), mark({ note: "Ask on Friday" }), mark({ color: "mint" })).row).toMatchObject({ note: "Ask on Friday", color: "mint" });
  });

  it("keeps both remarks and both tags, and doesn't pile them up the next time", () => {
    const got = join("highlights", mark(), mark({ note: "from the phone", tags: ["exam"] }), mark({ note: "from the laptop", tags: ["light"] }));
    expect(got.row).toMatchObject({ note: "from the laptop\nfrom the phone", tags: ["light", "exam"] });
    expect(got.lost).toBeUndefined();
    expect(join("highlights", mark(), mark({ note: "from the phone" }), got.row).row.note).toBe("from the laptop\nfrom the phone");
  });

  it("lets the lock go off only when the side that changed it switched it off", () => {
    expect(join("docs", doc({ noAi: true }), doc({ noAi: true, done: true }), doc({ noAi: false })).row.noAi).toBe(false);
    expect(join("docs", doc(), doc({ noAi: true }), doc({ done: true })).row.noAi).toBe(true);
    // Nothing known about what was there before: it stays on.
    expect(join("docs", undefined, doc({ noAi: true }), doc()).row.noAi).toBe(true);
    expect(join("docs", undefined, doc(), doc({ noAi: true })).row.noAi).toBe(true);
  });

  it("hands back the losing side when both wrote in the same place", () => {
    const got = join("docs", doc(), doc({ title: "Mine" }), doc({ title: "Theirs" }));
    expect([got.row.title, got.lost, got.dropped]).toEqual(["Theirs", "mine", ["title"]]);
    const card = (o: Partial<Card>) => ({ id: "c", kind: "basic", back: "old", history: [], reviews: 0, updatedAt: 1, ...o }) as unknown as Card;
    const both = join("cards", card({}), card({ back: "rewritten", updatedAt: 2 }), card({ back: "other", updatedAt: 3 }));
    expect([both.row.back, both.lost]).toEqual(["other", "mine"]);
    const rewritten = join("cards", card({}), card({ reviews: 1, updatedAt: 9 }), card({ back: "rewritten", updatedAt: 2 }));
    expect([rewritten.row.back, rewritten.row.reviews, rewritten.lost]).toEqual(["rewritten", 1, undefined]);
  });

  it("takes a card's step and due date from the same answer, the later one", () => {
    const card = (o: Partial<Card>) => ({ id: "c", kind: "basic", step: 1, due: 10, last: 5, history: [], updatedAt: 5, ...o }) as unknown as Card;
    const easy = card({ step: 3, due: 3000, last: 100, updatedAt: 100 }), hard = card({ step: 1, due: 500, last: 200, updatedAt: 200 });
    for (const [mine, theirs] of [[easy, hard], [hard, easy]]) {
      const got = join("cards", card({}), mine, theirs);
      expect(got.row).toMatchObject({ step: 1, due: 500, last: 200 });
      expect(got.lost).toBeUndefined();
    }
    // Rewritten after that: the words are newer, the schedule is still the later answer's.
    expect(join("cards", card({}), card({ step: 3, due: 3000, last: 100, back: "new", updatedAt: 900 }), hard).row).toMatchObject({ step: 1, due: 500, back: "new" });
  });

  it("joins shared settings entry by entry", () => {
    const row = (yellow: string, mint: string) => ({ id: "k", kind: "settings", key: "meanings", data: { yellow, mint }, updatedAt: 1 });
    expect(join("kept", row("", ""), row("Central", ""), row("", "To do")).row.data).toEqual({ yellow: "Central", mint: "To do" });
  });

  it("keeps the notes of a highlight brought in on two devices before they synced", () => {
    const made = (o: Partial<Highlight>) => mark({ id: "bh-x", ...o });
    expect(joinRows("highlights", made({ note: "Mine" }), made({ note: "" })).row.note).toBe("Mine");
    expect(joinRows("highlights", made({ note: "Mine" }), made({ note: "Theirs" })).row.note).toBe("Theirs\nMine");
  });

  it("takes a highlight's item and place from the same side, and from the one that moved it", () => {
    const at = (docId: string, start: number, updatedAt = 1) => mark({ docId, start, end: start + 3, updatedAt });
    const was = at("list", 1), moved = at("book", 40, 2), shifted = at("list", 7, 3);
    for (const [mine, theirs] of [[moved, shifted], [shifted, moved]]) expect(join("highlights", was, mine, theirs).row).toMatchObject({ docId: "book", start: 40, end: 43 });
    // Moved on neither side, or on both: place and item still come together.
    const both = join("highlights", was, moved, at("other", 90)).row;
    expect([both.docId, both.start]).toEqual(["other", 90]);
  });

  it("forgets no marks when two devices added to one brought-in item", () => {
    const m = (text: string) => ({ kind: "highlight", text, note: "", place: text, chapter: "", color: "", order: 0, created: 0, cut: "", hl: text });
    const row = (keys: string[], ...marks: string[]) => ({ id: "d:bring:", kind: "bring", key: "", data: { source: "kindle", url: "", keys, marks: marks.map(m) }, updatedAt: 1 });
    const data = join("kept", row(["a"], "one"), row(["a"], "one", "two"), row(["b"], "one", "three")).row.data as { keys: string[]; marks: { text: string }[] };
    expect([data.keys.sort(), data.marks.map((x) => x.text).sort()]).toEqual([["a", "b"], ["one", "three", "two"]]);
  });

  it("keeps what an older version doesn't mention", () => {
    const theirs = { ...doc({ done: true }), noAi: false };
    const { noAi: _, ...raw } = theirs;
    expect(keepUnsaid("docs", theirs, doc({ noAi: true }), raw).noAi).toBe(true);
    expect(keepUnsaid("docs", theirs, doc({ noAi: true }), theirs).noAi).toBe(false);
    expect(joinRows("docs", doc({ noAi: true }), theirs, { raw }).row.noAi).toBe(true);
  });
});

describe("a place two devices moved", () => {
  const place = (offset: number, updatedAt: number, by: string): Position => ({ docId: "d1", offset, snippet: `at ${offset}`, progress: offset / 10000, updatedAt, by });

  it("keeps the further one of the other device to be offered, when the newer one is far behind it", () => {
    const joined = joinRows("positions", place(9000, 1, "phone"), place(2000, 2, "laptop")).row;
    expect(joined).toMatchObject({ offset: 2000, other: { offset: 9000, by: "phone" } });
  });
  it("keeps nothing extra when the places are close or the newer one is further", () => {
    expect(joinRows("positions", place(2100, 1, "phone"), place(2000, 2, "laptop")).row.other).toBeUndefined();
    expect(joinRows("positions", place(2000, 1, "phone"), place(9000, 2, "laptop")).row.other).toBeUndefined();
  });
});

describe("rows kept as one value for two devices", () => {
  const row = (kind: string, key: string, data: object, updatedAt = 1) => ({ id: `library:${kind}:${key}`, docId: "", kind, key, data, by: "", updatedAt });
  const state = (o: object = {}, updatedAt = 1) => row("learn", "state", { on: true, since: 0, no: {}, offered: null, ...o }, updatedAt);
  const join = (was: ReturnType<typeof row> | undefined, mine: ReturnType<typeof row>, theirs: ReturnType<typeof row>) =>
    joinRows("kept", mine, theirs, { base: was && hashes("kept", was) });
  /** As an older version noted what the server had: one hash for the whole of `data`. */
  const oldBase = (was: ReturnType<typeof row>) => { const { data, ...rest } = was; return { ...hashes("kept", rest), data: hashes("kept", { kind: "other", data }).data }; };

  it("leaves learning off when the other device only noted an offer", () => {
    const off = state({ on: false }, 2), offered = state({ offered: { at: 9, id: "a", where: "home" } }, 3);
    for (const was of [state(), undefined]) for (const [mine, theirs] of [[off, offered], [offered, off]]) {
      const got = join(was, mine, theirs);
      expect(got.row.data).toMatchObject({ on: false, offered: { at: 9 } });
      expect(got.lost).toBeUndefined();
    }
  });

  it("keeps every “No thanks”, but none from before “Forget”", () => {
    const was = state({ no: { "time:x": 5 } });
    expect(join(was, state({ no: { "time:x": 5, "mood:a": 20 } }), state({ no: { "time:x": 5, "aid:b": 30 } }, 2)).row.data).toMatchObject({ no: { "time:x": 5, "mood:a": 20, "aid:b": 30 } });
    expect(join(was, state({ no: { "time:x": 5, "mood:a": 20 } }), state({ since: 10 }, 2)).row.data).toMatchObject({ since: 10, no: { "mood:a": 20 } });
  });

  it("adds both “less often” lists, and takes back what only one side took back", () => {
    const less = (ids: string[], at = 1) => row("daily", "less", { ids }, at);
    for (const was of [less([]), undefined]) expect((join(was, less(["a"], 2), less(["b"], 3)).row.data as { ids: string[] }).ids.sort()).toEqual(["a", "b"]);
    expect(join(less(["a"]), less([]), less(["a"], 5)).row.data).toEqual({ ids: [] });
  });

  it("keeps the days of both, with everything that was shown", () => {
    const month = (days: object, at = 1) => row("daily", "2026-11", { days }, at);
    const got = join(month({}), month({ "2026-11-01": { ids: ["a", "b"], seen: ["a"] }, "2026-11-02": { ids: ["c"], seen: ["c"] } }, 2), month({ "2026-11-01": { ids: ["a", "x"], seen: ["x"] } }, 3));
    expect(got.row.data).toEqual({ days: { "2026-11-01": { ids: ["a", "x"], seen: ["a", "x"] }, "2026-11-02": { ids: ["c"], seen: ["c"] } } });
    expect(got.lost).toBeUndefined();
  });

  it("still knows which side left the row alone after an older version", () => {
    const was = state({ on: false }), mine = state({ on: false }), theirs = state({ on: true }, 2);
    expect(joinRows("kept", mine, theirs, { base: oldBase(was) }).row.data).toMatchObject({ on: true });
  });
});

describe("a tag taken away on one device", () => {
  const mark = (tags: string[], updatedAt = 1) => ({ id: "h", docId: "d", tags, updatedAt }) as unknown as Highlight;
  const tags = (was: string[] | undefined, mine: string[], theirs: string[]) =>
    joinRows("highlights", mark(mine), mark(theirs, 2), { base: was && hashes("highlights", mark(was)) }).row.tags!;

  it("stays away when the other device only added one", () => {
    expect(tags(["exam", "brain"], ["exam", "mind"], ["exam", "brain", "new"]).sort()).toEqual(["exam", "mind", "new"]);
    expect(tags(["exam", "brain"], ["exam", "brain", "new"], ["mind"]).sort()).toEqual(["mind", "new"]);
    expect(tags(["brain"], ["brain", "new"], []).sort()).toEqual(["new"]);
  });

  it("is kept when what was there before can’t be told: nothing is lost", () => {
    expect(tags(undefined, ["exam", "mind"], ["exam", "brain", "new"]).sort()).toEqual(["brain", "exam", "mind", "new"]);
    expect(tags(["a", "b"], ["a", "x"], ["b", "y"]).sort()).toEqual(["a", "b", "x", "y"]);
  });
});
