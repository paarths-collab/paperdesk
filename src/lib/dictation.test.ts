import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "./db";
import { MAX_RECORDING_BYTES, recoverInterruptedRecordings, saveAudioFile, startRecording, transcribeDraft } from "./dictation";
import { ReaderError } from "./types";
import { getSettings, setSettings } from "./repo";
beforeEach(() => setCurrentUser(`voice-${crypto.randomUUID()}`));
afterEach(() => vi.unstubAllGlobals());
const file = () => new File(["artificial test audio"], "test.webm", { type: "audio/webm" });
describe("recoverable voice drafts", () => {
  it("saves audio before upload and keeps it when offline", async () => {
    const draft = await saveAudioFile(file(), "original-note");
    vi.stubGlobal("fetch", vi.fn(async () => { expect((await db().dictations.get(draft.id))?.audio.size).toBeGreaterThan(0); throw new Error("Offline"); }));
    await expect(transcribeDraft(draft.id)).rejects.toThrow("Offline"); expect((await db().dictations.get(draft.id))?.error).toBe("Offline"); expect((await db().dictations.get(draft.id))?.noteId).toBe("original-note");
  });
  it("says it is the connection when there is none, and that nothing is lost", async () => {
    const draft = await saveAudioFile(file(), "note");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    vi.stubGlobal("navigator", { onLine: false });
    await expect(transcribeDraft(draft.id)).rejects.toThrow();
    expect((await db().dictations.get(draft.id))?.error).toBe("You’re offline. Your recording is saved. Turn it into text when you’re connected.");
  });
  it("stores the transcript before insertion and reuses it without another paid call", async () => {
    const draft = await saveAudioFile(file(), "note"); const f = vi.fn(async () => Response.json({ text: "Hello <script> stays literal." })); vi.stubGlobal("fetch", f);
    expect((await transcribeDraft(draft.id)).text).toBe("Hello <script> stays literal."); await transcribeDraft(draft.id); expect(f).toHaveBeenCalledTimes(1); expect((await db().dictations.get(draft.id))?.audio.size).toBeGreaterThan(0);
  });
  it("sends nothing while AI is off, also when a saved recording is retried, and keeps the recording", async () => {
    const draft = await saveAudioFile(file(), "note"); const f = vi.fn(); vi.stubGlobal("fetch", f);
    const s = await getSettings(); await setSettings({ ai: { ...s.ai, enabled: false } });
    await expect(transcribeDraft(draft.id)).rejects.toThrow("AI is off");
    expect(f).not.toHaveBeenCalled(); expect((await db().dictations.get(draft.id))?.audio.size).toBeGreaterThan(0);
  });
  it("refuses empty, unsupported or oversized uploads before storage", async () => {
    await expect(saveAudioFile(new File([], "empty.webm"), "n")).rejects.toThrow(/nonempty/);
    await expect(saveAudioFile(new File(["x"], "test.html"), "n")).rejects.toThrow(/Choose WebM/);
    await expect(saveAudioFile(new File([new Uint8Array(3 * 1024 * 1024 + 1)], "big.wav"), "n")).rejects.toThrow(/1 MB/); expect(await db().dictations.count()).toBe(0);
  });
  it("refuses an upload longer than two minutes, since transcription is billed by the minute", async () => {
    const audioOf = (duration: number) => ({ duration, preload: "", onloadedmetadata: null as null | (() => void), onerror: null, removeAttribute() {}, set src(_: string) { queueMicrotask(() => this.onloadedmetadata?.()); } });
    vi.stubGlobal("document", { createElement: () => audioOf(600) });
    await expect(saveAudioFile(file(), "n")).rejects.toThrow(/10 minutes long/);
    expect(await db().dictations.count()).toBe(0);
    vi.stubGlobal("document", { createElement: () => audioOf(90) });
    await expect(saveAudioFile(file(), "n")).resolves.toMatchObject({ noteId: "n" });
    vi.stubGlobal("document", { createElement: () => audioOf(Infinity) }); // a length the browser can't read: the 1 MB limit still applies
    await expect(saveAudioFile(file(), "n")).resolves.toMatchObject({ noteId: "n" });
  });
  it("stops the microphone and persists its full recording before transcription", async () => {
    const stopTrack = vi.fn();
    class FakeRecorder {
      static isTypeSupported() { return true; }
      mimeType = "audio/webm"; state = "inactive"; ondataavailable?: (e: { data: Blob }) => void; onstop?: () => void;
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["complete container"]) }); this.onstop?.(); }
    }
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } }); vi.stubGlobal("MediaRecorder", FakeRecorder);
    let resolve!: () => void; let reject!: (e: unknown) => void; const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; }); const done = { promise, resolve, reject };
    const control = await startRecording("target-note", { onStopped: async (draft) => { try { expect((await db().dictations.get(draft.id))?.audio.size).toBe(18); expect(draft.noteId).toBe("target-note"); done.resolve(); } catch (e) { done.reject(e); } }, onError: done.reject });
    control.stop(); await done.promise; expect(stopTrack).toHaveBeenCalledOnce();
  });
  it("releases the microphone when recorder initialization fails", async () => {
    const stop = vi.fn(); vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
    vi.stubGlobal("MediaRecorder", class { static isTypeSupported() { return true; } constructor() { throw new Error("Unsupported codec"); } });
    await expect(startRecording("n", { onStopped: vi.fn(), onError: vi.fn() })).rejects.toThrow("Unsupported codec"); expect(stop).toHaveBeenCalledOnce();
  });
  it("never sends a recording of an item that is kept away from AI, or was when that item is gone", async () => {
    const send = vi.fn(async () => Response.json({ text: "words" })); vi.stubGlobal("fetch", send);
    await db().docs.put({ id: "locked", noAi: true } as never);
    for (const of of [{ docId: "locked" }, { docId: "removed", held: true }]) {
      const draft = await saveAudioFile(file(), "", of);
      await expect(transcribeDraft(draft.id)).rejects.toThrow("You keep this item away from AI");
      expect(await db().dictations.get(draft.id)).toMatchObject({ ...of, text: "", error: "" });
    }
    expect(send).not.toHaveBeenCalled();
    // The lock lifted, it goes like any other.
    await db().docs.update("locked", { noAi: false });
    const open = await saveAudioFile(file(), "", { docId: "locked", held: true });
    expect((await transcribeDraft(open.id)).text).toBe("words");
  });
  it("a double Retry makes one paid request and both callers get the result", async () => {
    const draft = await saveAudioFile(file(), "note");
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    const f = vi.fn(async () => { await gate; return Response.json({ text: "Once only." }); }); vi.stubGlobal("fetch", f);
    const first = transcribeDraft(draft.id); const second = transcribeDraft(draft.id);
    release();
    expect((await first).text).toBe("Once only."); expect((await second).text).toBe("Once only.");
    expect(f).toHaveBeenCalledTimes(1);
    // After it finished, a failure can be retried (the guard doesn't stick).
    const other = await saveAudioFile(file(), "note");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Offline"); }));
    await expect(transcribeDraft(other.id)).rejects.toThrow("Offline");
    const again = vi.fn(async () => Response.json({ text: "Back online." })); vi.stubGlobal("fetch", again);
    expect((await transcribeDraft(other.id)).text).toBe("Back online."); expect(again).toHaveBeenCalledTimes(1);
  });
  it("shows the original error when noting it on the recording fails too", async () => {
    const draft = await saveAudioFile(file(), "note");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Offline"); }));
    vi.spyOn(db().dictations, "update").mockRejectedValue(new Error("disk exploded"));
    await expect(transcribeDraft(draft.id)).rejects.toThrow("Offline");
  });
  it("reports a full disk as the quota error when saving audio or a transcript", async () => {
    const full = () => Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError" });
    const put = vi.spyOn(db().dictations, "put").mockRejectedValueOnce(full());
    await expect(saveAudioFile(file(), "note")).rejects.toMatchObject({ code: "quota" });
    put.mockRestore();
    const draft = await saveAudioFile(file(), "note");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ text: "Paid for." })));
    vi.spyOn(db().dictations, "put").mockRejectedValueOnce(full());
    const error = await transcribeDraft(draft.id).catch((e) => e);
    expect(error).toBeInstanceOf(ReaderError); expect(error.code).toBe("quota");
  });
});

describe("recording storage", () => {
  class Recorder {
    static isTypeSupported() { return true; }
    static last: Recorder;
    mimeType = "audio/webm"; state = "inactive"; ondataavailable?: (e: { data: Blob }) => void; onstop?: () => void; onerror?: () => void;
    constructor() { Recorder.last = this; }
    start() { this.state = "recording"; }
    emit(data: Blob) { this.ondataavailable?.({ data }); }
    stop() { if (this.state === "inactive") return; this.state = "inactive"; this.onstop?.(); }
  }
  const setup = () => {
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] })) } }); vi.stubGlobal("MediaRecorder", Recorder);
  };
  const chunkRows = async () => (await db().meta.toArray()).filter((r) => r.key.startsWith("dictation-chunk:"));
  const stopped = () => { let ok!: (d: any) => void; let no!: (e: unknown) => void; const promise = new Promise<any>((a, b) => { ok = a; no = b; }); return { promise, ok, no }; };

  it("stores each chunk as its own small row, not the whole recording again, and joins them when it stops", async () => {
    setup(); const done = stopped();
    const put = vi.spyOn(db().dictations, "put");
    await startRecording("n", { onStopped: done.ok, onError: done.no });
    for (let i = 0; i < 5; i++) Recorder.last.emit(new Blob([`chunk-${i}-`]));
    await vi.waitFor(async () => expect((await chunkRows()).length).toBe(5));
    expect(put).not.toHaveBeenCalled(); // the recording's own row is written once, at the end
    expect((await chunkRows()).map((r) => (r.value as any).blob.size)).toEqual([8, 8, 8, 8, 8]);
    Recorder.last.stop();
    const draft = await done.promise;
    expect(put).toHaveBeenCalledTimes(1);
    expect((await db().dictations.get(draft.id))?.audio.size).toBe(40);
    expect(await chunkRows()).toEqual([]);
  });

  it("still stops at 1 MB and joins everything captured", async () => {
    setup(); const done = stopped();
    await startRecording("n", { onStopped: done.ok, onError: done.no });
    Recorder.last.emit(new Blob([new Uint8Array(MAX_RECORDING_BYTES - 64_000)]));
    expect(Recorder.last.state).toBe("inactive");
    expect((await done.promise).audio.size).toBe(MAX_RECORDING_BYTES - 64_000);
  });

  it("stops after two minutes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      setup(); const done = stopped();
      await startRecording("n", { onStopped: done.ok, onError: done.no });
      Recorder.last.emit(new Blob(["abc"]));
      vi.advanceTimersByTime(119_000); expect(Recorder.last.state).toBe("recording");
      vi.advanceTimersByTime(1_500); expect(Recorder.last.state).toBe("inactive");
      expect((await done.promise).audio.size).toBe(3);
    } finally { vi.useRealTimers(); }
  });

  it("recovers the chunks of a recording whose tab was cut off, but not one still in progress", async () => {
    const row = (id: string, seq: number, at: number, text: string) => db().meta.put({ key: `dictation-chunk:${id}:${String(seq).padStart(6, "0")}`, value: { id, noteId: "the-note", createdAt: at - 5000, seq, at, type: "audio/webm", blob: new Blob([text]) } });
    const old = Date.now() - 5 * 60_000;
    await row("cut-off", 1, old + 1000, "world"); await row("cut-off", 0, old, "hello "); // out of order on purpose
    await row("live", 0, Date.now(), "still recording");
    expect(await recoverInterruptedRecordings()).toBe(1);
    const draft = (await db().dictations.get("cut-off"))!;
    expect(draft).toMatchObject({ noteId: "the-note", text: "" });
    expect(draft.error).toMatch(/interrupted/);
    expect(await new Response(draft.audio).text()).toBe("hello world");
    expect((await chunkRows()).map((r) => (r.value as any).id)).toEqual(["live"]);
    expect(await recoverInterruptedRecordings()).toBe(0);
  });
});

it("releases microphone access granted after the user canceled", async () => {
  const stop = vi.fn();
  const controller = new AbortController();
  const onStopped = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
  vi.stubGlobal("MediaRecorder", vi.fn());
  const pending = startRecording("n", { onStopped, onError: vi.fn(), signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(stop).toHaveBeenCalledOnce();
  expect(MediaRecorder).not.toHaveBeenCalled();
  expect(onStopped).not.toHaveBeenCalled();
});
