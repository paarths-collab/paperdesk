// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startRecording, transcribeDraft } from "../../lib/dictation";
import { prefs } from "../../ui/prefs";
import { Check } from "../check/Check";
import { selectWords, showPart, type Shown } from "../test-reader";
import { VoiceNote } from "./VoiceNote";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: true, share: "all" } }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings }));
vi.mock("../../lib/dictation", async (real) => ({ ...(await real<typeof import("../../lib/dictation")>()), startRecording: vi.fn(), transcribeDraft: vi.fn() }));
vi.mock("../../lib/workspace", async (real) => ({ ...(await real<typeof import("../../lib/workspace")>()), apiFetch: vi.fn(async () => new Response(JSON.stringify({ available: true }))) }));

let s: Shown;
const recorded = vi.mocked(startRecording), turned = vi.mocked(transcribeDraft);
const draft = { id: "r1", noteId: "", createdAt: 1, audio: new Blob(), text: "", error: "" };
beforeEach(() => {
  ai.settings = { enabled: true, available: true, share: "all" };
  recorded.mockReset().mockImplementation(async (_id, on) => ({ stop: () => on.onStopped(draft) }));
  turned.mockReset().mockResolvedValue({ ...draft, text: "remember this one" });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }));
});
afterEach(async () => { await s.close(); vi.unstubAllGlobals(); prefs.remove("reader:browser-speech"); });

const wait = () => s.act(() => new Promise((ok) => setTimeout(ok, 90)));
const note = () => document.querySelector<HTMLTextAreaElement>(".say-note textarea")!;
const onWords = async () => {
  s = await showPart(<VoiceNote />);
  await s.act(() => selectWords(s.page, "Attention works like a spotlight."));
  await s.run("voice-note", { offset: s.api.text().indexOf("Attention works"), end: s.api.text().indexOf("Attention works") + 33 });
  await wait();
};

describe("a spoken note", () => {
  it("records at once, and becomes the note on a new highlight, which can be undone", async () => {
    await onWords();
    await s.press("Stop and transcribe");
    expect(note().value).toBe("remember this one");
    await s.press("Save note");
    expect(s.api.highlights).toMatchObject([{ note: "remember this one" }]);
    await s.act(() => s.toasts.at(-1)!.action!.run());
    expect(s.api.highlights).toHaveLength(0);
  });

  it("is added to a note that is there, also when the sheet is just closed", async () => {
    await onWords();
    await s.press("Stop and transcribe");
    await s.press("Close");
    await s.run("voice-note", { offset: s.api.highlights[0]._pos![0], end: s.api.highlights[0]._pos![1] });
    await wait();
    await s.press("Stop and transcribe");
    await s.press("Close");
    expect(s.api.highlights.map((h) => h.note)).toEqual(["remember this one\nremember this one"]);
  });

  it("goes to the notepad when no words are chosen, and can be thrown away", async () => {
    s = await showPart(<VoiceNote />);
    await s.run("voice-note");
    await wait();
    await s.press("Stop and transcribe");
    await s.press("Throw away");
    expect(s.opened).toEqual([]);
    await s.run("voice-note");
    await wait();
    await s.press("Stop and transcribe");
    await s.press("Save note");
    expect(s.opened).toEqual(["clip: remember this one"]);
  });

  it("says so when the words can’t be made out, and keeps the recording", async () => {
    turned.mockRejectedValue(new Error("No usable transcript was returned. Your recording is kept."));
    await onWords();
    await s.press("Stop and transcribe");
    expect(document.querySelector(".voice-error")!.textContent).toContain("Your recording is kept.");
    expect(s.button("Say it")).toBeTruthy();
  });

  it("without AI only records, and says that", async () => {
    ai.settings = { enabled: false, available: false, share: "all" };
    await onWords();
    expect(document.querySelector(".say")!.textContent).toContain("Only the recording is kept, in Recovery.");
    expect(recorded).toHaveBeenCalled();
    await s.press("Stop and save");
    expect(turned).not.toHaveBeenCalled();
  });

  it("only records while it isn’t known whether another device keeps the item away from AI", async () => {
    localStorage.setItem("reader:sync-enabled", "1");
    try {
      await onWords();
      expect(document.querySelector(".say")!.textContent).toContain("until your other devices have been checked");
      await s.press("Stop and save");
      expect(turned).not.toHaveBeenCalled();
    } finally { localStorage.removeItem("reader:sync-enabled"); }
  });

  it("without AI asks before the browser’s own recognition may send the voice away", async () => {
    ai.settings = { enabled: false, available: false, share: "all" };
    let heard: Speech | null = null;
    class Speech {
      lang = ""; continuous = false; processLocally = false;
      onresult: ((e: unknown) => void) | null = null; onerror = null; onend: (() => void) | null = null;
      start() { heard = this; }
      stop() { this.onend?.(); }
    }
    vi.stubGlobal("SpeechRecognition", Speech);
    await onWords();
    expect(heard).toBeNull();
    await s.press("Use it");
    await s.act(() => heard!.onresult!({ resultIndex: 0, results: [Object.assign([{ transcript: " spoken here " }], { isFinal: true })] }));
    expect(note().value).toBe("spoken here");
    await s.press("Stop and transcribe");
    expect(recorded).not.toHaveBeenCalled();
  });

  it("“Say it” in the check window adds what was said to what was written", async () => {
    s = await showPart(<Check />);
    await s.run("teach");
    await s.press("Say it");
    await s.press("Stop and transcribe");
    expect(document.querySelector<HTMLTextAreaElement>(".ck-own")!.value).toBe("remember this one");
  });
});
