// @vitest-environment jsdom
// A recording as the reading voice: what plays for which words, what the device says instead, the switch in the middle
// of a sentence, and what is kept and taken away.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { getFile, putFile, filesSize } from "../../lib/study";
import { Listening } from "../listen/Listening";
import { now, putVoicesIn, said, takeVoicesOut } from "../listen/test-voice";
import { DOC, showPart, type Shown } from "../test-reader";
import { Audiobook } from "./Audiobook";
import { chaptersOf, rootOf } from "./chapters";
import { cueFor } from "./find";
import { fileId, loadSet, removeRecording, saveSet, saveSpans, soundHere, type AudioSet, type Span } from "./store";
import { partsOf } from "./timeline";

/** What the fake player was asked to do. */
const played: { at: number; rate: number }[] = [];
let player: FakeAudio | null = null;
class FakeAudio {
  src = ""; currentTime = 0; playbackRate = 1; defaultPlaybackRate = 1; paused = true; ended = false; readyState = 4; error = null;
  ontimeupdate: (() => void) | null = null; onended: (() => void) | null = null; onpause: (() => void) | null = null; onerror: (() => void) | null = null;
  play() { this.paused = false; if (this.currentTime || this.ontimeupdate) { player = this; played.push({ at: this.currentTime, rate: this.playbackRate }); } return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {} removeAttribute() {} addEventListener() {} removeEventListener() {}
  /** The sound has come to this time. */
  reach(t: number) { this.currentTime = t; this.ontimeupdate?.(); }
}

/** Each recording is a new one, as in the app: what was worked out for an earlier one isn’t taken for it. */
let stamp = 7;
const span = (start: number, end: number, from: number, to: number, sure = true, file = 0): Span => ({ start, end, file, from, to, sure });
let s: Shown;
beforeEach(async () => {
  setCurrentUser("audiobook-test");
  await db().open();
  await Promise.all(db().tables.map((t) => t.clear()));
  played.length = 0; player = null;
  vi.stubGlobal("Audio", FakeAudio);
  URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
  putVoicesIn();
});
afterEach(async () => { await s?.close(); takeVoicesOut(); vi.unstubAllGlobals(); });

const wait = async (what: () => boolean) => { for (let i = 0; i < 40 && !what(); i++) await s.act(() => new Promise((r) => setTimeout(r, 20))); expect(what()).toBe(true); };

/** A book with its own narration of the first two sentences and the third paragraph. */
async function narrated(spans: (text: string) => Span[]) {
  const text = rootOf(DOC.html).textContent!;
  stamp++;
  await putFile({ docId: fileId(DOC.id, stamp, 0), name: "a.mp3", type: "audio/mpeg", blob: new Blob(["x"]) });
  const set: AudioSet = { from: "own", off: false, stamp, files: [{ name: "a.mp3", seconds: 60, chapters: [] }], stretches: [{ file: 0, t0: 0, t1: 60, name: "a.mp3" }], reads: [{ chapter: 0, count: chaptersOf(rootOf(DOC.html)).length }] };
  await saveSet(DOC.id, set);
  const part = partsOf(set, chaptersOf(rootOf(DOC.html)))[0];
  await saveSpans(DOC.id, part.key, spans(text));
}
const sentence = (text: string, words: string, from: number, to: number, sure = true) => span(text.indexOf(words), text.indexOf(words) + words.length, from, to, sure);
const FIRST = "Everyone loses the thread now and then.", SECOND = "You reach the bottom of a page and nothing on it has stayed with you.";

describe("the recording as the voice", () => {
  it("plays each sentence's stretch, runs on into the next, and marks only the paragraph when unsure", async () => {
    await narrated((t) => [sentence(t, FIRST, 2, 5), sentence(t, SECOND, 5.4, 9, false)]);
    s = await showPart(<><Listening /><Audiobook /></>);
    await wait(() => !!s.api.narrator && s.r.narr !== undefined);
    await s.act(() => new Promise((r) => setTimeout(r, 80)));
    const marks = vi.spyOn(s.api.narrator, "setMarks");
    await s.run("listen", { offset: 0 });
    await wait(() => played.length === 1);
    expect(played[0].at).toBeCloseTo(2, 1);
    expect(said).toHaveLength(0);
    await s.act(() => player!.reach(5.1));
    await wait(() => played.length === 2);
    // It was not sent back to where the second sentence is said to begin.
    expect(played[1].at).toBe(5.1);
    expect(marks).toHaveBeenLastCalledWith({ word: true, sentence: false });
    await s.act(() => s.api.narrator.pause());
    expect(player!.paused).toBe(true);
  });

  it("has the device's voice say what the recording lacks, and says so once", async () => {
    await narrated((t) => [sentence(t, FIRST, 2, 5)]);
    s = await showPart(<><Listening /><Audiobook /></>);
    await s.act(() => new Promise((r) => setTimeout(r, 80)));
    await s.run("listen", { offset: 0 });
    await wait(() => played.length === 1);
    await s.act(() => player!.reach(5.1));
    await wait(() => said.length === 1);
    expect(now().text).toBe(SECOND);
    expect(player!.paused).toBe(true);
    await s.act(() => now().onend!());
    await wait(() => said.length >= 2);
    expect(s.toasts.filter((t) => /isn’t in the recording/.test(t.msg))).toHaveLength(1);
  });

  it("changes between the device's voice and the recording in the middle of a sentence, keeping the place", async () => {
    await narrated((t) => [sentence(t, FIRST, 2, 5), sentence(t, SECOND, 5.4, 9)]);
    const set = (await loadSet(DOC.id))!;
    await saveSet(DOC.id, { ...set, off: true });
    s = await showPart(<><Listening /><Audiobook /></>);
    await s.act(() => new Promise((r) => setTimeout(r, 80)));
    await s.run("listen", { offset: 60 });
    await wait(() => said.length === 1);
    const at = s.api.narrator.state().sentence;
    await s.act(() => saveSet(DOC.id, { ...set, off: false }));
    await wait(() => played.length === 1);
    expect(played[0].at).toBeCloseTo(5.4, 1);
    expect(s.api.narrator.state().sentence).toEqual(at);
    const before = said.length;
    await s.act(() => saveSet(DOC.id, { ...set, off: true }));
    await wait(() => said.length > before);
    expect(player!.paused).toBe(true);
    expect(now().text).toContain("bottom of a page");
  });

  it("goes by the speed that is set", async () => {
    await narrated((t) => [sentence(t, FIRST, 2, 5)]);
    s = await showPart(<><Listening /><Audiobook /></>, { settings: { voice: { rate: 1.5, name: "" } } });
    await s.act(() => new Promise((r) => setTimeout(r, 80)));
    await s.run("listen", { offset: 0 });
    await wait(() => played.length === 1);
    expect(played[0].rate).toBe(1.5);
  });
});

describe("what is kept", () => {
  it("knows whether the sound is here, counts it apart, and takes it all away", async () => {
    await narrated(() => []);
    const set = (await loadSet(DOC.id))!;
    expect(await soundHere(DOC.id, set)).toBe(true);
    expect(await filesSize()).toMatchObject({ files: 0, recorded: 1 });
    await db().files.clear(); // another device has the list, not the sound
    expect(await soundHere(DOC.id, set)).toBe(false);
    await putFile({ docId: fileId(DOC.id, stamp, 0), name: "a.mp3", type: "audio/mpeg", blob: new Blob(["x"]) });
    await removeRecording(DOC.id);
    expect(await loadSet(DOC.id)).toBeNull();
    expect(await getFile(fileId(DOC.id, stamp, 0))).toBeUndefined();
    expect((await db().kept.toArray()).every((k) => k.deleted)).toBe(true);
  });

  it("gives a long span to several sentences only as a paragraph", () => {
    const paragraph = [span(0, 300, 0, 20)];
    expect(cueFor(paragraph, 100, 140)).toMatchObject({ sure: false, from: expect.closeTo(6.67, 1) as unknown });
    expect(cueFor([span(0, 40, 1, 3), span(41, 80, 3, 5)], 41, 80)).toMatchObject({ from: 3, to: 5, sure: true });
    expect(cueFor([span(0, 10, 1, 3)], 0, 100)).toBeNull();
    expect(cueFor([], 0, 5)).toBeNull();
  });
});
