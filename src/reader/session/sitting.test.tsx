// @vitest-environment jsdom
// Sittings with the real reader engine and the real database, and a clock that can be moved on.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { moodOf } from "../../lib/presets";
import { addCards, listSessions, saveSession } from "../../lib/study";
import type { Session } from "../../lib/types";
import type { CommandArg } from "../../lib/commands";
import { useCommand, useReader } from "../reader";
import { Full, Sheet } from "../sheet";
import { showPart, type ShowOptions, type Shown } from "../test-reader";
import { unitsOf } from "../units";
import { Sitting } from "./Sitting";
import { takeTurns } from "./turn";

const MIN = 60_000, HOUR = 60 * MIN, EVENING = new Date(2026, 5, 20, 20, 0).getTime();
const say = (n: number, s = "A few words that say very little today. ") => s.repeat(n).trim();
/** Three sections of 1,200, 480 and 960 words. The paragraphs are long, so that the end of one isn't always near. */
const LONG = `<p>${say(10)}</p><p>${say(80)}</p><p>${say(60)}</p><h2>What helps</h2><p>${say(60)}</p><h2>After that</h2><p>${say(60)}</p><p>${say(60)}</p>`;

let s: Shown, docs = 0;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  // Time also moves on by itself, so the database and React get on with their work.
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"], shouldAdvanceTime: true, now: EVENING });
});
afterEach(async () => {
  await s.close();
  for (const t of ["sessions", "positions", "cards"] as const) await db()[t].clear();
  vi.useRealTimers();
});

const open = async (o: ShowOptions = {}, more: React.ReactNode = null) => { s = await showPart(<><Sitting />{more}</>, { html: LONG, ...o, doc: { id: `item-${++docs}`, ...o.doc } }); return s; };
/** The same item again, in the other look or later on. */
const again = async (o: ShowOptions = {}, more: React.ReactNode = null) => { await s.close(); docs--; return open(o, more); };
/** Reads (or listens) on for a while. A key now and then shows that someone is there. */
const pass = (seconds: number) => s.act(() => {
  for (let i = 0; i < seconds; i++) { if (i % 30 === 0) window.dispatchEvent(new Event("keydown")); vi.advanceTimersByTime(1000); }
});
/** Reads on until something happens. */
const until = async (happened: () => boolean, most: number) => { for (let i = 0; i < most && !happened(); i++) await pass(1); };
/** Puts it down: time goes by and nothing happens. */
const away = (ms: number) => s.act(() => { vi.advanceTimersByTime(ms); });
/** Closes the laptop: nothing ticks, and then it is later. */
const asleep = (ms: number) => s.act(() => { vi.setSystemTime(Date.now() + ms); });
/** Knows exactly what is being read, as a guide would. */
function guide(at = 0) { const place = { at }; s.r.attention!.follow(() => place.at); return place; }
const rows = async (): Promise<Session[]> => (await listSessions()).filter((x) => x.docId === s.r.doc.id);
const page = () => document.body.textContent!.replace(/\s+/g, " ");
const offers = () => s.r.offers.map((o) => o.text);
const pill = () => document.querySelector(".sn-left")?.textContent ?? null;
const at = (words: string, from = 0) => s.api.text().indexOf(words, from);
/** Was the page put somewhere at once, rather than gliding there? */
const jumped = () => vi.mocked(window.scrollTo).mock.calls.some((c) => typeof (c as unknown[])[0] === "number");
const seen = (state: "hidden" | "visible") => s.act(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state }); document.dispatchEvent(new Event("visibilitychange")); });

describe("the record of a visit", () => {
  it("has a row for reading and one for listening, with what belongs to each", async () => {
    await open({ settings: { modes: { ...(await import("../../lib/reading")).DEFAULT_MODES, guide: "sentence", spotlight: true } }, preset: moodOf("studying")!.preset });
    const place = guide(at("A few"));
    await pass(20); place.at = 400; await pass(20);
    await s.act(() => s.api.narrator.play());
    await pass(60);
    await s.act(() => s.api.narrator.pause());
    await s.close();
    const all = await rows(), [read, listen] = ["read", "listen"].map((k) => all.find((x) => x.kind === k)!);
    expect(all).toHaveLength(2);
    expect(read.ms).toBeGreaterThan(38_000); expect(read.ms).toBeLessThan(43_000);
    expect(listen.ms).toBeGreaterThan(58_000); expect(listen.ms).toBeLessThan(63_000);
    expect(read).toMatchObject({ from: 0, to: 400, mood: "studying", goalMinutes: 0, understood: 0 });
    expect(read.words).toBe(s.api.text().slice(0, 400).trim().split(/\s+/).length);
    expect(listen.words).toBeGreaterThan(150);
    expect(listen.start).toBeGreaterThanOrEqual(read.start + 38_000);
    expect(listen.end).toBeGreaterThan(listen.start + 55_000);
    expect(read.start).toBeGreaterThanOrEqual(EVENING);
  });

  it("isn’t kept for a quick look", async () => {
    await open();
    await pass(12);
    await s.close();
    expect(await rows()).toEqual([]);
  });

  it("is saved while reading, when the tab is hidden, when the page goes, and on closing: always the same row", async () => {
    await open();
    await pass(19);
    expect(await rows()).toHaveLength(0);
    await pass(3);
    const [first] = await rows();
    expect(first.ms).toBeGreaterThan(15_000);
    await pass(10);
    expect((await rows())[0].ms).toBe(first.ms);
    await seen("hidden");
    const [second] = await rows();
    expect(second.ms).toBeGreaterThan(first.ms + 8000);
    await seen("visible");
    await pass(5);
    await s.act(() => window.dispatchEvent(new Event("pagehide")));
    const [third] = await rows();
    expect(third.ms).toBeGreaterThan(second.ms + 3000);
    await pass(5);
    await s.close();
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0].ms).toBeGreaterThan(third.ms + 3000);
    expect(new Set([first.id, second.id, third.id, all[0].id]).size).toBe(1);
  });

  it("isn’t written again when nothing changed", async () => {
    await open();
    await pass(41);
    const [{ updatedAt }] = await rows();
    await away(5 * MIN);
    const [after] = await rows();
    // It ends a minute and a half after the last sign of life, however long the page stays open.
    expect(after.ms).toBeLessThan(41_000 + 90_000);
    expect(after.updatedAt).toBeGreaterThan(updatedAt);
    await away(5 * MIN);
    expect((await rows())[0].updatedAt).toBe(after.updatedAt);
  });

  it("goes on with the same rows when the look changes, and counts nothing twice", async () => {
    await open({ look: "studio", size: "wide" });
    let place = guide(0);
    await pass(20); place.at = 400; await pass(20);
    const words = (await rows())[0].words;
    await again({ look: "pocket" });
    place = guide(400);
    await pass(30); place.at = 800; await pass(2);
    await again({ look: "studio", size: "wide" });
    await pass(20);
    await s.close();
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0].ms).toBeGreaterThan(88_000); expect(all[0].ms).toBeLessThan(96_000);
    expect(all[0].words).toBeGreaterThanOrEqual(words);
  });

  it("is a new one after half an hour without reading", async () => {
    await open();
    await pass(60);
    await away(29 * MIN);
    await pass(30);
    expect(await rows()).toHaveLength(1);
    await away(33 * MIN);
    await pass(40);
    await s.close();
    const all = await rows();
    expect(all).toHaveLength(2);
    expect(all[1].start - all[0].end).toBeGreaterThan(30 * MIN);
    expect(all[1].ms).toBeLessThan(45_000);
    // Opened again within half an hour: still the second visit.
    await open({ doc: { id: s.r.doc.id } });
    await pass(20);
    await s.close();
    expect(await rows()).toHaveLength(2);
  });

  it("keeps the answers once, on the longest row", async () => {
    await open();
    await pass(20);
    await s.act(() => { s.r.emit("answered", { right: true }); s.r.emit("answered", { right: false }); s.r.emit("understood", { level: 4 }); });
    expect(await rows()).toMatchObject([{ kind: "read", asked: 2, right: 1, understood: 4 }]);
    await s.act(() => s.api.narrator.play());
    await pass(60);
    await s.close();
    const all = await rows();
    expect(all.find((x) => x.kind === "listen")).toMatchObject({ asked: 2, right: 1, understood: 4 });
    expect(all.find((x) => x.kind === "read")).toMatchObject({ asked: 0, right: 0, understood: 0 });
  });

  it("keeps their own answer to how much they followed, whatever is worked out afterwards", async () => {
    await open();
    await pass(20);
    await s.act(() => { s.r.emit("understood", { level: 2 }); s.r.emit("understood", { level: 4, own: true }); s.r.emit("understood", { level: 1 }); });
    expect(await rows()).toMatchObject([{ understood: 4 }]);
  });

  it("keeps time on questions apart, so it doesn’t slow down the reading speed", async () => {
    await open({}, <Full id="check" title="Questions">…</Full>);
    const place = guide(0);
    await pass(30); place.at = 600; await pass(1);
    await s.act(() => s.r.setSheet("check"));
    await pass(60);
    await s.act(() => s.r.setSheet(null));
    await pass(5);
    await s.close();
    const all = await rows();
    expect(all.map((x) => x.kind).sort()).toEqual(["read", "recall"]);
    expect(all.find((x) => x.kind === "recall")!.ms).toBeGreaterThan(57_000);
    expect(all.find((x) => x.kind === "read")!.ms).toBeLessThan(40_000);
  });

  it("leaves out the time someone thinks about how long they have, or about how it went", async () => {
    await open();
    const place = guide(at("A few"));
    await pass(20);
    await s.run("session");
    await pass(40);
    await s.press(/^5 minutes/);
    place.at = 200; await pass(20);
    await s.press(/^Short session/);
    await s.press("End now");
    await pass(60);
    await s.press("Most of it");
    await s.press("Done");
    place.at = 400; await pass(20);
    await s.close();
    const [row] = await rows();
    expect(row.ms).toBeGreaterThan(56_000); expect(row.ms).toBeLessThan(66_000);
    expect(row.words).toBe(s.api.text().slice(0, 400).trim().split(/\s+/).length);
    expect(row).toMatchObject({ to: 400, understood: 4 });
  });

  it("still counts what is heard meanwhile", async () => {
    await open();
    await s.act(() => s.api.narrator.play());
    await pass(20);
    await s.run("session");
    await pass(20);
    await s.press("Close");
    await s.close();
    const [row] = await rows();
    expect(row.kind).toBe("listen");
    expect(row.ms).toBeGreaterThan(37_000);
  });

  it("takes back only what was read, when someone skips on after a pause at the card or at the questions", async () => {
    await open({}, <Full id="check" title="Questions">…</Full>);
    const place = guide(0);
    await pass(30); place.at = 600; await pass(5);
    await s.run("session");
    await pass(60);
    await s.press("Close");
    // On to another part of the text at once: the last few seconds weren't reading, but the half minute before was.
    place.at = 9000; await pass(3);
    await s.act(() => window.dispatchEvent(new Event("pagehide")));
    const first = (await rows()).find((x) => x.kind === "read")!;
    expect(first.ms).toBeGreaterThan(29_000); expect(first.ms).toBeLessThan(36_000);
    place.at = 600; await pass(3);
    await pass(30); place.at = 1000; await pass(5);
    await s.act(() => s.r.setSheet("check"));
    await pass(60);
    await s.act(() => s.r.setSheet(null));
    place.at = 9400; await pass(3);
    await s.close();
    const all = await rows();
    expect(all.find((x) => x.kind === "read")!.ms).toBeGreaterThan(first.ms + 28_000);
    expect(all.find((x) => x.kind === "recall")!.ms).toBeGreaterThan(57_000);
  });

  it("only counts in the window that was touched last", async () => {
    await open();
    await pass(30);
    const there = new EventTarget(), other = takeTurns(s.r.doc.id, there as Window);
    // The other window is read for a minute; the voice (or the last touch) would go on counting here.
    for (let i = 0; i < 12; i++) await s.act(() => { vi.advanceTimersByTime(1000); there.dispatchEvent(new Event("wheel")); other.take(); });
    const here = (await rows())[0]?.ms ?? 0;
    for (let i = 0; i < 12; i++) await s.act(() => { vi.advanceTimersByTime(1000); there.dispatchEvent(new Event("wheel")); other.take(); });
    other.stop();
    await s.close();
    expect((await rows())[0].ms - here).toBeLessThan(5000);
  });

  it("works for Hindi, for one paragraph, and for nothing to read", async () => {
    await open({ html: "<div lang='hi'><p>ध्यान एक रोशनी की तरह है। वह छोटी जगह को उजला करती है।</p></div>" });
    await s.run("session", { minutes: 2 });
    await pass(20);
    await s.close();
    expect(await rows()).toHaveLength(1);
    await open({ html: "" });
    await s.run("session");
    expect(page()).toContain("How long have you got?");
    expect(page()).not.toContain("To the end");
    await s.press(/^2 minutes/);
    await pass(5);
    expect(offers()).toEqual(["You’ve reached the end."]);
    await s.press("Finish");
    expect(page()).toContain("Less than a minute");
    expect(page()).not.toContain("Next time you start at");
  });
});

describe("a short session", () => {
  it("starts from the sheet with the time someone has, and shows only minutes", async () => {
    await open();
    await s.run("session");
    expect(document.activeElement?.textContent).toBe("2 minutes");
    await s.press(/^5 minutes/);
    expect(s.r.sheet).toBeNull();
    expect(pill()).toBe("5 min left");
    guide(0);
    await pass(70);
    expect(pill()).toBe("4 min left");
    expect(page()).not.toMatch(/\d:\d\d/);
    expect((await rows())[0].goalMinutes).toBe(5);
  });

  it("waits while nobody reads, and while it is paused", async () => {
    await open();
    await s.run("session", { minutes: 5 });
    guide(0);
    await pass(61);
    await away(20 * MIN); // the last touch counts for a minute and a half
    expect(pill()).toBe("3 min left");
    await s.press(/^Short session/);
    await s.press("Pause");
    expect(pill()).toBe("Paused");
    await pass(120);
    await s.press(/^Short session: Paused/);
    await s.press("Go on");
    expect(pill()).toBe("3 min left");
    await s.press(/^Short session/);
    await s.press("5 more minutes");
    expect(pill()).toBe("8 min left");
    expect(document.querySelectorAll(".sn-pill button")).toHaveLength(1); // folded up again
  });

  it("keeps the bar open while the minutes go down, and gives the focus back when it folds", async () => {
    await open();
    await s.run("session", { minutes: 5 });
    guide(0);
    await s.press(/^Short session/);
    await pass(70);
    expect(pill()).toBe("4 min left");
    expect(s.button("End now")).not.toBeNull();
    s.button("Pause")!.focus();
    await s.press("Pause");
    expect(s.button("End now")).toBeNull();
    expect(document.activeElement).toBe(document.querySelector(".sn-left"));
    await s.press(/^Short session/);
    await s.act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(s.button("End now")).toBeNull();
    await s.press(/^Short session/);
    await s.act(() => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(s.button("End now")).toBeNull();
    expect(pill()).toBe("Paused");
  });

  it("offers to stop at the end of the paragraph, not when the time is up, and not over the page", async () => {
    await open();
    const place = guide(at("A few")), blocks = unitsOf(s.api).blocks;
    await s.run("session", { minutes: 2 });
    place.at = blocks[1].end - 200;
    await pass(121);
    expect(offers()).toEqual([]);
    expect(pill()).toBe("To the end of the paragraph");
    place.at = blocks[1].end - 20;
    await pass(3);
    expect(offers()).toEqual([]);
    place.at = blocks[2].start;
    await pass(1);
    expect(offers()).toEqual(["Two minutes. This is a good place to stop."]);
    expect(pill()).toBeNull(); // one bar at a time
    expect(document.querySelector("[role=dialog]")).toBeNull();
    await s.press("A bit more");
    expect(offers()).toEqual([]);
    expect(pill()).toBe("2 min left");
    await s.close();
    expect((await rows())[0].goalMinutes).toBe(4);
  });

  it("sums up at the end, asks one question, and says where the next time begins", async () => {
    await open({ highlights: [] });
    const place = guide(0), blocks = unitsOf(s.api).blocks;
    await pass(5);
    await s.run("session", { minutes: 2 });
    for (let i = 0; i < 12; i++) { place.at = i * 60; await pass(10); }
    await s.act(() => s.api.add({ start: 0, end: 5, text: "A few", prefix: "", suffix: "" }));
    place.at = blocks[3].start;
    await pass(2);
    expect(offers()).toEqual(["Two minutes. This is a good place to stop."]);
    await s.press("Stop here");
    const card = document.querySelector("[role=dialog]")!.textContent!;
    expect(card).toContain("That’s it for now");
    expect(card).toMatch(/2 minutes, about \d+ words, 1 highlight\./);
    expect(card).toContain("Next time you start at “What helps”");
    expect(window.scrollTo).toHaveBeenCalled();
    expect(jumped()).toBe(false);
    await s.press("Most of it");
    expect(s.button("Most of it")!.getAttribute("aria-pressed")).toBe("true");
    expect(page()).toContain("Well read.");
    expect((await rows())[0]).toMatchObject({ understood: 4, goalMinutes: 2 });
    await s.press("Done");
    expect(s.r.sheet).toBeNull();
    expect(pill()).toBeNull();
    // The visit goes on with the same row, and the sheet begins anew.
    await pass(30);
    await s.run("session");
    expect(page()).toContain("How long have you got?");
    expect(await rows()).toHaveLength(1);
  });

  it("helps when hardly anything stayed: one sentence at a time from where it was still clear", async () => {
    const asked: CommandArg[] = [];
    function Sentence() { const r = useReader(); useCommand("sentence", (arg) => { asked.push(arg); r.setSheet("sentence"); }); return null; }
    await open({}, <Sentence />);
    const place = guide(at("A few")), blocks = unitsOf(s.api).blocks;
    await s.run("session", { minutes: 5 });
    // Read steadily up to here…
    for (let i = 0; i < 6; i++) { place.at += 120; await pass(12); }
    const steady = place.at;
    // … then skipped on.
    place.at = blocks[5].start + 10;
    await pass(5);
    await s.press(/^Short session/);
    await s.press("End now");
    await s.press("Hardly any");
    expect(page()).toContain("That’s fine. Shall we go through it again, more simply?");
    await s.press("One sentence at a time");
    expect(asked).toEqual([{ offset: blocks.find((b) => b.end > steady)!.start }]);
    expect(s.r.window).toBe("sentence");
    expect((await rows())[0].understood).toBe(1);
  });

  it("goes to the questions, and says so when they can’t be opened", async () => {
    const asked: CommandArg[] = [];
    let there = true;
    function Questions() { const r = useReader(); useCommand("check", (arg) => { if (!there) return false; asked.push(arg); r.setSheet("check"); }); return null; }
    await open({}, <Questions />);
    await pass(130);
    await s.run("session");
    await s.press("That’s enough for now");
    expect(page()).toMatch(/2 minutes, about/);
    await s.press("About half");
    expect(page()).toContain("That’s a good part of it. A few questions help the rest stay.");
    there = false;
    await s.press("Check what you remember");
    expect(s.toasts.map((t) => t.msg)).toEqual(["That can’t be opened for this item."]);
    expect(s.r.sheet).toBe("session");
    there = true;
    await s.press("Check what you remember");
    expect(asked).toHaveLength(1);
    expect(s.r.window).toBe("check");
  });

  it("speaks only of help that is there", async () => {
    await open();
    await pass(130);
    await s.run("session");
    await s.press("That’s enough for now");
    expect(s.button("Check what you remember")).toBeFalsy();
    await s.press("Hardly any");
    expect(page()).toContain("That’s fine. You can always read it again.");
    expect(s.button("One sentence at a time")).toBeFalsy();
    await s.press("About half");
    expect(page()).not.toContain("questions");
    expect((await rows())[0].understood).toBe(3);
    await s.press("Done");
    expect(s.r.sheet).toBeNull();
  });

  it("goes to the end of the section, whatever the clock says", async () => {
    await open();
    const place = guide(at("What helps") + 12), after = at("After that");
    await s.run("session");
    expect(page()).toMatch(/To the end of this section“What helps”, about 2 minutes/);
    await s.press(/^To the end of this section/);
    expect(pill()).toBe("About 2 min left");
    for (let i = 0; i < 9; i++) { place.at += 60; await pass(20); }
    expect(offers()).toEqual([]);
    place.at = after;
    await pass(1);
    expect(offers()).toEqual(["That’s the end of this section. A good place to stop."]);
  });

  it("ends at the end of the text", async () => {
    const done: CommandArg[] = [];
    function Finish() { useCommand("done", (arg) => { done.push(arg); }); return null; }
    await open({}, <Finish />);
    const place = guide(at("After that"));
    await s.run("session", { minutes: 25 });
    await pass(20);
    place.at = s.api.text().length;
    await pass(1);
    expect(offers()).toEqual(["You’ve reached the end."]);
    expect(s.button("A bit more")).toBeNull();
    await s.press("Finish");
    expect(page()).toContain("You’ve reached the end");
    expect(page()).not.toContain("Next time you start at");
    await s.press("Mark as finished");
    expect(done).toHaveLength(1);
    expect(s.r.sheet).toBeNull();
  });

  it("lets someone read on: once they do, the offer goes and isn’t made again", async () => {
    await open({ html: `<p>${say(3)}</p><h2>More</h2><p>${say(300)}</p>` });
    const place = guide(at("More") + 5);
    await s.run("session", { minutes: 2 });
    await pass(122);
    expect(pill()).toBe("Nearly there"); // until the sentence is over
    place.at = at("More") + 400;
    await pass(5);
    expect(offers()).toEqual(["Two minutes. This is a good place to stop."]);
    // Nobody is there: it stays.
    await away(10 * MIN);
    expect(offers()).toHaveLength(1);
    const top = vi.spyOn(s.r.attention!, "here").mockReturnValue(900);
    await pass(50);
    expect(offers()).toEqual([]);
    expect(pill()).toBe("4 min done");
    await pass(300);
    expect(offers()).toEqual([]);
    top.mockRestore();
    await s.press(/^Short session/);
    expect(s.button("Pause")).toBeNull();
    await s.press("End now");
    expect(page()).toContain("That’s it for now");
  });

  it("goes on without a clock when the offer is waved away", async () => {
    await open();
    const place = guide(0);
    await s.run("session", { minutes: 2 });
    await pass(110); place.at = at("What helps"); await pass(2);
    await s.act(() => { const o = s.r.offers.find((x) => x.id === "stop")!; s.r.withdraw("stop"); o.onDismiss!(); });
    expect(offers()).toEqual([]);
    expect(pill()).toBeNull();
    await pass(200);
    expect(offers()).toEqual([]);
  });

  it("goes on after a change of look, and doesn’t start again because of the link that opened it", async () => {
    const start = { n: 1, preset: "busy" };
    await open({ start, look: "studio" });
    await s.run("session", { minutes: 5 });
    guide(0);
    await pass(130);
    expect(pill()).toBe("3 min left");
    await again({ start });
    await s.run("session", { minutes: 5 }); // the link is looked at again
    expect(pill()).toBe("3 min left");
    // Asked for later on, it does start.
    await away(6000);
    await s.run("session", { minutes: 5 });
    expect(pill()).toBe("5 min left");
  });

  it("makes its offer again after a change of look, but not after closing the item", async () => {
    await open();
    let place = guide(0);
    await s.run("session", { minutes: 2 });
    await pass(110); place.at = at("What helps"); await pass(2);
    expect(offers()).toHaveLength(1);
    await again({ look: "studio" });
    expect(offers()).toHaveLength(1);
    await s.close();
    vi.advanceTimersByTime(MIN);
    docs--; await open();
    place = guide(0);
    expect(offers()).toEqual([]);
    expect(pill()).toBeNull();
  });

  it("shows the offer inside a view that covers the page", async () => {
    await open({}, <Full id="sentence" title="One sentence at a time"><p>…</p></Full>);
    const place = guide(0);
    await s.run("session", { minutes: 2 });
    await s.act(() => s.r.setSheet("sentence"));
    await pass(112); place.at = at("What helps"); await pass(2);
    const card = document.querySelector(".rx-full .sn-stop")!;
    expect(card.textContent).toContain("good place to stop");
    await s.press("Stop here");
    expect(s.r.window).toBeNull();
    expect(page()).toContain("That’s it for now");
    expect(jumped()).toBe(true); // the page was left far behind, and shouldn't fly past now
    await s.close();
    // The view is named apart from marking the sentence on the page, so that the two can be told apart later.
    expect((await rows())[0].modes).toEqual(["sentence", "one-sentence"]);
  });

  it("says once that the end is reached: such a view has its own last card, and the page says it afterwards", async () => {
    await open({}, <Full id="sentence" title="One sentence at a time"><p>That’s the end.</p></Full>);
    const place = guide(0);
    await s.run("session", { minutes: 10 });
    await s.act(() => s.r.setSheet("sentence"));
    await pass(20); place.at = s.api.text().length; await pass(2);
    expect(offers()).toEqual(["You’ve reached the end."]);
    expect(document.querySelector(".rx-full .sn-stop")).toBeNull();
    await s.act(() => s.r.setSheet(null));
    await s.press("Finish");
    expect(page()).toContain("You’ve reached the end");
  });
});

describe("while listening", () => {
  it("lets the voice finish the sentence, stops it there, and starts it again for a bit more", async () => {
    await open();
    await s.act(() => s.api.narrator.play());
    await s.run("session", { minutes: 2 });
    await pass(118);
    expect(s.api.narrator.state().playing).toBe(true);
    await until(() => !s.api.narrator.state().playing, 200);
    expect(offers()).toEqual(["Two minutes. This is a good place to stop."]);
    const next = s.api.narrator.at()![0], text = s.api.text();
    expect(text.slice(0, next).trimEnd()).toMatch(/\.$/); // whole sentences were read
    await s.press("A bit more");
    expect(s.api.narrator.state().playing).toBe(true);
    // Nothing is skipped: the voice begins a few sentences back, as it does after every pause.
    expect(s.api.narrator.at()![0]).toBeLessThanOrEqual(next);
    expect(s.api.narrator.at()![0]).toBeGreaterThan(next - 250);
    await s.press(/^Short session/);
    await s.press("Pause");
    expect(s.api.narrator.state().playing).toBe(false);
    // Pressing Listen goes on with both.
    await s.act(() => s.api.narrator.play());
    expect(pill()).toBe("2 min left");
    await s.press(/^Short session/);
    await s.press("End now");
    expect(s.api.narrator.state().playing).toBe(false);
  });

  it("never stops a voice when no session was chosen", async () => {
    await open();
    await s.act(() => s.api.narrator.play());
    await pass(140);
    expect(s.api.narrator.state().playing).toBe(true);
    expect(offers()).toEqual([]);
  });

  it("ends the session when the voice has read everything", async () => {
    await open({ html: `<p>${say(6)}</p>` });
    await s.act(() => s.api.narrator.play());
    await s.run("session", { minutes: 10 });
    await pass(20);
    expect(offers()).toEqual(["You’ve reached the end."]);
  });
});

describe("coming back", () => {
  // Straight into the database: saving a place always gives it the time of now.
  const read = (ago: number, more = {}) => db().positions.put({ docId: `item-${docs + 1}`, offset: 300, snippet: "", progress: 0.4, updatedAt: EVENING - ago, ...more });
  const card = (due: number) => addCards([{ front: "What is it?", back: "A spotlight", docId: `item-${docs + 1}`, due }]);
  const asked: [string, CommandArg][] = [];
  function Others() {
    const r = useReader();
    useCommand("recap", (arg) => { asked.push(["recap", arg]); r.setSheet("recap"); });
    useCommand("check", (arg) => { asked.push(["check", arg]); r.setSheet("check"); });
    return <Sheet id="recap" title="The story so far">…</Sheet>;
  }
  beforeEach(() => { asked.length = 0; });

  it("offers a recap after more than a day, and the questions once that is closed", async () => {
    await read(26 * HOUR); await card(EVENING - HOUR);
    await open({}, <Others />);
    expect(offers()).toEqual(["Welcome back. Quick recap first?"]);
    await s.press("Recap");
    expect(offers()).toEqual([]);
    await s.press("Close");
    expect(offers()).toEqual(["1 question from last time, one minute."]);
    await s.press("Ask me");
    expect(asked).toEqual([["recap", {}], ["check", { text: "due" }]]);
  });

  it("asks nothing once today’s share of flashcards is answered", async () => {
    await read(26 * HOUR); await card(EVENING - HOUR);
    await addCards([{ front: "Q", back: "A", docId: "other", last: EVENING - HOUR, reviews: 1, due: EVENING + 26 * HOUR }]);
    await open({ settings: { recall: { plan: "fixed", questions: false, perDay: 1 } } }, <Others />);
    expect(offers()).toEqual(["Welcome back. Quick recap first?"]);
    await s.press("Not now");
    expect(offers()).toEqual([]);
  });

  it("goes on to the questions when the recap is waved away, but asks nothing more of someone who just reads", async () => {
    await read(26 * HOUR); await card(EVENING - HOUR);
    await open({}, <Others />);
    await s.press("Not now");
    expect(offers()).toEqual(["1 question from last time, one minute."]);
    await s.press("Not now");
    expect(offers()).toEqual([]);
    // Again, and this time it is simply left alone.
    await db().positions.clear();
    await read(26 * HOUR); await card(EVENING - HOUR);
    await s.close(); await open({}, <Others />);
    expect(offers()).toHaveLength(1);
    await away(45_000);
    expect(offers()).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("says nothing within a day, for something hardly begun, or on opening a certain passage", async () => {
    await read(5 * HOUR);
    await open({}, <Others />);
    expect(offers()).toEqual([]);
    await s.close(); await read(50 * HOUR, { progress: 0.02 });
    await open({}, <Others />);
    expect(offers()).toEqual([]);
    await s.close(); await read(50 * HOUR);
    history.replaceState(null, "", "#/read/x?at=40&x=words");
    await open({}, <Others />);
    history.replaceState(null, "", "#/");
    expect(offers()).toEqual([]);
    await s.close(); await read(50 * HOUR);
    await open({ start: { n: 1, do: "listen" } }, <Others />);
    expect(offers()).toEqual([]);
  });

  it("says it once in a visit, also when the look changes, and again when the tab was left open for days", async () => {
    await read(26 * HOUR);
    await open({ doc: { progress: 0.4 } }, <Others />);
    await s.press("Not now");
    await again({ look: "studio", doc: { progress: 0.4 } }, <Others />);
    expect(offers()).toEqual([]);
    await pass(60);
    await asleep(30 * HOUR);
    expect(offers()).toEqual([]);
    await pass(2);
    expect(offers()).toEqual(["Welcome back. Quick recap first?"]);
  });

  it("offers nothing that can’t be opened", async () => {
    await read(26 * HOUR); await card(EVENING - HOUR);
    await open();
    expect(offers()).toEqual([]);
    await s.close(); await read(26 * HOUR); await card(EVENING - HOUR);
    function Recap() { useCommand("recap", () => true); return null; }
    await open({}, <Recap />);
    expect(offers()).toEqual(["Welcome back. Quick recap first?"]);
    await s.press("Not now");
    expect(offers()).toEqual([]);
  });

  it("goes by the last sitting when the page itself wasn’t moved", async () => {
    await read(50 * HOUR);
    await saveSession({ id: "yesterday", docId: `item-${docs + 1}`, start: EVENING - 4 * HOUR, end: EVENING - 3 * HOUR, ms: 9 * MIN });
    await open({}, <Others />);
    expect(offers()).toEqual([]);
  });
});

describe("the daily goal", () => {
  const goal = (minutes: number) => ({ settings: { goal: { minutes } } });
  // It is remembered for the day, so each of these has a day of its own.
  let date = 0;
  beforeEach(() => { vi.setSystemTime(new Date(2026, 6, ++date, 20, 0)); });
  const earlier = (ms: number, start = Date.now() - 2 * HOUR) => saveSession({ id: "earlier", docId: "another", kind: "read", start, end: start + ms, ms, words: 100 });

  it("is said once, when it is reached", async () => {
    await earlier(14 * MIN);
    await open(goal(15));
    await pass(30);
    expect(offers()).toEqual([]);
    await pass(50);
    expect(offers()).toEqual(["That’s your 15 minutes for today."]);
    await pass(15);
    expect(offers()).toEqual([]);
    await pass(60);
    await s.close(); await open(goal(15));
    await pass(60);
    expect(offers()).toEqual([]);
  });

  it("isn’t said without a goal, or when it was reached before", async () => {
    await earlier(14 * MIN);
    await open(goal(0));
    await pass(90);
    expect(offers()).toEqual([]);
    await s.close(); await earlier(20 * MIN);
    await open(goal(15));
    await pass(60);
    expect(offers()).toEqual([]);
  });

  it("waits for the end of a session, where the card says it", async () => {
    await earlier(14 * MIN);
    await open(goal(15));
    guide(0);
    await s.run("session", { minutes: 5 });
    await pass(90);
    expect(offers()).toEqual([]);
    await s.press(/^Short session/);
    await s.press("End now");
    expect(document.querySelector(".sn-today")!.textContent).toMatch(/^That’s your 15 minutes for today\./);
    await s.press("Done");
    await pass(30);
    expect(offers()).toEqual([]);
  });

  it("begins anew at four in the morning, not at midnight", async () => {
    vi.setSystemTime(new Date(2026, 6, 21, 1, 0));
    await earlier(14.5 * MIN, new Date(2026, 6, 20, 22, 0).getTime());
    await open(goal(15));
    await until(() => offers().length > 0, 90);
    expect(offers()).toEqual(["That’s your 15 minutes for today."]);
    await s.close();
    vi.setSystemTime(new Date(2026, 6, 21, 4, 30));
    await open(goal(1));
    await pass(30);
    expect(offers()).toEqual([]);
    await until(() => offers().length > 0, 60);
    expect(offers()).toEqual(["That’s your 1 minute for today."]);
  });

  it("shows how far today is, kindly", async () => {
    await open(goal(15));
    await s.run("session");
    expect(page()).toContain("Your goal for today is 15 minutes.");
    await s.act(() => earlier(8 * MIN));
    expect(page()).toContain("8 of your 15 minutes today");
    expect(document.querySelector<HTMLElement>(".sn-bar i")!.style.width).toMatch(/^53\./);
    await s.act(() => earlier(18 * MIN));
    expect(page()).toContain("That’s your 15 minutes for today. 18 in all.");
  });
});

describe("their own pace", () => {
  const html = `<p>${say(300)}</p>`; // 2,400 words
  it("is used for the minutes left once there is enough reading to know it", async () => {
    await open({ html });
    expect(s.api.totalMinutes).toBe(10);
    await s.close();
    for (const day of [1, 2, 3]) await saveSession({ id: `s${day}`, docId: "another", kind: "read", start: EVENING - day * 24 * HOUR, end: EVENING - day * 24 * HOUR + 5 * MIN, ms: 5 * MIN, words: 600 });
    await open({ html });
    expect(s.api.totalMinutes).toBe(20);
  });
  it("tells when this one will be finished, when it has been read on several days", async () => {
    await open({ html: `<p>${say(40)}</p>`.repeat(50) }); // 16,000 words
    const docId = s.r.doc.id;
    for (const day of [1, 2, 3]) await saveSession({ id: `s${day}`, docId, kind: "read", start: EVENING - day * 24 * HOUR, end: EVENING, ms: 10 * MIN, words: 1000 });
    guide(0);
    await pass(130);
    await s.run("session");
    await s.press("That’s enough for now");
    expect(page()).toMatch(/At your pace you’d finish around \d+ July\./);
  });
});
