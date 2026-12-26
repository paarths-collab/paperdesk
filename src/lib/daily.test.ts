import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { dailyCount, markShown, pickDaily, showLess, todaysPick, type Past } from "./daily";
import { dayStart, daysLater } from "./recall";
import { getSettings, mergeSettings, removeDoc, setSettings, shareOwnDaily } from "./repo";
import type { Doc, Highlight } from "./types";

const DAY = 86_400_000;
const NOW = new Date(2026, 10, 20, 9, 30).getTime();
const NOTHING: Past = { last: new Map(), less: new Set() };
const hl = (id: string, over: Partial<Highlight> = {}): Highlight => ({ id, docId: `d${Number(id.slice(1)) % 7}`, start: 0, end: 20, text: `A passage worth keeping ${id}`, prefix: "", suffix: "", color: "yellow", note: "", created: NOW - 30 * DAY, updatedAt: 1, deleted: false, section: "", ...over });
const many = (n: number, over: (i: number) => Partial<Highlight> = () => ({})) => Array.from({ length: n }, (_, i) => hl(`h${i}`, over(i)));

beforeEach(async () => { await Promise.all(db().tables.map((t) => t.clear())); });

describe("choosing the day's passages", () => {
  it("is the same whatever order the highlights come in, and another day another choice", () => {
    const all = many(200);
    const a = pickDaily(all, NOTHING, undefined, NOW, 5);
    expect(a).toHaveLength(5);
    expect(pickDaily([...all].reverse(), NOTHING, undefined, NOW + 5 * 3_600_000, 5)).toEqual(a);
    expect(pickDaily(all, NOTHING, undefined, daysLater(NOW, 1) + 9 * 3_600_000, 5)).not.toEqual(a);
  });

  it("spreads over items, and takes more from one only when there is nothing else", () => {
    const picked = pickDaily(many(70), NOTHING, undefined, NOW, 5);
    expect(new Set(picked.map((id) => Number(id.slice(1)) % 7)).size).toBe(5);
    const one = many(9, () => ({ docId: "only" }));
    expect(pickDaily(one, NOTHING, undefined, NOW, 5)).toHaveLength(5);
  });

  it("shows nothing again within a week, and never shown ones first", () => {
    const all = many(60), last = new Map<string, number>(), shown: string[] = [];
    for (let day = 0; day < 7; day++) {
      const at = daysLater(NOW, day) + 8 * 3_600_000, ids = pickDaily(all, { last, less: new Set() }, undefined, at, 5);
      expect(ids.filter((id) => shown.includes(id))).toEqual([]);
      for (const id of ids) { last.set(id, dayStart(at)); shown.push(id); }
    }
    expect(new Set(shown).size).toBe(35);
  });

  it("with only a few highlights shows them once and then waits", () => {
    const all = many(3), first = pickDaily(all, NOTHING, undefined, NOW, 5);
    expect(first).toHaveLength(3);
    const last = new Map(first.map((id) => [id, dayStart(NOW)]));
    expect(pickDaily(all, { last, less: new Set() }, undefined, daysLater(NOW, 3) + 1, 5)).toEqual([]);
    expect(pickDaily(all, { last, less: new Set() }, undefined, daysLater(NOW, 7) + 1, 5)).toHaveLength(3);
    expect(pickDaily([], NOTHING, undefined, NOW, 5)).toEqual([]);
    expect(pickDaily(all, NOTHING, undefined, NOW, 0)).toEqual([]);
  });

  it("leaves out what was marked today and stray words, unless the word is one to learn", () => {
    const all = [hl("h1", { created: NOW - 3_600_000 }), hl("h2", { text: "the" }), hl("h3", { text: "salience", color: "mint" })];
    expect(pickDaily(all, NOTHING, { mint: { does: "word", label: "" } }, NOW, 5)).toEqual(["h3"]);
  });

  it("favours what is important or an idea, and older passages", () => {
    const all = many(400, (i) => (i < 100 ? { color: "coral" } : {}));
    let coral = 0;
    for (let day = 0; day < 40; day++) coral += pickDaily(all, NOTHING, { coral: { does: "important", label: "" } }, daysLater(NOW, day) + 1, 5).filter((id) => Number(id.slice(1)) < 100).length;
    expect(coral).toBeGreaterThan(200 * 0.3); // a quarter of them, so a quarter would be chance
    const aged = many(400, (i) => ({ created: NOW - (i < 200 ? 360 : 2) * DAY }));
    let old = 0;
    for (let day = 0; day < 40; day++) old += pickDaily(aged, NOTHING, undefined, daysLater(NOW, day) + 1, 5).filter((id) => Number(id.slice(1)) < 200).length;
    expect(old).toBeGreaterThan(140);
  });
});

describe("what is remembered", () => {
  const item = (id: string) => ({ id, title: id, deleted: false, updatedAt: 1, html: "", text: "", tags: [], userSet: {} }) as unknown as Doc;
  async function fill(n: number) {
    await db().docs.bulkAdd(Array.from({ length: 7 }, (_, i) => item(`d${i}`)));
    await db().highlights.bulkAdd(many(n));
  }

  it("keeps the day once a passage is shown, so another device shows the same ones", async () => {
    await fill(40);
    const first = await todaysPick(NOW);
    expect(first.list).toHaveLength(5);
    expect(await db().kept.count()).toBe(0); // looking writes nothing
    const ids = first.list.map((h) => h.id);
    await markShown(first.day, ids, ids[0]);
    await markShown(first.day, ids, ids[1]);
    // Another highlight arrives by sync: the day does not change.
    await db().highlights.add(hl("h999", { color: "coral", created: NOW - 800 * DAY, docId: "d0" }));
    const again = await todaysPick(NOW + 3_600_000);
    expect(again.list.map((h) => h.id)).toEqual(ids);
    expect([...again.seen]).toEqual(ids.slice(0, 2));
    expect(await db().kept.count()).toBe(1);
  });

  it("replaces passages that were removed, and none come from a removed item", async () => {
    await fill(40);
    const first = await todaysPick(NOW), ids = first.list.map((h) => h.id);
    await markShown(first.day, ids, ids[0]);
    await db().highlights.update(ids[1], { deleted: true });
    await removeDoc(first.list[2].docId);
    const again = await todaysPick(NOW);
    expect(again.list).toHaveLength(5);
    expect(again.list.map((h) => h.id)).not.toContain(ids[1]);
    expect(again.list.map((h) => h.docId)).not.toContain(first.list[2].docId);
  });

  it("remembers which to show less often, and lets that be taken back", async () => {
    await fill(10);
    await showLess("h1", true);
    await showLess("h2", true);
    await showLess("h1", false);
    expect([...(await todaysPick(NOW)).less]).toEqual(["h2"]);
    expect(await db().kept.count()).toBe(1);
  });

  it("is five a day unless settings say otherwise", () => {
    expect(dailyCount({})).toBe(5);
    expect(dailyCount({ daily: 0 })).toBe(0);
    expect(dailyCount({ daily: 10 })).toBe(10);
  });
});

describe("the two settings", () => {
  it("are kept, and nonsense from a file or another device is not", async () => {
    await setSettings({ atOnce: true, daily: 3 });
    expect(await getSettings()).toMatchObject({ atOnce: true, daily: 3 });
    const base = await getSettings();
    expect(mergeSettings(base, { atOnce: "yes", daily: 500 })).toMatchObject({ atOnce: true, daily: 3 });
    expect(mergeSettings(base, { daily: 0 }).daily).toBe(0);
  });
});

describe("the number a day, on every device", () => {
  const shared = () => db().kept.get("library:settings:daily");
  const own = async (daily?: number) => { await db().settings.put({ ...(await getSettings()), daily, key: "me" } as never); };

  it("goes with the library once chosen", async () => {
    await setSettings({ daily: 0 });
    expect(await shared()).toMatchObject({ data: 0, kind: "settings" });
    expect(await db().outbox.get("kept:library:settings:daily")).toBeTruthy();
    expect((await getSettings()).daily).toBe(0);
  });

  it("takes over a number chosen before, without writing over one that is already there", async () => {
    await own(3);
    expect((await getSettings()).daily).toBe(3);
    await shareOwnDaily(db());
    expect(await shared()).toMatchObject({ data: 3, updatedAt: 1 });
    await setSettings({ daily: 10 });
    await own(3);
    await shareOwnDaily(db());
    expect((await getSettings()).daily).toBe(10);
  });

  it("says nothing for a device that never chose", async () => {
    await setSettings({ atOnce: true });
    await shareOwnDaily(db());
    expect(await shared()).toBeUndefined();
  });
});
