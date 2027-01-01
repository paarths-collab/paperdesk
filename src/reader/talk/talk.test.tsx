// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentUser } from "../../lib/db";
import { showPart, type Shown } from "../test-reader";
import { earsFor } from "./hear";
import { Talk } from "./Talk";

vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ({ enabled: true, available: true, share: "all" }) }));

/** A recogniser that says what a test tells it to. */
class Fake {
  static last: Fake;
  static refuse = "";
  lang = ""; interimResults = true; maxAlternatives = 0; continuous = true;
  onresult?: (e: { results: { transcript: string }[][] }) => void; onerror?: (e: { error: string }) => void; onend?: () => void;
  start() { Fake.last = this; if (Fake.refuse) queueMicrotask(() => this.onerror!({ error: Fake.refuse })); }
  stop() { this.onend!(); }
  abort() { this.onend!(); }
  hears(words: string) { this.onresult!({ results: [[{ transcript: words }]] }); this.onend!(); }
}
const w = window as unknown as Record<string, unknown>;

let s: Shown | null = null;
beforeEach(() => { setCurrentUser(`tk-${crypto.randomUUID()}`); localStorage.clear(); Fake.refuse = ""; w.webkitSpeechRecognition = Fake; });
afterEach(async () => { await s?.close(); s = null; delete w.webkitSpeechRecognition; });
const line = () => document.querySelector(".tk")?.textContent ?? "";
async function say(words: string) {
  await s!.run("talk");
  if (s!.button("OK, listen")) await s!.press("OK, listen");
  await s!.act(async () => { Fake.last.hears(words); await new Promise((r) => setTimeout(r, 10)); });
}

describe("doing it by voice", () => {
  it("asks once before the browser listens, and does nothing until then", async () => {
    s = await showPart(<Talk />);
    await s.run("talk");
    expect(line()).toContain("Chrome sends it to Google");
    await s.press("OK, listen");
    expect(line()).toContain("Listening");
    await s.act(async () => { Fake.last.hears("bigger text"); await new Promise((r) => setTimeout(r, 10)); });
    await s.run("talk");
    expect(line()).toContain("Listening");
  });
  it("shows what was heard and done, and takes it back", async () => {
    s = await showPart(<Talk />);
    await say("bigger text");
    expect(line()).toContain("Heard “bigger text” → Bigger text");
    expect(s.saved).toContainEqual({ size: 21 });
    await s.press("Not that");
    expect(s.saved.at(-1)).toEqual({ size: 19 });
    expect(line()).toContain("Taken back");
  });
  it("offers what came near instead of doing it", async () => {
    s = await showPart(<Talk />);
    await say("smaler text");
    expect(s.saved).toEqual([]);
    await s.press("Smaller text");
    expect(s.saved).toContainEqual({ size: 17 });
  });
  it("sends a question only once it is confirmed, by a tap or by yes", async () => {
    const ask = vi.fn();
    s = await showPart(<Talk />);
    s.r.panel.ask = ask;
    await say("why does attention wander?");
    expect(line()).toContain("Ask the AI “why does attention wander?”");
    expect(ask).not.toHaveBeenCalled();
    await say("yes");
    expect(ask).toHaveBeenCalledWith("why does attention wander?");
  });
  it("says when the microphone is blocked", async () => {
    Fake.refuse = "not-allowed";
    s = await showPart(<Talk />);
    await s.run("talk");
    await s.press("OK, listen");
    await s.act(() => new Promise((r) => setTimeout(r, 10)));
    expect(line()).toContain("microphone is blocked");
  });
  it("has no button where the device can’t hear", async () => {
    delete w.webkitSpeechRecognition;
    s = await showPart(<Talk />);
    expect(s.r.can("talk")).toBe(false);
    expect(earsFor(false, {})).toBeNull();
  });
});
