// @vitest-environment jsdom
// Pages that go away: a tab that is closed before the database has written, and one that is loaded again.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as study from "../../lib/study";
import { db } from "../../lib/db";
import { bringBack } from "./leaving";
import { add, freshSeen, rowsOf, save, stayWith, type Seen, type Stay } from "./record";
import { startRun } from "./run";

const NOW = new Date(2026, 5, 20, 20, 0).getTime();
let docs = 0, seen: Seen;
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); seen = freshSeen(null); });
afterEach(async () => { vi.restoreAllMocks(); await db().sessions.clear(); });
/** Reads until so many seconds have gone by since the visit began. */
const read = (stay: Stay, seconds: number, start = NOW) => add(stay, seen, {
  now: start + seconds * 1000, read: { ms: seconds * 1000, words: seconds * 3 }, heard: { ms: 0, words: 0 }, at: seconds * 15, top: 0, pending: 0, doing: "read", modes: ["spotlight"], mood: "tired",
});
/** The page is closed: what the database was asked just now never happens. */
const closing = () => vi.spyOn(study, "saveSession").mockReturnValue(new Promise(() => {}));
const stored = () => study.listSessions();

describe("closing a page", () => {
  it("doesn’t lose the last seconds: they are saved the next time the reader is opened", async () => {
    const stay = stayWith(`doc-${++docs}`, NOW);
    read(stay, 20); await save(stay);
    read(stay, 33);
    const gone = closing(); void save(stay);
    expect((await stored())[0].ms).toBe(20_000);
    gone.mockRestore();
    await bringBack();
    expect(await stored()).toMatchObject([{ id: rowsOf(stay)[0].id, ms: 33_000, words: 99, mood: "tired", modes: ["spotlight"] }]);
    // Once is enough.
    const again = vi.spyOn(study, "saveSession");
    await bringBack();
    expect(again).not.toHaveBeenCalled();
  });
  it("keeps what several pages left behind", async () => {
    const gone = closing(), stays = [1, 2].map(() => stayWith(`doc-${++docs}`, NOW));
    for (const stay of stays) { seen = freshSeen(null); read(stay, 30); void save(stay); }
    gone.mockRestore();
    expect(await stored()).toEqual([]);
    await bringBack();
    expect((await stored()).map((s) => s.docId).sort()).toEqual(stays.map((s) => s.docId).sort());
  });
  it("never puts an older row over a newer one, or brings back what was removed", async () => {
    const stay = stayWith(`doc-${++docs}`, NOW);
    read(stay, 20); await save(stay);
    read(stay, 30);
    const gone = closing(); void save(stay); gone.mockRestore();
    const [row] = await stored();
    await study.saveSession({ id: row.id, end: NOW + 60_000, ms: 60_000 });
    await bringBack();
    expect((await stored())[0].ms).toBe(60_000);
    read(stay, 90);
    const closed = closing(); void save(stay); closed.mockRestore();
    await study.removeSession(row.id);
    await bringBack();
    expect(await stored()).toEqual([]);
  });
  it("does without when the browser keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    const stay = stayWith(`doc-${++docs}`, NOW);
    read(stay, 20); await save(stay); await bringBack();
    expect((await stored())[0].ms).toBe(20_000);
  });
});

describe("loading the tab again", () => {
  /** The same tab with a new page: nothing is left of the old one but what the browser kept. */
  const reload = async () => { vi.resetModules(); return (await import("./record")).stayWith; };
  it("goes on with the visit and its short session, in the same row", async () => {
    const docId = `doc-${++docs}`, stay = stayWith(docId, NOW);
    stay.run = startRun(10, { from: 0, words: 0, now: NOW }); stay.run.spent = 33_000;
    read(stay, 33); await save(stay);
    const same = (await reload())(docId, NOW + 10 * 60_000);
    expect(same).not.toBe(stay);
    expect(same).toEqual(stay);
    seen = freshSeen(same);
    read(same, 20, NOW + 10 * 60_000); await save(same);
    expect(await stored()).toMatchObject([{ id: rowsOf(stay)[0].id, ms: 53_000 }]);
  });
  it("begins a new visit after half an hour, or with something else", async () => {
    const docId = `doc-${++docs}`, stay = stayWith(docId, NOW);
    read(stay, 33); await save(stay);
    const later = (await reload())(docId, NOW + 40 * 60_000);
    expect(later).toMatchObject({ parts: {}, before: NOW + 33_000 });
    expect((await reload())(`doc-${++docs}`, NOW + 60_000)).toMatchObject({ parts: {}, before: 0 });
  });
  it("doesn’t trip over a visit written down by another version", async () => {
    const docId = `doc-${++docs}`;
    for (const odd of ["nonsense", "[]", '{"shape":99,"stay":{"docId":"' + docId + '"}}']) {
      sessionStorage.setItem("reader:visit", odd);
      expect((await reload())(docId, NOW)).toMatchObject({ parts: {}, before: 0 });
    }
  });
});
