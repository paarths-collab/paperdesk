// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NarrationState } from "./kit";
import { makeNarrator, voicesFor, type NarratorHost } from "./narrator";

/** A stand-in for the browser's speech engine: says things when told to. */
class Utterance {
  voice: SpeechSynthesisVoice | null = null; lang = ""; rate = 1;
  onstart?: () => void; onend?: () => void; onboundary?: (e: { name: string; charIndex: number; charLength?: number }) => void; onerror?: (e: { error: string }) => void;
  constructor(public text: string) {}
}
let said: Utterance[] = [];
const voice = (name: string, lang: string, more: Partial<SpeechSynthesisVoice> = {}) => ({ name, lang, localService: true, default: false, voiceURI: name, ...more }) as SpeechSynthesisVoice;
const VOICES = [voice("Google UK English", "en-GB", { localService: false }), voice("Bells", "en-US"), voice("Samantha", "en-US"), voice("Lekha", "hi-IN"), voice("Daniel Enhanced", "en-GB")];

let root: HTMLElement, here = 0, states: NarrationState[] = [], words: (string | null)[] = [], toasts: string[] = [];
function host(): NarratorHost {
  const text = () => root.textContent || "";
  const offsetOf = (node: Node, offset: number) => { const r = document.createRange(); r.setStart(root, 0); r.setEnd(node, offset); return r.toString().length; };
  return {
    root, win: window as Window & typeof globalThis, hasHighlights: false, offsetOf, rangeAt: () => null, here: () => here, toast: (m) => toasts.push(m),
    later: (fn, ms) => setTimeout(fn, ms), cancel: (t) => clearTimeout(t as number), show() {},
    onState: (s) => states.push(s), onWord: (p) => words.push(p && text().slice(p[0], p[1])),
  };
}
const now = () => said[said.length - 1];

beforeEach(() => {
  vi.useFakeTimers();
  said = []; states = []; words = []; toasts = []; here = 0;
  const w = window as unknown as Record<string, unknown>;
  w.speechSynthesis = { speak: (u: Utterance) => said.push(u), cancel: vi.fn(), getVoices: () => VOICES };
  w.SpeechSynthesisUtterance = Utterance;
  (globalThis as unknown as Record<string, unknown>).SpeechSynthesisUtterance = Utterance;
  document.body.innerHTML = `<article lang="en"><h2>Morning</h2><p>First one here. ${"A sentence that goes on for a good while so that the piece is full. ".repeat(3)}Last one here.</p><p>Second paragraph.</p></article>`;
  root = document.querySelector("article")!;
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).speechSynthesis;
  delete (globalThis as unknown as Record<string, unknown>).SpeechSynthesisUtterance;
});

describe("reading aloud", () => {
  it("starts from the line being read, not from the top", () => {
    here = (root.textContent || "").indexOf("Second paragraph");
    const n = makeNarrator(host());
    n.play();
    expect(now().text).toBe("Second paragraph.");
    expect(n.state()).toMatchObject({ playing: true, active: true, index: 2, mode: "speech" });
  });

  it("goes on from one piece to the next, says which word it is at, and stops at the end", () => {
    const n = makeNarrator(host());
    n.play();
    expect(now().text).toBe("Morning");
    now().onstart?.(); now().onend?.();
    expect(now().text).toMatch(/^First one here\./);
    now().onboundary?.({ name: "word", charIndex: 6 });
    expect(words[words.length - 1]).toBe("one");
    expect(n.at()).toEqual([13, 16]);
    now().onend?.();
    expect(now().text).toMatch(/Last one here\.$/);
    now().onend?.(); now().onend?.();
    expect(toasts).toEqual(["Finished listening"]);
    expect(n.state()).toMatchObject({ playing: false, active: false });
  });

  it("pauses and carries on from the same sentence; goes a sentence or a paragraph on and back", () => {
    const n = makeNarrator(host());
    n.playAt((root.textContent || "").indexOf("Last one"));
    const text = now().text;
    n.pause();
    n.play();
    expect(now().text).toBe(text);
    n.skip(-1);
    expect(now().text).toMatch(/^First one here/);
    n.skip(-1);
    expect(now().text).toBe("Morning");
    n.next(); n.next();
    expect(now().text).toBe("Second paragraph.");
  });

  it("reads silently word by word when no voice starts", () => {
    const n = makeNarrator(host());
    n.play();
    vi.advanceTimersByTime(2600);
    expect(n.state().mode).toBe("sim");
    expect(words).toContain("Morning");
  });

  it("says so when the browser wants a tap first, instead of reading silently", () => {
    const n = makeNarrator(host());
    n.play();
    now().onerror?.({ error: "not-allowed" });
    expect(toasts[0]).toMatch(/Press Listen/);
    expect(n.state()).toMatchObject({ playing: false, mode: "speech" });
  });

  it("offers the voices for the text's language, the clearer ones on this device first", () => {
    expect(voicesFor(VOICES, "en", "en-GB").map((v) => v.name)).toEqual(["Daniel Enhanced", "Samantha", "Bells", "Google UK English"]);
    root.lang = "hi";
    const n = makeNarrator(host());
    expect(n.voices().map((v) => v.name)).toEqual(["Lekha"]);
    root.lang = "en";
    n.setVoice("Samantha");
    n.play();
    expect(now().voice?.name).toBe("Samantha");
  });
});
