// @vitest-environment jsdom
// Which cards are for today, their order, and what each answer does to the ones still to come.
import { beforeEach, describe, expect, it } from "vitest";
import { dayStart, daysLater, nextReview } from "../../lib/recall";
import { normalizeCard } from "../../lib/studyRows";
import type { Card, Grade } from "../../lib/types";
import {
  answered, begin, cardNow, changed, choices, comingUp, countToday, further, inTurn, keepSitting, keptSitting, minutesFor, paramsOf, putOff, sessionOf, takenOut, tally, todays, undone, vanished, whichFrom, type Sitting,
} from "./sitting";

const now = new Date(2026, 2, 10, 12).getTime(), HOUR = 3_600_000, DAY = 24 * HOUR;
const card = (id: string, more: Partial<Card> = {}): Card => normalizeCard({ id, front: id, back: `${id}!`, due: now - DAY, created: 1, ...more });
const many = (n: number, more: (i: number) => Partial<Card> = () => ({})) => Array.from({ length: n }, (_, i) => card(`c${i}`, { due: now - (n - i) * HOUR, ...more(i) }));
const ids = (cards: readonly Card[]) => cards.map((c) => c.id);
const answer = (s: Sitting, grade: Grade, ms = 5000) => { const before = cardNow(s)!; return answered(s, grade, { before, after: nextReview(before, grade, now) }, ms); };

beforeEach(() => { keepSitting(null); sessionStorage.clear(); });

describe("what is for today", () => {
  it("asks at most a day’s worth, oldest first, and counts what was answered already", () => {
    const pile = many(200);
    const t = todays(pile, 20, now);
    expect(ids(t.cards)).toEqual(Array.from({ length: 20 }, (_, i) => `c${i}`));
    expect(t).toMatchObject({ waiting: 180, done: 0 });
    // Seven answered this morning: thirteen left, and nothing once the day is full.
    const part = pile.map((c, i) => (i < 7 ? { ...c, last: now - HOUR, due: now + DAY } : c));
    expect(todays(part, 20, now)).toMatchObject({ waiting: 180, done: 7 });
    expect(todays(part, 20, now).cards).toHaveLength(13);
    expect(todays(part, 5, now)).toMatchObject({ cards: [], waiting: 193, done: 7 });
    // The day starts at four in the morning.
    expect(todays([card("late", { last: dayStart(now) - 1 })], 20, now).done).toBe(0);
    const evening = [card("new"), ...many(20, () => ({ last: new Date(2026, 2, 10, 23).getTime(), due: now + 3 * DAY }))];
    expect([3, 4].map((hour) => countToday(evening, 20, new Date(2026, 2, 11, hour).getTime()))).toEqual([0, 1]);
  });

  it("leaves out cards that are paused or not due", () => {
    expect(ids(todays([card("a"), card("b", { suspended: true }), card("c", { due: now + 1 })], 20, now).cards)).toEqual(["a"]);
  });

  it("takes only one item, only words, or only what was missed lately", () => {
    const cards = [
      card("a", { docId: "d1" }), card("b", { docId: "d2", kind: "word" }), card("c", { docId: "d1", kind: "word", history: [{ at: now - 2 * DAY, grade: "again" }] }),
      card("d", { history: [{ at: now - 20 * DAY, grade: "again" }] }),
    ];
    const pick = (q: string) => ids(todays(cards, 20, now, whichFrom(new URLSearchParams(q))).cards);
    expect(pick("")).toHaveLength(4);
    expect(pick("doc=d1")).toEqual(["a", "c"]);
    expect(pick("only=words")).toEqual(["b", "c"]);
    expect(pick("only=missed")).toEqual(["c"]);
    expect(pick("only=nonsense")).toHaveLength(4);
    expect(paramsOf(whichFrom(new URLSearchParams("doc=d1&only=words")))).toEqual({ doc: "d1", only: "words" });
    // Only the cards about one idea, as the map asks for them.
    expect(pick("ids=a,d")).toEqual(["a", "d"]);
    expect(paramsOf(whichFrom(new URLSearchParams("ids=a,d")))).toEqual({ ids: "a,d" });
  });

  it("counts what each choice would ask, without going over the day’s worth", () => {
    const cards = [
      ...many(30, () => ({ docId: "d1" })), card("w", { kind: "word", docId: "d2" }), card("m", { history: [{ at: now - DAY, grade: "again" }] }),
      card("later", { docId: "d3", due: now + DAY }), card("paused", { docId: "d3", suspended: true }), card("done", { last: now - HOUR, due: now + DAY }),
    ];
    expect(Object.fromEntries(choices(cards, 20, now))).toEqual({ "": 19, d1: 19, d2: 1, words: 1, missed: 1 });
    expect(Object.fromEntries(choices(cards, 1, now))).toEqual({ "": 0, d1: 0, d2: 0, words: 0, missed: 0 });
    // The same numbers as the choices themselves would show.
    for (const q of ["", "doc=d1", "doc=d2", "only=words", "only=missed"]) {
      const which = whichFrom(new URLSearchParams(q));
      expect(todays(cards, 20, now, which).cards.length).toBe(choices(cards, 20, now).get(which.docId ?? which.only ?? ""));
    }
  });

  it("never asks three from one passage in a row while there is something else", () => {
    const from = (i: number) => (i < 4 ? { highlightId: "h1" } : i < 7 ? { docId: "d", context: "One sentence." } : {});
    const row = inTurn(many(9, from));
    const place = (c: Card) => c.highlightId || c.context;
    row.forEach((c, i) => { if (i > 1 && place(c)) expect([place(row[i - 1]), place(row[i - 2])].every((p) => p === place(c))).toBe(false); });
    expect(ids(row).slice(0, 3)).toEqual(["c0", "c1", "c4"]);
    // Nothing else left: then they do follow each other.
    expect(ids(inTurn(many(4, () => ({ highlightId: "h1" }))))).toEqual(["c0", "c1", "c2", "c3"]);
  });

  it("says when the next ones come, and never more than a day’s worth", () => {
    expect(comingUp([], 20, now)).toBeNull();
    expect(comingUp([card("a", { suspended: true })], 20, now)).toBeNull();
    const soon = [card("a", { due: daysLater(now, 3) }), card("b", { due: daysLater(now, 1) }), card("c", { due: daysLater(now, 1) })];
    expect(comingUp(soon, 20, now)).toEqual({ days: 1, count: 2 });
    expect(comingUp([card("a", { due: daysLater(now, 3) })], 20, now)).toEqual({ days: 3, count: 1 });
    expect(comingUp([...soon, card("d", { due: now + 600_000 })], 20, now)).toEqual({ days: 0, count: 1 });
    expect(comingUp(many(180), 20, now)).toEqual({ days: 1, count: 20 });
  });

  it("finds more to do for someone who wants to go on", () => {
    const cards = [card("later", { due: now + 9 * DAY }), card("soon", { due: now + DAY }), card("done", { due: now + DAY, last: now - HOUR }), card("paused", { suspended: true })];
    expect(ids(further(cards, now))).toEqual(["soon", "later"]);
    expect(further(many(40), now)).toHaveLength(10);
    expect([1, 5, 7, 20].map(minutesFor)).toEqual([1, 2, 3, 8]);
  });
});

describe("a sitting", () => {
  it("asks a forgotten card once more at the end, and only once", () => {
    let s = begin(many(3), {}, now);
    s = answer(s, "again");
    expect(s.row).toEqual(["c1", "c2", "c0"]);
    s = answer(answer(s, "good"), "easy");
    expect(s.row).toEqual(["c0"]);
    expect(tally(s)).toMatchObject({ asked: 3, right: 2 });
    s = answer(s, "again");
    expect(s.row).toEqual([]);
    // What counts is the first answer, not the second.
    expect(tally(s)).toEqual({ asked: 3, right: 2, at: 4, of: 3 });
    expect(s.ms).toBe(20_000);
  });

  it("counts the cards as they come", () => {
    let s = begin(many(7), {}, now);
    expect(tally(s)).toMatchObject({ at: 1, of: 7 });
    s = answer(answer(s, "again"), "good");
    expect(tally(s)).toMatchObject({ at: 3, of: 7 });
  });

  it("lets go of a card that is put off, which then stays due", () => {
    const s = putOff(begin(many(3), {}, now));
    expect(s.row).toEqual(["c1", "c2"]);
    expect(s.cards.c0).toMatchObject({ reviews: 0, due: now - 3 * HOUR });
    expect(tally(s)).toEqual({ asked: 0, right: 0, at: 1, of: 2 });
    expect(putOff(begin(many(1), {}, now)).row).toEqual([]);
  });

  it("goes on without a card that was removed somewhere else, with nothing to undo", () => {
    const s = vanished({ ...answer(begin(many(3), {}, now), "good"), shown: true, tried: ["x"] });
    expect(s).toMatchObject({ row: ["c2"], shown: false, tried: [], steps: [{ id: "c0" }] });
    expect(s.steps).toHaveLength(1);
  });

  it("is recorded with its time and what was remembered, and with the item when there is only one", () => {
    const s = answer(answer(begin(many(3, () => ({ docId: "d1" })), {}, now - 60_000), "again"), "good");
    expect(sessionOf(s, now)).toEqual({ id: s.id, kind: "recall", docId: "d1", start: now - 60_000, end: now, ms: 10_000, asked: 2, right: 1 });
    expect(sessionOf(begin([card("a", { docId: "d1" }), card("b")], {}, now), now).docId).toBe("");
    expect(sessionOf(begin([card("a")], {}, now), now).docId).toBe("");
  });

  it("takes back an answer, a second round, a skip and a removal, one after the other", () => {
    const start = begin(many(3), {}, now);
    const one = answer(start, "again"), two = putOff(one), three = takenOut(two), four = answer({ ...three, shown: true, tried: ["x"] }, "good");
    expect(four.row).toEqual([]);
    let u = undone(four)!;
    expect(u.step).toMatchObject({ did: "grade", id: "c0", moved: false });
    expect(u.sitting).toMatchObject({ row: ["c0"], twice: ["c0"], shown: false, tried: [] });
    u = undone(u.sitting)!;
    expect(u.step).toMatchObject({ did: "remove", id: "c2" });
    expect(u.sitting.row).toEqual(two.row);
    u = undone(u.sitting)!;
    expect(u.sitting).toMatchObject({ row: one.row, twice: ["c0"] });
    u = undone(u.sitting)!;
    expect(u.sitting).toMatchObject({ row: start.row, twice: [], steps: [], cards: start.cards });
    expect(undone(u.sitting)).toBeNull();
  });

  it("keeps new words on a card through an Undo of its answer", () => {
    let s = answer(begin(many(2), {}, now), "again");
    s = answer(s, "good");
    s = changed({ ...s, tried: ["old"] }, { ...cardNow(s)!, front: "Better words" });
    expect(cardNow(s)!.front).toBe("Better words");
    const back = undone(undone(s)!.sitting)!;
    expect(back.step.before).toMatchObject({ front: "Better words", reviews: 0 });
  });
});

describe("leaving and coming back", () => {
  const cards = many(4);
  const left = () => { const s = { ...answer(begin(cards, {}, now), "good"), shown: true, tried: ["half"] }; keepSitting(s); return s; };

  it("goes on with the same card, its answer still showing", () => {
    const s = left();
    expect(keptSitting(Object.values(s.cards), {}, now + HOUR)).toMatchObject({ id: s.id, row: ["c1", "c2", "c3"], shown: true, tried: ["half"], steps: [{ id: "c0" }] });
  });

  it("knows the cards again after a reload, from this tab’s storage", async () => {
    left();
    const stored = sessionStorage.getItem("reader:practice-sitting")!;
    keepSitting(null);
    expect(keptSitting(cards, {}, now)).toBeNull();
    sessionStorage.setItem("reader:practice-sitting", stored);
    expect(keptSitting(cards, {}, now)!.row).toEqual(["c1", "c2", "c3"]);
    for (const bad of ["{", "[]", '{"row":["c1"]}']) { sessionStorage.setItem("reader:practice-sitting", bad); expect(keptSitting(cards, {}, now)).toBeNull(); }
  });

  it("uses the cards as they are now, without those removed, paused or answered in the reader meanwhile", () => {
    left();
    const live = [cards[0], nextReview(cards[1], "good", now), { ...cards[2], front: "Edited" }, { ...cards[3], suspended: true }];
    const s = keptSitting(live, {}, now)!;
    expect(s).toMatchObject({ row: ["c2"], shown: false, tried: [] });
    expect(cardNow(s)!.front).toBe("Edited");
    expect(keptSitting([], {}, now)).toBeNull();
  });

  it("lets go of it on another day, for other cards, and once it is finished", () => {
    left();
    expect(keptSitting(cards, {}, now + DAY)).toBeNull();
    expect(keptSitting(cards, { docId: "d1" }, now)).toBeNull();
    expect(keptSitting(cards, {}, now)).not.toBeNull();
    keepSitting({ ...begin(cards, {}, now), row: [] });
    expect(keptSitting(cards, {}, now)).toBeNull();
  });
});
