// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startRecording, transcribeDraft } from "../../lib/dictation";
import { prefs } from "../../ui/prefs";
import { toast } from "../../ui/toast";
import { Check } from "../check/Check";
import { selectWords, showPart, type Shown } from "../test-reader";
import { VoiceNote } from "./VoiceNote";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: true, share: "all" } }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings }));
vi.mock("../../lib/dictation", async (real) => ({ ...(await real<typeof import("../../lib/dictation")>()), startRecording: vi.fn(), transcribeDraft: vi.fn() }));
vi.mock("../../lib/workspace", async (real) => ({ ...(await real<typeof import("../../lib/workspace")>()), apiFetch: vi.fn(async () => new Response(JSON.stringify({ available: true }))) }));

let s: Shown;
vi.mock("../../ui/toast", async (real) => ({ ...(await real<typeof import("../../ui/toast")>()), toast: vi.fn() }));

const recorded = vi.mocked(startRecording), turned = vi.mocked(transcribeDraft);
const draft = { id: "r1", noteId: "", createdAt: 1, audio: new Blob(), text: "", error: "" };
beforeEach(() => {
  ai.settings = { enabled: true, available: true, share: "all" };
  recorded.mockReset().mockImplementation(async (_id, on) => ({ stop: () => on.onStopped(draft) }));
  turned.mockReset().mockResolvedValue({ ...draft, text: "remember this one" });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }));
});
afterEach(async () => { await s.close(); localStorage.clear(); vi.unstubAllGlobals(); prefs.remove("reader:browser-speech"); });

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

  it("shows the words it is about with their breaks, over two paragraphs", async () => {
    s = await showPart(<VoiceNote />, { html: "<p>Drink water first.</p><p>Always stretch.</p>" });
    await s.run("voice-note", { offset: 0, end: s.api.text().length });
    await wait();
    expect(document.querySelector(".say-about")!.textContent).toBe("“Drink water first.\nAlways stretch.”");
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

  /** A browser that has settled on one sentence and not yet on the next, and says nothing more in time. */
  const halfHeard = () => {
    ai.settings = { enabled: false, available: false, share: "all" };
    let heard: { onresult: ((e: unknown) => void) | null } | null = null;
    class Speech {
      lang = ""; continuous = false; interimResults = false; processLocally = false;
      onresult: ((e: unknown) => void) | null = null; onerror = null; onend: (() => void) | null = null;
      start() { heard = this; }
      stop() {}
    }
    vi.stubGlobal("SpeechRecognition", Speech);
    const result = (transcript: string, isFinal: boolean) => Object.assign([{ transcript }], { isFinal });
    return () => heard!.onresult!({ resultIndex: 0, results: [result("first sentence", true), result(" and the last one", false)] });
  };

  it("keeps the words said last when the sheet is closed before the browser has settled on them", async () => {
    const speak = halfHeard();
    await onWords();
    await s.press("Use it");
    await s.act(speak);
    expect(note().value).toBe("first sentence");
    await s.press("Close");
    expect(s.api.highlights.map((h) => h.note)).toEqual(["first sentence and the last one"]);
  });

  it("keeps them in the draft of an explanation too", async () => {
    const speak = halfHeard();
    s = await showPart(<Check />, { doc: { id: "say-last" } });
    await s.run("teach");
    await s.press("Say it");
    await s.press("Use it");
    await s.act(speak);
    await s.press("Close explain it back");
    await s.run("teach");
    await s.act(() => new Promise((ok) => setTimeout(ok, 30)));
    expect(document.querySelector<HTMLTextAreaElement>(".ck-own")!.value).toBe("first sentence and the last one");
  });

  it("puts what was said about one part into that part, whatever is chosen by the time it is written down", async () => {
    let done!: (d: typeof draft) => void;
    turned.mockReturnValue(new Promise((ok) => { done = ok; }));
    const text = "<h2>One</h2><p>" + "A first thing to say about reading. ".repeat(20) + "</p><h2>Two</h2><p>" + "Another thing about memory and sleep. ".repeat(20) + "</p>";
    s = await showPart(<Check />, { html: text, doc: { id: "say-about" } });
    s.r.attention!.follow(() => s.api.text().indexOf("Another thing"));
    await s.run("teach");
    const about = () => document.querySelector<HTMLSelectElement>(".ck-about select")!, field = () => document.querySelector<HTMLTextAreaElement>(".ck-own")!.value;
    const pick = (value: string) => s.act(() => { about().value = value; about().dispatchEvent(new Event("change", { bubbles: true })); });
    const first = about().value, other = [...about().options].find((o) => o.value !== first)!.value;
    await s.press("Say it");
    await s.press("Stop and transcribe");
    await pick(other);
    await s.act(async () => { done({ ...draft, text: "said about the first" }); });
    expect(field()).toBe("");
    await pick(first);
    expect(field()).toBe("said about the first");
  });

  it("carries the item with a recording, and whether it may be turned into text", async () => {
    await onWords();
    expect(recorded.mock.calls[0][1].of).toEqual({ docId: s.r.doc.id, held: false });
    await s.close();
    recorded.mockClear();
    s = await showPart(<VoiceNote />, { doc: { noAi: true } });
    await s.run("voice-note");
    await wait();
    expect(recorded.mock.calls[0][1].of).toEqual({ docId: s.r.doc.id, held: true });
    const said = vi.mocked(toast);
    await s.press("Stop and save");
    expect(said.mock.calls.at(-1)![0]).toBe("Recording saved in Recovery.");
  });

  it("“Say it” in the check window adds what was said to what was written", async () => {
    s = await showPart(<Check />);
    await s.run("teach");
    await s.press("Say it");
    await s.press("Stop and transcribe");
    expect(document.querySelector<HTMLTextAreaElement>(".ck-own")!.value).toBe("remember this one");
  });
});
