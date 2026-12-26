// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, type AiRequest } from "../../../lib/ai";
import * as study from "../../../lib/study";
import { useReaderEvent } from "../../reader";
import { Check } from "../Check";
import { answered, box, buttons, cards, press, s, show, startClock, title, type, words } from "../test-check";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: false, share: "all" }, data: vi.fn() }));
vi.mock("../../../lib/ai", async (real) => ({ ...(await real<typeof import("../../../lib/ai")>()), useAiSettings: () => ai.settings, askData: ai.data }));

/** About “What helps”. The last idea and the second “mistake” rest on words that aren’t in the text. */
const TELLING = {
  got: ["Testing yourself helps"],
  missing: [
    { idea: "Spacing reviews out helps too.", quote: "A review after one day, another after three days" },
    { idea: "Something made up.", quote: "These words are nowhere in the text" },
  ],
  mistaken: [
    { said: "rereading is best", instead: "Trying to remember beats reading twice.", quote: "do better a week later than people who read the same page twice" },
    { said: "x", instead: "y", quote: "Nor are these words anywhere" },
  ],
  ask: "When did you last close the book?",
};
let understood: number[] = [];
function Levels() { useReaderEvent("understood", ({ level }) => { understood.push(level); }); return null; }
const open = async (o: Parameters<typeof show>[1] = {}) => { await show(<><Levels /><Check /></>, o); await s.run("teach"); };
const say = (text: string) => type(".ck-own", text);
const field = () => document.querySelector<HTMLTextAreaElement>(".ck-own")!.value;
const request = (): AiRequest => ai.data.mock.calls[0][1];
const withAi = (share = "all") => { ai.settings = { enabled: true, available: true, share }; };
const notes = async () => (await study.listKept(s.r.doc.id, "recall-note")).map((k) => k.data as { text: string; had?: number; of?: number });
const EXPLANATION = "Testing yourself helps, people who try to remember do better. Rereading is best.";

beforeEach(() => {
  startClock();
  understood = [];
  ai.settings = { enabled: true, available: false, share: "all" };
  ai.data.mockReset().mockResolvedValue({ data: TELLING, by: "Test" });
});
afterEach(async () => { await s.close(); vi.restoreAllMocks(); });

describe("explaining it back, without AI", () => {
  it("asks as a friend would, offers a way to begin, and asks for something before it looks", async () => {
    await open();
    expect(title()).toBe("Imagine a friend asks: what was that about?");
    expect(box()!.getAttribute("aria-label")).toBe("Explain it back");
    expect(box()!.textContent).not.toMatch(/sent|AI/);
    await press("How did I do?");
    expect(words("[role=alert]")).toBe("Say or write a sentence or two first.");
    await press("This part is about…");
    expect(field()).toBe("This part is about ");
    expect(buttons()).not.toContain("This part is about…");
    expect(ai.data).not.toHaveBeenCalled();
  });

  it("goes through the main points, says which were mentioned, and leaves the judging to the person", async () => {
    await open();
    await say(EXPLANATION);
    await press("How did I do?");
    expect(title()).toBe("Was this in what you said?");
    const hits: boolean[] = [];
    while (s.button("Had it")) {
      hits.push(!!document.querySelector(".tb-hit"));
      expect(s.button("Missed it")).toBeTruthy();
      await press("Had it");
    }
    expect(hits).toContain(true);
    expect(await notes()).toMatchObject([{ text: EXPLANATION, had: hits.length, of: hits.length }]);
    await press("Keep my explanation in my notepad");
    expect(s.opened.at(-1)).toContain("**My explanation of “What helps”**");

    // Another go stands beside the first one.
    await press("Try again");
    expect(field()).toBe("");
    expect(words(".tb-said p")).toBe(EXPLANATION);
    expect(understood).toEqual([5]);
    await say("Gaps.");
    await press("How did I do?");
    while (s.button("Missed it")) await press("Missed it");
    expect(words(".ck-step")).toContain(`Last time you had ${hits.length} of ${hits.length} points. This time 0 of`);
    await press("Go on reading");
    expect(understood).toEqual([5, 1]);
    expect(answered.filter((a) => !a.right).length).toBe(hits.length);
    expect((await notes()).map((n) => n.text).sort()).toEqual([EXPLANATION, "Gaps."].sort());
  });

  it("keeps what is written when the window is closed, and after the item is opened again", async () => {
    await open({ doc: { id: "teach-draft" } });
    await say("Half a thought");
    await press("Close explain it back");
    await s.run("teach");
    expect(field()).toBe("Half a thought");
    await s.close();
    await open({ doc: { id: "teach-draft" } });
    await s.act(() => {});
    expect(field()).toBe("Half a thought");
  });
});

describe("explaining it back, with AI", () => {
  it("says what is sent, then what they got, what is missing and what differs, each backed by the text", async () => {
    withAi();
    await open();
    expect(words(".tb-sends")).toBe("Your explanation and this part of the text are sent.");
    await say(EXPLANATION);
    await press("How did I do?");
    expect(request().prompt).toBe(`My explanation:\n\n${EXPLANATION}`);
    expect(request().context!.map((c) => c.text).join()).toContain("testing effect");
    expect(request().context!.map((c) => c.text).join()).not.toContain("patience");
    expect(title()).toBe("Here’s what you got");
    expect(words(".tb-got")).toBe("Testing yourself helps");
    expect(box()!.textContent).toContain("Spacing reviews out helps too.");
    expect(box()!.textContent).toContain("You said: rereading is best");
    expect(box()!.textContent).toContain("When did you last close the book?");
    expect(box()!.textContent).not.toMatch(/made up|great job/i);
    expect(answered.map((a) => a.right)).toEqual([true, false, false]);
    expect(understood).toEqual([2]);

    await press("Add what I missed to my flashcards");
    expect((await cards()).map((c) => c.source)).toEqual(["ai", "ai"]);
    expect(words(".tb-brought")).toBe("2 flashcards. They come back tomorrow. Undo");
    await press("Undo: don’t add them");
    expect(await cards()).toEqual([]);
    expect(s.button("Add what I missed to my flashcards")).toBeTruthy();

    await press("Try again");
    expect(field()).toBe("");
    expect(words(".tb-said summary")).toBe("What you said last time");
  });

  it("invents no praise when nothing was right", async () => {
    withAi();
    ai.data.mockResolvedValue({ data: { got: [], missing: [], mistaken: [], ask: "" }, by: "Test" });
    await open();
    await say("bananas");
    await press("How did I do?");
    expect(title()).toBe("That’s a different take from the text.");
    expect(understood).toEqual([]);
    await press("Show me the main points");
    expect(title()).toBe("Was this in what you said?");
  });

  it("sends a very long explanation whole, in two parts", async () => {
    withAi();
    await open();
    await say("testing helps ".repeat(500).trim());
    await press("How did I do?");
    const rest = request().context!.find((c) => c.label === "My explanation, continued")!;
    expect(request().prompt.length).toBeLessThanOrEqual(4000);
    expect(`${request().prompt} ${rest.text}`.match(/testing/g)).toHaveLength(500);
  });

  it("loses nothing when the AI fails, and can be compared without it", async () => {
    withAi();
    ai.data.mockRejectedValue(new AiError("limit", ""));
    await open();
    await say(EXPLANATION);
    await press("How did I do?");
    expect(box()!.textContent).toContain("today’s limit");
    await press("Compare it myself");
    expect(title()).toBe("Was this in what you said?");
    expect(words(".ck-wrote")).toContain(EXPLANATION);
  });

  it("sends nothing of an item kept away from AI, or more than selected words when that is the setting", async () => {
    withAi();
    await open({ doc: { noAi: true } });
    expect(words(".tb-sends")).toBe("You keep this item away from AI, so you compare it yourself.");
    await say(EXPLANATION);
    await press("How did I do?");
    expect(title()).toBe("Was this in what you said?");
    await s.close();
    withAi("passage");
    await open();
    expect(words(".tb-sends")).toBe("Your settings send only words you select, so you compare it yourself.");
    await say(EXPLANATION);
    await press("How did I do?");
    expect(ai.data).not.toHaveBeenCalled();
  });

  it("can be begun from the end of an ordinary check", async () => {
    await open({ doc: { id: "teach-after" } });
    await press("Close explain it back");
    await s.run("check");
    await press("Show me the main points");
    while (s.button("Had it")) await press("Had it");
    await press("Explain it back in your own words");
    expect(title()).toBe("Imagine a friend asks: what was that about?");
  });
});
