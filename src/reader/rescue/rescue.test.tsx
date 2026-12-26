// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiContext, AiRequest } from "../../lib/ai";
import type { Drawing } from "./arrange";
import type { Settings } from "../../lib/types";
import { listKept } from "../../lib/study";
import { useCommand, useReader, useReaderEvent, type CommandArg } from "../reader";
import { Full } from "../sheet";
import { SETTINGS, selectWords, showPart, type ShowOptions, type Shown } from "../test-reader";
import { Rescue } from "./Rescue";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: true, share: "all" }, ask: vi.fn(), data: vi.fn() }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings, askAi: ai.ask, askData: ai.data }));

const ARTICLE = `
<p>Everyone loses the thread now and then, and nobody likes to say so. You reach the bottom of a page and nothing on it has stayed with you.</p>
<h2>What attention does</h2>
<p>Attention works like a spotlight. It makes a small area bright, but it leaves the rest of the room in the dark.</p>
<p>Working memory is the other half of the story. It holds only a few ideas at once, perhaps four, and a long sentence can fill it.</p>
<h2>What helps</h2>
<p>Testing yourself is the strongest of these habits. Psychologists call this the testing effect, because testing changes what is remembered.</p>
<p>The secret at the end is patience. Nobody should know about patience before they get here.</p>`;
const DRAWING: Drawing = {
  kind: "map", title: "How attention works", says: "Attention is one light.", nodes: [{ id: "a", label: "Attention", note: "" }, { id: "b", label: "A spotlight", note: "Small and bright." }, { id: "c", label: "The dark", note: "" }],
  links: [{ from: "a", to: "b", label: "is like" }, { from: "a", to: "c", label: "leaves" }],
};

/** What the other parts of the reader were asked to do. */
let told: { id: string; arg: CommandArg }[] = [], helped: string[] = [], s: Shown | null = null, n = 0;
function Others({ teach }: { teach?: boolean }) {
  const { api, window: open } = useReader();
  const take = (id: "check" | "sentence" | "speed" | "listen") => useCommand(id, (arg) => { told.push({ id, arg }); if (id === "listen" && arg.offset !== undefined) api!.narrator.playAt(arg.offset); });
  take("check"); take("sentence"); take("speed"); take("listen");
  useReaderEvent("helped", (h) => { helped.push(h.kind); });
  return <>{teach && <Teach />}{open === "sentence" && <Full id="sentence" title="One sentence at a time"><p>…</p></Full>}</>;
}
function Teach() { useCommand("teach", (arg) => { told.push({ id: "teach", arg }); }); return null; }

type Options = ShowOptions & { teach?: boolean; /** The words at the line being read. */ at?: string };
/** Shows the part in an item of its own, so answers kept in one test aren't there in the next. */
async function show({ teach, at, ...o }: Options = {}): Promise<Shown> {
  s = await showPart(<><Others teach={teach} /><Rescue /></>, { html: ARTICLE, ...o, doc: { id: `rescue-${n++}`, ...o.doc } });
  if (at) readAt(at);
  return s;
}
const place = (words: string) => { const at = s!.api.text().indexOf(words); if (at < 0) throw new Error(`Not in the text: ${words}`); return at; };
/** Where the paragraph before these words ends. */
const until = (words: string) => place(words) - 1;
function readAt(words: string) { const at = place(words); s!.r.attention!.follow(() => at); }
const sheet = () => document.querySelector<HTMLElement>("[role=dialog].rx-sheet");
const title = () => sheet()?.querySelector("h2")?.textContent;
const said = () => sheet()?.textContent ?? "";
const texts = (css: string) => [...document.querySelectorAll<HTMLElement>(css)].map((e) => e.textContent!.replace(/\s+/g, " ").trim());
const sent = (call = 0): AiContext[] => (ai.ask.mock.calls[call]?.[0] as AiRequest).context!;
/** Looks again until it is so: kept answers come out of the database first. */
async function seen(check: () => void): Promise<void> {
  for (let i = 0; ; i++) {
    try { check(); return; } catch (e) { if (i > 40) throw e; }
    await s!.act(() => {});
  }
}
const answered = (words = "") => seen(() => expect(texts(".rp-answer")[0]).toContain(words));
const drawn = () => seen(() => expect(texts(".diagram h3")).toEqual(["How attention works"]));
const share = (how: Settings["ai"]["share"]) => { ai.settings = { ...ai.settings, share: how }; };

beforeEach(() => {
  told = []; helped = [];
  ai.settings = { enabled: true, available: true, share: "all" };
  ai.ask.mockReset().mockImplementation(async (req: AiRequest) => ({ text: `Answer to: ${req.prompt}`, modelName: "Test", sources: [] }));
  ai.data.mockReset().mockResolvedValue({ data: DRAWING, by: "Test" });
});
afterEach(async () => { await s?.close(); s = null; vi.restoreAllMocks(); });

describe("an item kept away from AI", () => {
  it("is explained, recapped and drawn from its own words only, and nothing of it is sent", async () => {
    await show({ at: "Psychologists call this", doc: { noAi: true } });
    for (const [tile, name] of [["I’m confused", "Explain this"], ["I forgot", "The story so far"], ["I can’t picture this", "As a picture"]]) {
      await s!.run("rescue"); await s!.press(new RegExp(`^${tile}`));
      await seen(() => expect(said()).toContain("You keep this item away from AI. Change this"));
      expect(title()).toBe(name);
      expect(said()).not.toContain("With AI");
      expect(sheet()!.querySelector<HTMLAnchorElement>(".rx-note a")!.getAttribute("href")).toMatch(/^#\/item\/rescue-\d+\?tab=edit$/);
      await s!.press("Close");
    }
    expect(ai.ask).not.toHaveBeenCalled();
    expect(ai.data).not.toHaveBeenCalled();
  });
});

describe("“What would help?”", () => {
  it("has the six answers, says what it is about, and can be used from the keyboard at once", async () => {
    for (const look of ["pocket", "studio"] as const) {
      await show({ look, size: look === "studio" ? "wide" : "phone", at: "It makes a small" });
      await s!.run("rescue");
      expect(title()).toBe("What would help?");
      expect(texts(".rx-tile")).toEqual([
        "I lost focusTake me back to where I understood.", "I’m confusedSimplify this passage.", "I’m boredSwitch to something interactive.",
        "I’m tiredRead it to me.", "I forgotRecap what happened.", "I can’t picture thisDraw it for me.",
      ]);
      expect(texts(".rescue-about")[0]).toMatch(/^About “Attention works like a spotlight\./);
      expect(document.activeElement?.textContent).toContain("I lost focus");
      expect(ai.ask).not.toHaveBeenCalled();
      await s!.close(); s = null;
    }
  });
  it("is about the selected words when there are some", async () => {
    await show({ at: "Everyone" });
    selectWords(s!.page, "a few ideas at once");
    await s!.run("rescue");
    expect(texts(".rescue-about")).toEqual(["About “a few ideas at once”"]);
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });
  it("still knows the words when the press on the button lets go of them", async () => {
    await show({ at: "Everyone" });
    const button = document.createElement("button");
    button.className = "help-btn"; document.body.append(button);
    selectWords(s!.page, "perhaps four");
    await s!.act(() => { button.dispatchEvent(new Event("pointerdown", { bubbles: true })); window.getSelection()!.removeAllRanges(); });
    await s!.run("rescue");
    expect(texts(".rescue-about")).toEqual(["About “perhaps four”"]);
    button.remove();
  });
  it("doesn't open over an item without text, but says why", async () => {
    await show({ html: "<figure><img src='data:,' alt=''></figure>" });
    await s!.run("rescue");
    expect(sheet()).toBeNull();
    expect(s!.toasts.map((t) => t.msg)).toEqual(["There’s no text here to help with"]);
  });
});

describe("“I lost focus”", () => {
  it("goes back to where they read steadily, and offers one sentence at a time from there", async () => {
    await show({ at: "Testing yourself" });
    vi.spyOn(s!.r.attention!, "steady").mockReturnValue(place("It makes a small"));
    const reveal = vi.spyOn(s!.api, "revealRange");
    await s!.run("rescue");
    await s!.press("I lost focus");
    expect(sheet()).toBeNull();
    expect(reveal).toHaveBeenCalledWith(place("Attention works"), until("Working memory"));
    expect(texts(".rx-offer")[0]).toContain("You were reading steadily up to here.");
    await s!.press("One sentence at a time");
    expect(told).toEqual([{ id: "sentence", arg: { offset: place("Attention works") } }]);
    expect(helped).toEqual(["focus"]);
  });
  it("goes to the start of the section when nothing better is known, and further back if they like", async () => {
    await show({ at: "The secret" });
    const reveal = vi.spyOn(s!.api, "revealRange");
    await s!.run("rescue");
    await s!.press("I lost focus");
    expect(reveal.mock.lastCall![0]).toBe(place("Testing yourself"));
    expect(texts(".rx-offer")[0]).toContain("“What helps” starts here.");
    await s!.press("Further back");
    expect(reveal.mock.lastCall![0]).toBe(place("Attention works"));
    await s!.press("Further back");
    expect(reveal.mock.lastCall![0]).toBe(place("Everyone"));
    expect(texts(".rx-offer")[0]).toContain("This is the beginning.");
    expect(s!.button("Further back")).toBeNull();
  });
});

describe("“I’m bored”", () => {
  it("shows three things to do instead, and the way back", async () => {
    await show({ at: "Working memory" });
    await s!.run("rescue");
    await s!.press("I’m bored");
    expect(title()).toBe("Something interactive");
    expect(texts(".rx-tile b")).toEqual(["Answer a few questions", "One sentence at a time", "Speed reading"]);
    expect(document.activeElement?.textContent).toContain("Answer a few questions");
    await s!.press("Back");
    expect(title()).toBe("What would help?");
    expect(document.activeElement?.textContent).toContain("I lost focus");
    await s!.press("I’m bored");
    await s!.press("Speed reading");
    expect(sheet()).toBeNull();
    expect(told).toEqual([{ id: "speed", arg: { offset: place("Working memory") } }]);
  });
  it("asks about this part, and offers to teach it back when something can do that", async () => {
    await show({ teach: true });
    await s!.run("rescue");
    await s!.press("I’m bored");
    await s!.press("Explain it back");
    await s!.run("rescue");
    await s!.press("I’m bored");
    await s!.press("Answer a few questions");
    expect(told).toEqual([{ id: "teach", arg: {} }, { id: "check", arg: { text: "questions" } }]);
    expect(helped).toEqual(["bored", "bored"]);
  });
});

describe("“I’m tired”", () => {
  it("reads aloud from here, in the tired way for this visit", async () => {
    await show({ at: "It holds only" });
    await s!.run("rescue");
    await s!.press("I’m tired");
    expect(told).toEqual([{ id: "listen", arg: { offset: place("Working memory") } }]);
    expect(s!.r.visit?.preset).toMatchObject({ id: "tired", start: "page" });
    expect(s!.saved).toEqual([]);
    expect(helped).toEqual(["tired"]);
  });
});

describe("Explain, with AI", () => {
  it("explains selected words at once, with the text read so far and nothing after it", async () => {
    await show({ at: "Working memory" });
    selectWords(s!.page, "a small area bright");
    await s!.run("explain");
    expect(title()).toBe("Explain this");
    expect(texts("blockquote")).toEqual(["a small area bright"]);
    await answered("Answer to: Say what the selected passage means in simpler words.");
    expect(texts(".ai-by")[0]).toContain("Written by AI (Test)");
    expect(ai.ask).toHaveBeenCalledTimes(1);
    expect((ai.ask.mock.calls[0][0] as AiRequest).task).toBe("explain");
    expect(sent()[0]).toMatchObject({ label: "Selected passage", text: "a small area bright" });
    expect(sent()[1].text).toContain("can fill it.");
    expect(JSON.stringify(sent())).not.toMatch(/Testing yourself|patience/);
  });
  it("explains the paragraph being read after “I’m confused”", async () => {
    await show({ at: "It holds only" });
    await s!.run("rescue");
    await s!.press("I’m confused");
    await answered();
    expect(sent()[0].text).toMatch(/^Working memory is .* fill it\.$/);
    expect(helped).toEqual(["confused"]);
  });
  it("has other ways to explain it, asks for each only once, and shows them again without a connection", async () => {
    await show({ at: "It holds only" });
    await s!.run("explain");
    await answered("in simpler words");
    expect(texts(".rescue-ways button")).toEqual(["Simpler", "Simpler still", "Give an example", "Like I’m 10", "Key words"]);
    await s!.press("Like I’m 10");
    await answered("curious ten-year-old");
    expect(texts(".rescue-ways [aria-pressed=true]")).toEqual(["Like I’m 10"]);
    await s!.press("Simpler");
    expect(texts(".rp-answer")[0]).toContain("in simpler words");
    expect(ai.ask).toHaveBeenCalledTimes(2);
    await s!.press("Got it");
    ai.settings = { ...ai.settings, available: false };
    await s!.run("explain");
    await answered("in simpler words");
    expect(s!.button("Give an example")).toHaveProperty("disabled", true);
    await s!.press("Like I’m 10");
    expect(texts(".rp-answer")[0]).toContain("curious ten-year-old");
    expect(ai.ask).toHaveBeenCalledTimes(2);
    expect((await listKept(s!.r.doc.id, "explain")).map((k) => k.key.split(":").slice(0, 2).join(":")).sort()).toEqual([`${place("Working memory")}:simple`, `${place("Working memory")}:ten`]);
  });
  it("sends only the words they picked when that is their choice", async () => {
    share("passage");
    await show({ at: "Working memory" });
    selectWords(s!.page, "a small area bright");
    await s!.run("explain");
    await answered();
    expect(sent()).toEqual([{ label: "Selected passage", title: "What attention does", text: "a small area bright" }]);
  });
  it("asks first when only picked words may be sent and none were", async () => {
    share("passage");
    await show({ at: "It holds only" });
    await s!.run("rescue");
    await s!.press("I’m confused");
    await seen(() => expect(said()).toContain("Only this paragraph is sent."));
    expect(ai.ask).not.toHaveBeenCalled();
    await s!.press("Explain this paragraph");
    await answered();
    expect(sent()).toHaveLength(1);
    expect(sent()[0].text).toMatch(/^Working memory is/);
  });
  it("says what went wrong, shows the passage in pieces meanwhile, and tries again", async () => {
    ai.ask.mockRejectedValueOnce(Object.assign(new Error("Check your connection."), { code: "network" }));
    await show({ at: "It holds only" });
    await s!.run("explain");
    await seen(() => expect(texts("[role=alert]")[0]).toContain("Couldn’t reach Paperdesk’s server"));
    expect(document.querySelector("details")!.open).toBe(true);
    expect(await listKept(s!.r.doc.id, "explain")).toEqual([]);
    await s!.press("Try again");
    await answered("in simpler words");
  });
  it("goes back to the answer they were reading when they stop another one", async () => {
    await show({ at: "It holds only" });
    await s!.run("explain");
    await answered("in simpler words");
    ai.ask.mockImplementationOnce((_req: AiRequest, soFar: (t: string) => void) => { soFar("An exam"); return new Promise(() => {}); });
    await s!.press("Give an example");
    await answered("An exam");
    expect(document.querySelector(".rescue-answer")!.getAttribute("aria-busy")).toBe("true");
    await s!.press("Stop");
    expect(texts(".rp-answer")[0]).toContain("in simpler words");
    expect(texts(".rescue-ways [aria-pressed=true]")).toEqual(["Simpler"]);
  });
  it("goes on to other paragraphs without asking by itself, skips headings, and leaves them there", async () => {
    await show({ at: "It holds only" });
    await s!.run("explain");
    await answered();
    await s!.press("Next paragraph");
    expect(texts("blockquote")[0]).toMatch(/^Testing yourself/);
    await seen(() => expect(s!.button("Explain this paragraph")).not.toBeNull());
    expect(ai.ask).toHaveBeenCalledTimes(1);
    expect(texts(".rx-top p")).toEqual(["What helps"]);
    await s!.press("Explain this paragraph");
    await answered();
    expect(sent(1)[0].text).toMatch(/^Testing yourself/);
    expect(JSON.stringify(sent(1))).not.toContain("patience");
    await s!.press("Previous paragraph");
    await answered("in simpler words");
    expect(ai.ask).toHaveBeenCalledTimes(2);
    await s!.press("Previous paragraph");
    await s!.press("Previous paragraph");
    expect(texts("blockquote")[0]).toMatch(/^Everyone loses/);
    expect(s!.button("Previous paragraph")).toHaveProperty("disabled", true);
    const reveal = vi.spyOn(s!.api, "revealRange");
    await s!.press("Got it");
    expect(reveal).toHaveBeenCalledWith(place("Everyone"), until("What attention does"));
  });
  it("has the passage in pieces under the answer, for who unfolds it", async () => {
    await show({ at: "It holds only" });
    await s!.run("explain");
    await answered();
    expect(texts(".rescue-pieces li")).toEqual([]);
    await s!.act(() => { document.querySelector<HTMLDetailsElement>(".rescue-more")!.open = true; });
    await seen(() => expect(texts(".rescue-pieces li")[0]).toBe("Working memory is the other half of the story."));
    await s!.press("Read it slowly");
    expect(s!.api.narrator.state().playing).toBe(true);
    // Folding it away takes the button to stop with it, so it stops.
    await s!.act(() => { document.querySelector<HTMLDetailsElement>(".rescue-more")!.open = false; });
    await seen(() => expect(s!.api.narrator.state().playing).toBe(false));
  });
  it("lights the passage up when they are back on the page, and moves nothing", async () => {
    await show({ at: "It holds only" });
    await s!.run("explain");
    const flash = vi.spyOn(s!.api, "flash"), reveal = vi.spyOn(s!.api, "revealRange");
    await s!.press("Got it");
    expect(flash.mock.calls[0][0]).toMatchObject({ start: place("Working memory") });
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe("What they keep from an explanation", () => {
  const CORAL = "coral"; // The colour for confusing passages (meanings.ts).
  it("is a note on the passage that says an AI wrote it", async () => {
    await show({ at: "It holds only" });
    await s!.run("explain");
    await answered();
    await s!.press("Save as a note on this passage");
    expect(s!.ops).toHaveLength(1);
    expect(s!.r.list).toMatchObject([{ color: CORAL, start: place("Working memory"), note: expect.stringMatching(/^In simpler words \(written by AI\):\nAnswer to: /) }]);
    expect(s!.button("Saved as a note on this passage")).toHaveProperty("disabled", true);
    await s!.press("Give an example");
    await answered("one example");
    await s!.press("Save as a note on this passage");
    expect(s!.r.list).toHaveLength(1);
    expect(s!.r.list[0].note).toMatch(/^In simpler words[^]*\n\nAn example \(written by AI\):/);
  });
  it("goes below their own note when they highlighted it already", async () => {
    await show({ at: "It holds only", highlights: [{ id: "mine", docId: "x", start: 0, end: 0, text: "Working memory is the other half of the story. It holds only a few ideas at once, perhaps four, and a long sentence can fill it.", prefix: "", suffix: "", section: "", color: "blue", note: "Look this up", created: 1, updatedAt: 1, deleted: false }] });
    await s!.run("explain");
    await answered();
    await s!.press("Save as a note on this passage");
    expect(s!.r.list).toMatchObject([{ id: "mine", color: "blue", note: expect.stringMatching(/^Look this up\n\nIn simpler words/) }]);
  });
  it("can be the passage itself, to clear up later, and that can be undone", async () => {
    await show({ at: "It holds only" });
    await s!.run("explain");
    await s!.press("Keep it to clear up later");
    expect(sheet()).toBeNull();
    expect(s!.r.list).toMatchObject([{ color: CORAL, note: "", start: place("Working memory") }]);
    await s!.run("explain");
    expect(s!.button("Keep it to clear up later")).toBeNull();
    await s!.press("Got it");
    await s!.act(() => s!.toasts[0].action!.run());
    expect(s!.r.list).toEqual([]);
  });
});

describe("Explain, without AI", () => {
  beforeEach(() => { ai.settings = { ...ai.settings, available: false }; });
  it("cuts the passage into short pieces, marks its key words, and gives the sentence before it", async () => {
    await show({ at: "It makes a small" });
    await s!.run("explain");
    expect(texts(".rescue-pieces li")).toEqual(["Attention works like a spotlight.", "It makes a small area bright, but it leaves the rest of the room in the dark."]);
    expect(texts(".rescue-pieces li:last-child span")).toEqual(["It makes a small area bright,", "but it leaves the rest of the room in the dark."]);
    expect(document.querySelector(".rescue-pieces b")).not.toBeNull();
    expect(document.querySelector(".rescue-before")).toBeNull(); // It begins the section.
    await s!.press("Next paragraph");
    expect(texts(".rescue-before")[0]).toMatch(/^Just before thisIt makes a small area bright/);
    await seen(() => expect(said()).toContain("AI isn’t set up on this Paperdesk’s server."));
    expect(document.querySelector<HTMLAnchorElement>(".rx-note a")!.getAttribute("href")).toBe("#/settings?section=ai");
    expect(ai.ask).not.toHaveBeenCalled();
  });
  it("reads just this passage aloud, slowly, and then gives their own speed back", async () => {
    await show({ at: "It makes a small" });
    const voice = s!.api.narrator;
    await s!.act(() => voice.setRate(1.5));
    await s!.run("explain");
    await s!.press("Read it slowly");
    // Not as a command: a window underneath would take that for "read on".
    expect(told.map((t) => t.id)).not.toContain("listen");
    expect(voice.state()).toMatchObject({ playing: true, rate: 0.75 });
    expect(voice.state().sentence![0]).toBe(place("Attention works"));
    vi.spyOn(voice, "at").mockReturnValue([place("Working memory"), place("Working memory") + 7]);
    await s!.act(() => voice.playAt(place("Working memory")));
    expect(voice.state()).toMatchObject({ playing: false, rate: 1.5 });
    expect(s!.button("Read it slowly")).not.toBeNull();
  });
  it("shows the words of a table cell or a caption, and says that the voice passes a table over", async () => {
    await show({ html: `<p>Who took part, in short.</p><table><tbody><tr><th>Day</th><th>Readers</th></tr><tr><td>Day 1</td><td>25</td></tr></tbody></table><p>The paragraph after it.</p><figure><figcaption>Under the picture.</figcaption></figure>` });
    await s!.run("explain", { offset: place("Readers"), end: place("Readers") + 7 });
    await s!.press("Read it slowly");
    expect(s!.api.narrator.state().playing).toBe(false);
    expect(said()).toContain("The voice doesn’t read tables");
    await s!.press("Got it");
    await s!.run("explain", { offset: place("Under the"), end: place("Under the") + 9 });
    expect(said()).toContain("Under the");
    expect(said()).not.toContain("The voice doesn’t read tables");
  });
  it("stops reading when they press it again, go on to another paragraph, or leave", async () => {
    await show({ at: "It makes a small" });
    const voice = s!.api.narrator;
    await s!.run("explain");
    for (const stop of ["Stop reading", "Next paragraph", "Got it"]) {
      await s!.press("Read it slowly");
      expect(voice.state().playing).toBe(true);
      await s!.press(stop);
      expect(voice.state()).toMatchObject({ playing: false, rate: 1 });
    }
  });
});

describe("The story so far", () => {
  it("tells it from what was read, with a way to each place, before anyone asks the AI", async () => {
    await show({ at: "Testing yourself", highlights: [{ id: "h", docId: "x", start: 0, end: 0, text: "a small area bright", prefix: "", suffix: "", section: "", color: "yellow", note: "", created: 1, updatedAt: 1, deleted: false }] });
    await s!.run("rescue");
    await s!.press("I forgot");
    expect(title()).toBe("The story so far");
    expect(texts(".rx-top p")[0]).toBe("You’re in “What helps”, about 1 minute in.");
    expect(texts(".rx-group h3")).toEqual(["What you marked", "Before that: What attention does", "The part you’re in: What helps"]);
    expect(texts(".rescue-mark")).toEqual(["Important"]);
    expect(said()).not.toContain("patience");
    expect(ai.ask).not.toHaveBeenCalled();
    const reveal = vi.spyOn(s!.api, "revealRange");
    await s!.press(/^Attention works|^It makes a small|^Working memory is/);
    expect(sheet()).toBeNull();
    expect(reveal).toHaveBeenCalled();
  });
  it("is written by the AI when they ask, from what was read only, and kept", async () => {
    await show({ at: "Testing yourself" });
    await s!.run("recap");
    await seen(() => expect(s!.button("Write me a recap")).not.toBeNull());
    await s!.press("Write me a recap");
    await answered();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ label: expect.stringMatching(/^What has been read so far \(reader is \d+% in\)$/) });
    expect(sent()[0].text).toMatch(/what is remembered\.\s*$/);
    await s!.press("Go on reading");
    ai.settings = { ...ai.settings, available: false };
    await s!.run("recap");
    await answered();
    expect(s!.button("Write it again")).toBeNull();
    await s!.press("Go on reading");
    // Earlier in the text it would give away what comes next.
    readAt("Everyone");
    await s!.run("recap");
    expect(texts(".rp-answer")).toEqual([]);
    expect(ai.ask).toHaveBeenCalledTimes(1);
  });
  it("keeps the recap that was there when writing it again doesn't work", async () => {
    await show({ at: "Testing yourself" });
    await s!.run("recap");
    await seen(() => expect(s!.button("Write me a recap")).not.toBeNull());
    await s!.press("Write me a recap");
    await answered();
    ai.ask.mockRejectedValueOnce(Object.assign(new Error("No."), { code: "network" }));
    await s!.press("Write it again");
    await seen(() => expect(texts("[role=alert]")).toHaveLength(1));
    expect(texts(".rp-answer")).toHaveLength(1);
    ai.ask.mockResolvedValueOnce({ text: "A better one.", modelName: "Test", sources: [] });
    await s!.press("Try again");
    await answered("A better one.");
    expect((await listKept(s!.r.doc.id, "recap")).map((k) => k.data)).toEqual(["A better one."]);
  });
  it("doesn't offer the AI what may not be sent, and says so", async () => {
    share("passage");
    await show({ at: "Testing yourself" });
    await s!.run("recap");
    await seen(() => expect(said()).toContain("Your settings send only words you pick"));
    expect(s!.button("Write me a recap")).toBeNull();
  });
  it("says so when there is hardly anything to look back on", async () => {
    await show({ at: "Everyone" });
    await s!.run("recap");
    expect(said()).toContain("There isn’t much to look back on yet.");
    await s!.press("Go on reading");
    expect(sheet()).toBeNull();
  });
});

describe("As a picture", () => {
  it("is drawn at once after “Draw it for me”, can be read as a list, and is kept", async () => {
    await show({ at: "It makes a small" });
    await s!.run("rescue");
    await s!.press("I can’t picture this");
    await drawn();
    expect(ai.data).toHaveBeenCalledTimes(1);
    expect(ai.data.mock.calls[0][0]).toBe("visual");
    expect(JSON.stringify(ai.data.mock.calls[0][1])).not.toMatch(/Testing yourself|patience/);
    expect(document.querySelectorAll(".diagram-box")).toHaveLength(3);
    expect(texts(".diagram-heard > ul > li > b")).toEqual(["Attention"]);
    await s!.press("Read as a list");
    expect(document.querySelector(".diagram-view svg")).toBeNull();
    expect(texts(".diagram-list li li b")).toEqual(["A spotlight", "The dark"]);
    await s!.press("Show the drawing");
    expect(document.querySelector(".diagram-view svg")).not.toBeNull();
    await s!.press("Close");
    ai.settings = { ...ai.settings, available: false };
    await s!.run("visual");
    await drawn();
    expect(ai.data).toHaveBeenCalledTimes(1);
    expect(helped).toEqual(["picture"]);
  });
  it("waits for a press when it was opened some other way, and draws the part when asked to", async () => {
    await show({ at: "It holds only" });
    await s!.run("visual");
    await seen(() => expect(s!.button("Draw this paragraph")).not.toBeNull());
    expect(ai.data).not.toHaveBeenCalled();
    await s!.press("This part so far");
    await seen(() => expect(s!.button("Draw this part")).not.toBeNull());
    await s!.press("Draw this part");
    await drawn();
    const { context } = ai.data.mock.calls[0][1] as AiRequest;
    expect(context).toHaveLength(1);
    expect(context![0].text).toMatch(/^Attention works[^]*can fill it\.$/);
  });
  it("sends only the paragraph, and only when they press for it, if that is their choice", async () => {
    share("passage");
    await show({ at: "It holds only" });
    await s!.run("rescue");
    await s!.press("I can’t picture this");
    await seen(() => expect(s!.button("Draw this paragraph")).not.toBeNull());
    expect(ai.data).not.toHaveBeenCalled();
    expect(s!.button("This part so far")).toBeNull();
    await s!.press("Draw this paragraph");
    await drawn();
    expect((ai.data.mock.calls[0][1] as AiRequest).context).toHaveLength(1);
  });
  it("doesn't offer to send a whole part then either when the AI turns up while they look at it", async () => {
    share("passage");
    ai.settings = { ...ai.settings, available: false };
    await show({ at: "It holds only" });
    await s!.run("visual");
    await s!.press("This part so far");
    expect(texts(".rescue-about")).toEqual(["What attention does"]);
    ai.settings = { ...ai.settings, available: true };
    await s!.act(() => s!.r.offer({ id: "any", text: "Something changes on the page.", actions: [] }));
    await seen(() => expect(s!.button("Draw this paragraph")).not.toBeNull());
    expect([s!.button("Draw this part"), s!.button("This part so far")]).toEqual([null, null]);
    expect(texts(".rescue-about")[0]).toMatch(/^“Working memory/);
    expect(ai.data).not.toHaveBeenCalled();
  });
  it("draws the text's own sentences when the AI comes back with nothing to draw, and doesn't keep to that", async () => {
    ai.data.mockResolvedValueOnce({ data: { ...DRAWING, nodes: [], links: [] }, by: "Test" });
    await show({ at: "It holds only" });
    await s!.run("visual");
    await seen(() => expect(s!.button("Draw this paragraph")).not.toBeNull());
    await s!.press("Draw this paragraph");
    await seen(() => expect(texts("[role=alert]")[0]).toContain("The AI found nothing to draw here."));
    expect(document.querySelectorAll(".diagram-box").length).toBeGreaterThan(2);
    await s!.press("Try again");
    await drawn();
    expect(ai.data).toHaveBeenCalledTimes(2);
  });
  it("brings the drawing back when drawing it again fails or is stopped", async () => {
    await show({ at: "It holds only" });
    await s!.run("visual");
    await seen(() => expect(s!.button("Draw this paragraph")).not.toBeNull());
    await s!.press("Draw this paragraph");
    await drawn();
    ai.data.mockRejectedValueOnce(Object.assign(new Error("No."), { code: "network" }));
    await s!.press("Draw it again");
    await seen(() => expect(texts("[role=alert]")).toHaveLength(1));
    expect(texts(".diagram h3")).toEqual(["How attention works"]);
    ai.data.mockImplementationOnce(() => new Promise(() => {}));
    await s!.press("Try again");
    await seen(() => expect(s!.button("Stop")).not.toBeNull());
    await s!.press("Stop");
    expect(texts(".diagram h3")).toEqual(["How attention works"]);
  });
  it("without AI shows the text's own sentences around the title of the part", async () => {
    ai.settings = { ...ai.settings, enabled: false };
    await show({ at: "It holds only" });
    await s!.run("visual");
    await seen(() => expect(texts(".diagram-heard > ul > li > b")).toEqual(["What attention does"]));
    expect(said()).toContain("AI is switched off in Settings.");
    await s!.press("This part so far");
    await seen(() => expect(texts(".diagram-heard").join()).toContain("Attention works like a spotlight."));
    expect(texts(".diagram-heard").join()).not.toContain("Testing yourself");
  });
  it("says so when there is too little to draw", async () => {
    ai.settings = { ...ai.settings, available: false };
    await show({ html: "<p>Tea is good.</p>" });
    await s!.run("visual");
    await seen(() => expect(said()).toContain("There’s too little here to draw."));
  });
});

describe("Together with the rest of the reader", () => {
  it("goes back to the window it was opened from", async () => {
    await show({ at: "It holds only" });
    await s!.act(() => s!.r.setSheet("sentence"));
    const reveal = vi.spyOn(s!.api, "revealRange"), flash = vi.spyOn(s!.api, "flash");
    await s!.run("explain", { offset: place("Testing yourself"), end: place("The secret") });
    expect([s!.r.sheet, s!.r.window]).toEqual(["explain", "sentence"]);
    await answered();
    expect(sent()[0].text).toMatch(/^Testing yourself/);
    await s!.press("Got it");
    expect([s!.r.sheet, s!.r.window]).toEqual(["sentence", "sentence"]);
    expect([reveal.mock.calls, flash.mock.calls]).toEqual([[], []]);
    readAt("Testing yourself");
    await s!.run("recap");
    await s!.press(/^Working memory is|^It holds only|^Attention works|^It makes a small/);
    expect([s!.r.sheet, s!.r.window]).toEqual([null, null]);
    expect(reveal).toHaveBeenCalledTimes(1);
  });
  it("lets the voice wait while a sheet is open, and go on from there", async () => {
    await show({ at: "It holds only" });
    const voice = s!.api.narrator;
    await s!.act(() => voice.playAt(place("Working memory")));
    await s!.run("explain");
    expect(voice.state().playing).toBe(false);
    await s!.press("Got it");
    expect(voice.state().playing).toBe(true);
    await s!.run("rescue");
    expect(voice.state().playing).toBe(false);
    await s!.press("I lost focus");
    expect(voice.state().playing).toBe(false);
    await s!.act(() => voice.stop());
  });
  it("puts “Explain” on the button row for selected words", async () => {
    await show();
    expect(SETTINGS.ai.enabled).toBe(true);
    selectWords(s!.page, "a small area bright");
    await s!.act(() => document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })));
    await vi.waitFor(() => expect(document.querySelector('.kit-toolbar [data-extra="main"] [data-act="explain"]')).not.toBeNull());
    await s!.act(() => document.querySelector<HTMLElement>('.kit-toolbar [data-act="explain"]')!.click());
    expect(texts("blockquote")).toEqual(["a small area bright"]);
    await answered();
    expect(sent()[0].text).toBe("a small area bright");
  });
});

describe("whole passages and whole answers", () => {
  const ROWS = `<p>Who took part.</p><table><tbody><tr><th>Day</th><th>Readers</th></tr><tr><td>Day 1</td><td>25</td></tr><tr><td>Day 2</td><td>23</td></tr></tbody></table><p>The paragraph after it.</p>`;

  it("explains the table someone is looking at, not the paragraph after it", async () => {
    await show({ html: ROWS, at: "Day 1" });
    await s!.run("explain");
    await answered();
    expect(sent()[0].text).toBe("Day | Readers\nDay 1 | 25\nDay 2 | 23");
    expect(said()).toContain("The table");
    await s!.press("Next paragraph");
    expect(texts("blockquote")).toEqual(["The paragraph after it."]);
    await s!.press("Previous paragraph");
    expect(texts("blockquote")[0]).toContain("Day 1 | 25");
    await s!.press("Previous paragraph");
    expect(texts("blockquote")).toEqual(["Who took part."]);
  });
  it("sends the rest of the sentence when the words picked are below the line being read", async () => {
    await show({ at: "Everyone" });
    selectWords(s!.page, "a few ideas");
    await s!.run("explain");
    await answered();
    expect(sent()[1].text).toContain("a long sentence can fill it.");
    expect(sent()[1].text).not.toContain("Testing yourself");
  });
  it("says that an answer was cut short, doesn't keep it, and writes it again when asked", async () => {
    ai.ask.mockResolvedValueOnce({ text: "Your eyes go on but", modelName: "Test", sources: [], incomplete: true });
    await show({ at: "It holds only" });
    await s!.run("explain");
    await answered("Your eyes go on but");
    expect(said()).toContain("This was cut short.");
    expect(await listKept(s!.r.doc.id, "explain")).toEqual([]);
    await s!.press("Write it again");
    await answered("in simpler words");
    expect(said()).not.toContain("This was cut short.");
    expect(await listKept(s!.r.doc.id, "explain")).toHaveLength(1);
  });
  it("takes a paragraph at a time from a table cell too tall to explain whole", async () => {
    const lines = Array.from({ length: 120 }, (_, i) => `Line ${i + 1} of the newsletter goes on about one particular thing for a while, so that it fills the screen of whoever reads it through.`);
    for (const cell of [lines.map((l) => `<p>${l}</p>`).join(""), lines.join("<br><br>")]) {
      await show({ html: `<table><tbody><tr><td>News</td></tr><tr><td>${cell}</td></tr></tbody></table><p>After it all.</p>`, at: "Line 60 " });
      await s!.run("explain");
      await answered();
      expect(sent(ai.ask.mock.calls.length - 1)[0].text).toBe(lines[59]);
      expect(said()).not.toContain("The table");
      // Nothing from further down than the reading place goes along.
      expect(JSON.stringify(sent(ai.ask.mock.calls.length - 1))).not.toContain("Line 61 ");
      await s!.press("Next paragraph");
      expect(texts("blockquote")).toEqual([lines[60]]);
      await s!.press("Previous paragraph");
      await s!.press("Previous paragraph");
      expect(texts("blockquote")).toEqual([lines[58]]);
      await s!.close();
      s = null;
    }
  });
  it("shows such a paragraph one idea at a time without AI", async () => {
    ai.settings = { ...ai.settings, available: false };
    const line = "This is a sentence inside the one big cell of the page. ";
    await show({ html: `<table><tbody><tr><td><p>${line.repeat(3)}</p><p>${line.repeat(250)}</p></td></tr></tbody></table>`, at: "This is" });
    await s!.run("explain");
    await seen(() => expect(texts(".rescue-pieces li")).toEqual([line.trim(), line.trim(), line.trim()]));
  });
});
