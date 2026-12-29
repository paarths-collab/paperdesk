// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { CommandArg, CommandId } from "../../lib/commands";
import { DEFAULT_READING } from "../../lib/reading";
import type { Settings } from "../../lib/types";
import { useCommand, type Reader } from "../reader";
import { settle } from "../test-env";
import { selectWords, SETTINGS, showPart, type ShowOptions, type Shown } from "../test-reader";
import { layOut } from "./test-page";
import { gestureNow, useGestures } from "./useGestures";

const did: [CommandId, CommandArg][] = [];
const DOES: CommandId[] = ["mark", "rescue", "next", "previous", "bookmark", "listen"];
function Bench() {
  useGestures();
  for (const id of DOES) useCommand(id, (arg) => { did.push([id, arg]); });
  return null;
}
let part: Shown, page: ReturnType<typeof layOut>, now = 0;
async function open(o: ShowOptions = {}) {
  part = await showPart(<Bench />, o);
  page = layOut(part.api);
}
afterEach(async () => { did.length = 0; await part?.close(); document.body.innerHTML = ""; });

interface Point { x: number; y: number; id?: number }
/** What a phone sends for one step of a touch: the pointer event first, then the touch event. */
function send(el: Element, type: string, touches: Point[], changed: Point[], pointer = "touch") {
  const at = (p: Point) => ({ identifier: p.id ?? 1, clientX: p.x, clientY: p.y });
  if (type === "touchstart") el.dispatchEvent(Object.assign(new Event("pointerdown", { bubbles: true }), { pointerType: pointer, isPrimary: (changed[0].id ?? 1) === 1 }));
  const e = Object.assign(new Event(type, { bubbles: true }), { touches: touches.map(at), changedTouches: changed.map(at) });
  Object.defineProperty(e, "timeStamp", { value: now });
  el.dispatchEvent(e);
}
const tap = (el: Element, p: Point, pointer?: string) => { send(el, "touchstart", [p], [p], pointer); now += 60; send(el, "touchend", [], [p]); now += 120; };
const done = () => part.act(() => settle(50));
async function double(el: Element, p: Point, pointer?: string) { now += 1000; tap(el, p, pointer); tap(el, p, pointer); await done(); }
async function swipe(el: Element, from: Point, dx: number) { now += 1000; const to = { x: from.x + dx, y: from.y + 5 }; send(el, "touchstart", [from], [from]); now += 150; send(el, "touchmove", [to], [to]); send(el, "touchend", [], [to]); await done(); }
/** The point of the window where a word is. */
const over = (words: string): Point => ({ x: 150, y: page.seen(part.api.text().indexOf(words)) + 0.5 });
const paragraph = (words: string) => [...part.page.querySelectorAll("article p, article li")].find((p) => p.textContent!.includes(words))!;

describe("what a gesture does now", () => {
  const state = (modes: Partial<Settings["modes"]> = {}, gestures: Record<string, string> = {}, narr: Reader["narr"] = null) => ({ settings: { ...SETTINGS, modes: { ...DEFAULT_READING.modes, ...modes }, gestures }, narr });
  it("steps with swipes only when there is something to step through", () => {
    expect(gestureNow("swipe-left", state())).toBe("");
    expect(gestureNow("swipe-left", state({ guide: "sentence" }))).toBe("next");
    expect(gestureNow("swipe-right", state({}, {}, { active: true } as Reader["narr"]))).toBe("previous");
  });
  it("leaves sideways movement to finger tracking", () => {
    expect(gestureNow("swipe-left", state({ guide: "sentence", finger: true }))).toBe("");
    expect(gestureNow("double-tap", state({ finger: true }))).toBe("mark");
  });
  it("follows the person’s own choice", () => {
    expect(gestureNow("swipe-left", state({}, { "swipe-left": "next-section" }))).toBe("next-section");
    expect(gestureNow("double-tap", state({}, { "double-tap": "" }))).toBe("");
  });
});

describe("gestures in the article", () => {
  it("does something with the place under the finger", async () => {
    await open();
    const at = part.api.text().indexOf("It makes a small");
    await double(paragraph("spotlight"), over("It makes a small"));
    expect(did).toEqual([["mark", { offset: at }]]);
  });
  it("takes a tap with two fingers", async () => {
    await open();
    const p = paragraph("spotlight"), a = over("spotlight"), b = { ...a, x: 260, id: 2 };
    send(p, "touchstart", [a], [a]); now += 30;
    send(p, "touchstart", [a, b], [b]); now += 80;
    send(p, "touchend", [a], [b]); now += 20;
    send(p, "touchend", [], [a]);
    await done();
    expect(did.map(([id]) => id)).toEqual(["rescue"]);
  });
  it("steps with a swipe while dynamic highlighting is on, without a place of its own", async () => {
    await open({ settings: { modes: { ...DEFAULT_READING.modes, guide: "sentence" } } });
    expect(document.documentElement.dataset.gestures).toBe("taps swipes");
    await swipe(paragraph("spotlight"), { x: 250, y: 300 }, -120);
    await swipe(paragraph("spotlight"), { x: 100, y: 300 }, 120);
    expect(did).toEqual([["next", {}], ["previous", {}]]);
  });
  it("does nothing on a swipe when there is nothing to step through", async () => {
    await open();
    expect(document.documentElement.dataset.gestures).toBe("taps");
    await swipe(paragraph("spotlight"), { x: 250, y: 300 }, -120);
    expect(did).toEqual([]);
  });
  it("keeps out of the way of links, buttons, fields and things that slide sideways", async () => {
    await open({ html: `<p>Read <a href="#x">this link</a>.</p><p><button>Play</button><input></p><div class="wide" style="overflow-x:auto"><table><tr><td>One</td></tr></table></div>` });
    const wide = part.page.querySelector(".wide")!;
    Object.defineProperty(wide, "scrollWidth", { value: 900 });
    Object.defineProperty(wide, "clientWidth", { value: 300 });
    for (const el of part.page.querySelectorAll("a, article button, input, td")) await double(el, { x: 150, y: 210 });
    expect(did).toEqual([]);
    await double(part.page.querySelector("article p")!, { x: 150, y: 202 });
    expect(did).toHaveLength(1);
  });
  it("leaves a tap on a highlight to the highlight, and swipes across it as usual", async () => {
    await open({ settings: { gestures: { "swipe-left": "bookmark" } }, highlights: [{ id: "h1", docId: "d1", color: "yellow", note: "", start: 0, end: 13, text: "Everyone loses", prefix: "", suffix: "", section: "", created: 1, updatedAt: 1, deleted: false }] });
    await double(paragraph("Everyone"), over("loses the"));
    expect(did).toEqual([]);
    await swipe(paragraph("Everyone"), { ...over("loses the"), x: 250 }, -120);
    expect(did.map(([id]) => id)).toEqual(["bookmark"]);
  });
  it("leaves a tap on a saved word to the word", async () => {
    await open();
    await part.act(() => part.api.setWords([{ id: "w1", docId: "d1", color: "yellow", note: "", start: 0, end: 13, text: "Everyone lose", prefix: "", suffix: "", section: "", created: 1, updatedAt: 1, deleted: false, lookup: { meaning: "m", sentence: "" } }]));
    await double(paragraph("Everyone"), over("loses the"));
    expect(did).toEqual([]);
  });
  it("does nothing while words are selected, with a pen, or under a sheet", async () => {
    await open();
    selectWords(part.page, "spotlight");
    await double(paragraph("spotlight"), over("spotlight"));
    window.getSelection()!.removeAllRanges();
    await double(paragraph("spotlight"), over("spotlight"), "pen");
    await part.act(() => part.r.setSheet("shortcuts"));
    await double(paragraph("spotlight"), over("spotlight"));
    expect(did).toEqual([]);
    await part.act(() => part.r.setSheet(null));
    await double(paragraph("spotlight"), over("spotlight"));
    expect(did).toHaveLength(1);
  });
  it("leaves nothing behind on the page", async () => {
    await open();
    await part.close();
    expect(document.documentElement.dataset.gestures).toBeUndefined();
  });
});
