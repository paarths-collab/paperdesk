// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, type AiRequest } from "../../lib/ai";
import { db } from "../../lib/db";
import { moodOf } from "../../lib/presets";
import { firstReview } from "../../lib/recall";
import * as study from "../../lib/study";
import { selectWords, SETTINGS, typeInto } from "../test-reader";
import { Check } from "./Check";
import { about, answered, atTheTop, box, buttons, cards, DIGEST, hidden, key, later, mark, press, QUIZ, readAloud, s, seen, show, startClock, title, type, words } from "./test-check";

const ai = vi.hoisted(() => ({ settings: { enabled: true, available: false, share: "all" }, data: vi.fn() }));
vi.mock("../../lib/ai", async (real) => ({ ...(await real<typeof import("../../lib/ai")>()), useAiSettings: () => ai.settings, askData: ai.data }));

beforeEach(() => {
  startClock();
  ai.settings = { enabled: true, available: false, share: "all" };
  ai.data.mockReset().mockImplementation(async (task: string) => ({ data: task === "quiz" ? QUIZ : DIGEST, by: "Test" }));
});
afterEach(async () => { await s.close(); vi.restoreAllMocks(); });

const withAi = (share = "all") => { ai.settings = { enabled: true, available: true, share }; };
const request = (call = 0): AiRequest => ai.data.mock.calls[call][1];
const about_ = () => [...document.querySelectorAll(".ck-about option")].map((o) => o.textContent);
const pick = (value: string) => s.act(() => typeInto(document.querySelector(".ck-about select"), value));
const kept = (kind: string) => study.listKept(s.r.doc.id, kind);
/** Answers everything that is asked the same way, to the end. */
const all = async (name: "Had it" | "Missed it") => { for (let i = 0; i < 9 && s.button(name); i++) await press(name); };

describe("the three steps, without AI", () => {
  it("asks first, then shows the main points of the part just read, and brings back what was missed", async () => {
    await show(<Check />);
    expect(await s.run("check")).toBe(true);
    expect(title()).toBe("What do you remember?");
    expect(about_()).toEqual(["“What helps”", "Everything so far"]);
    expect(s.button("Ask me questions instead")!.querySelector("svg")).toBeNull(); // no AI, so no sign of it
    await type(".ck-own", "Testing yourself helps.\nSo do gaps.");
    await press("Show me the main points");
    expect(title()).toBe("Did you remember this?");
    expect(words(".ck-at")).toBe("1 of 3");
    expect(words(".ck-wrote")).toBe("You wrote Testing yourself helps. So do gaps.");
    const point = words(".ck-point");
    expect(s.api.text()).toContain(point);
    expect(s.api.text().indexOf(point)).toBeGreaterThan(s.api.text().indexOf("What helps"));
    expect(box()!.textContent).not.toMatch(/AI|patience/i); // nothing from further on, and no AI in it

    await press("Missed it");
    expect(await cards()).toMatchObject([{ source: "auto", context: point, due: firstReview(Date.now()).due }]);
    expect(answered).toEqual([]); // it may still be a slip
    await all("Had it");
    expect(title()).toBe("You remembered 2 of 3.");
    expect(words(".ck-lead")).toBe("The missed one will come back tomorrow. Undo");
    expect(answered).toEqual([]); // until this is left, the last one may be taken back as well

    expect(await kept("recall-note")).toMatchObject([{ data: { text: "Testing yourself helps.\nSo do gaps.", section: "What helps" }, by: "" }]);
    await press("Add what you wrote to your notepad");
    expect(s.opened).toEqual(["clip: **What I remember of “What helps”**\n\nTesting yourself helps.\n\nSo do gaps."]); // each line stays a line
    expect(s.button("It’s in your notepad")).toBeTruthy();

    await press("Undo: don’t bring it back");
    expect(words(".ck-lead")).toBe("All right, it won’t come back.");
    expect(await cards()).toEqual([]);
    await press("Go on reading");
    expect(box()).toBeNull();
    expect(answered).toEqual([false, true, true].map((right) => ({ right, section: "What helps" })));
    expect(ai.data).not.toHaveBeenCalled();
  });

  it("offers to undo only what it can take back, when the same points are missed again", async () => {
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    await all("Missed it");
    const made = await cards();
    expect(made).toHaveLength(3);

    // All there already: they come back, and there is nothing to undo.
    await press("Close quick check");
    await s.run("check");
    await press("Show me the main points");
    await all("Missed it");
    expect(words(".ck-lead")).toBe("The 3 missed ones will come back tomorrow.");
    expect(await cards()).toHaveLength(3);

    // One card is gone, so it is made anew: Undo takes that one away and leaves the other two.
    await study.removeCard(made[0].id);
    await press("Close quick check");
    await s.run("check");
    await press("Show me the main points");
    await all("Missed it");
    expect(words(".ck-lead")).toBe("The 3 missed ones will come back tomorrow. Undo");
    expect(await cards()).toHaveLength(3);
    await press("Undo: don’t bring it back");
    expect(words(".ck-lead")).toBe("2 of them will come back tomorrow.");
    expect((await cards()).map((c) => c.id).sort()).toEqual(made.slice(1).map((c) => c.id).sort());
  });

  it("takes back the card that two points on one sentence share", async () => {
    withAi();
    const same = DIGEST.points[0];
    ai.data.mockResolvedValue({ data: { ...DIGEST, points: [same, { ...same, text: "Said another way." }] }, by: "Test" });
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    await press("Let AI sum it up instead");
    await all("Missed it");
    expect(await cards()).toHaveLength(1);
    await press("Undo: don’t bring them back");
    expect(words(".ck-lead")).toBe("All right, they won’t come back.");
    expect(await cards()).toEqual([]);
  });

  it("takes a slip back, with the card it made", async () => {
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    expect(s.button("Undo the last answer")).toBeNull();
    const point = words(".ck-point");
    await press("Missed it");
    expect(await cards()).toHaveLength(1);
    await press("Undo the last answer");
    expect(words(".ck-point")).toBe(point);
    expect(await cards()).toEqual([]);
    await all("Had it");
    expect(title()).toBe("You remembered all 3.");
    // The last one as well.
    await press("Undo the last answer");
    await press("Missed it");
    expect(title()).toBe("You remembered 2 of 3.");
    expect(await cards()).toHaveLength(1);
    await s.close(); // also when the item is closed, the others hear how it went
    expect(answered.map((a) => a.right)).toEqual([true, true, false]);
  });

  it("asks questions made of the text’s own sentences, and judges the words kindly", async () => {
    await show(<Check />);
    await s.run("check");
    await press("Ask me questions instead");
    expect(words(".ck-at")).toBe("1 of 4");
    // A slip of the finger: the last two letters swapped, and in capitals.
    const first = hidden(), slip = (first.slice(0, -2) + first.slice(-1) + first.slice(-2, -1)).toUpperCase();
    expect(s.button("Show me")).toBeTruthy();
    await type(".pc-gap", slip);
    await press("Check it");
    expect(words(".pc-said")).toBe(`Right, but for a letter. You wrote “${slip}”.`);
    await press("Next");
    // Something else: said without a telling-off, and the person has the last word.
    await type(".pc-gap", "bananas");
    await press("Check it");
    expect(words(".pc-said")).toBe("Not this time. You wrote “bananas”.");
    await press("I had it");
    // Just looking.
    const third = hidden();
    await press("Show me");
    expect(words(".pc-ask mark")).toBe(third);
    await press("Missed it");
    await type(".pc-gap", "bananas");
    await press("Check it");
    await press("Next");
    expect(title()).toBe("You remembered 2 of 4.");
    expect(words(".ck-lead")).toBe("The 2 missed ones will come back tomorrow. Undo");
    expect((await cards()).map((c) => c.kind)).toEqual(["cloze", "cloze"]);
    // The next one is another; only when there is nothing else left do they come again.
    await press("More questions");
    expect(words(".ck-at")).toBe("1 of 1");
    expect([first, third]).not.toContain(hidden());
    await press("Show me");
    await press("Had it");
    expect(title()).toBe("You remembered it.");
    await press("Ask me again");
    expect(hidden()).toBe(first);
  });

  it("lets someone choose what it is about", async () => {
    await show(<Check />, { highlights: [mark("h1", "spotlight"), mark("h2", "Psychologists call this the testing effect")] });
    await s.run("check");
    expect(about_()).toEqual(["“What helps”", "Everything so far", "Your 2 highlights"]);
    await type(".ck-own", "about this section");
    await pick("marks");
    expect(document.querySelector<HTMLTextAreaElement>(".ck-own")!.value).toBe("");
    await press("Show me the main points");
    expect(about()).toBe("Your 2 highlights");
    expect(words(".ck-point")).toBe("Attention works like a spotlight.");
    await press("Missed it");
    expect(await cards()).toMatchObject([{ highlightId: "h1", front: "Attention works like a {{spotlight}}." }]);
    await press("Had it");
    await pick("here");
    expect(title()).toBe("What do you remember?");
    expect(document.querySelector<HTMLTextAreaElement>(".ck-own")!.value).toBe("about this section");
  });

  it("never loses what someone wrote, however they go on", async () => {
    const field = () => document.querySelector<HTMLTextAreaElement>(".ck-own")!.value, notes = async () => (await kept("recall-note")).map((k) => (k.data as { text: string }).text);
    await show(<Check />);
    await s.run("check");
    await type(".ck-own", "Testing yourself");
    // Closed by mistake: it is kept, and there to go on with.
    await key("Escape");
    expect(await notes()).toEqual(["Testing yourself"]);
    await s.run("check");
    expect(field()).toBe("Testing yourself");
    await type(".ck-own", "Testing yourself, and gaps");
    await pick("all");
    expect(field()).toBe("");
    expect(await notes()).toEqual(["Testing yourself, and gaps"]);
    await type(".ck-own", "Attention is a spotlight");
    await press("Ask me questions instead");
    expect((await notes()).sort()).toEqual(["Attention is a spotlight", "Testing yourself, and gaps"]);
    // Once it was used, the next time begins with an empty field again. What was only left for another part is still being written.
    await key("Escape");
    await s.run("check");
    expect(field()).toBe("Testing yourself, and gaps");
    await pick("all");
    expect(field()).toBe("");
    // It begins with what they were writing about, whatever that was.
    await type(".ck-own", "Three things");
    await key("Escape");
    await s.run("check");
    expect([about(), field()]).toEqual(["Everything so far", "Three things"]);
  });

  it("doesn’t take words about one passage for words about another", async () => {
    const field = () => document.querySelector<HTMLTextAreaElement>(".ck-own")!.value;
    const select = (words: string) => s.act(() => selectWords(s.page, words));
    await show(<Check />);
    await select("It holds only a few ideas at once, perhaps four, and a long sentence with several clauses can fill it before the sentence is finished.");
    await s.run("check");
    await type(".ck-own", "About four ideas");
    await key("Escape");
    await select("People who close the book and try to remember do better a week later");
    await s.run("check");
    expect([about(), field()]).toEqual(["The words you selected", ""]);
    await key("Escape");
    // Selected words come first, also when something else was being written about.
    await s.act(() => window.getSelection()!.removeAllRanges());
    await s.run("check");
    await type(".ck-own", "Testing yourself");
    await key("Escape");
    await select("People who close the book and try to remember do better a week later");
    await s.run("check");
    expect([about(), field()]).toEqual(["The words you selected", ""]);
    await pick("here");
    expect(field()).toBe("Testing yourself");
  });

  it("asks about the words that are selected", async () => {
    await show(<Check />);
    await s.act(() => selectWords(s.page, "It holds only a few ideas at once, perhaps four, and a long sentence with several clauses can fill it before the sentence is finished."));
    await s.run("check");
    expect(about()).toBe("The words you selected");
    await press("Show me the main points");
    expect(words(".ck-point")).toContain("It holds only a few ideas at once");
  });

  it("goes back to the beginning when there is nothing to remember yet", async () => {
    await show(<Check />, { at: null });
    atTheTop(s.api);
    await s.run("check");
    expect(title()).toBe("You’ve only just opened this.");
    expect(about()).toBe("");
    await press("Start reading");
    expect(box()).toBeNull();
  });

  it("works for a very short item, one without headings, and one with nothing to ask about", async () => {
    Object.defineProperty(document.documentElement, "scrollHeight", { value: window.innerHeight, configurable: true }); // all of it is on the screen
    await show(<Check />, { html: "<p>Good tea takes about four minutes. Warm the pot first, then pour the water just after it boils.</p>", at: null });
    await s.run("check");
    expect(about()).toBe("What you just read");
    await press("Show me the main points");
    expect(words(".ck-at")).toBe("1 of 2");
    await all("Missed it");
    expect(title()).toBe("Not yet, and that’s all right.");
    await s.close();
    expect(answered).toEqual([{ right: false }, { right: false }]);

    await show(<Check />, { html: "<p>Hello there.</p>", at: null });
    await s.run("check");
    await press("Show me the main points");
    expect(title()).toBe("There’s too little here to ask about.");
    delete (document.documentElement as { scrollHeight?: number }).scrollHeight;
  });

  it("asks in Hindi about a Hindi text", async () => {
    await show(<Check />, { html: "<div lang='hi'><p>हर दिन थोड़ा पढ़ने से मन शांत रहता है। एक समय चुनें और उसी समय पढ़ें।</p><p>धीरे-धीरे यह आसान हो जाता है।</p></div>", at: "धीरे" });
    await s.run("check");
    await press("Ask me questions instead");
    const word = hidden();
    expect(s.api.text()).toMatch(new RegExp(`(^|\\s)${word}(?![\\p{L}\\p{M}])`, "u")); // whole words, with their vowel signs
    await type(".pc-gap", word);
    await press("Check it");
    expect(words(".pc-said")).toBe("That’s right.");
  });

  it("goes on when a card can’t be saved, and says so", async () => {
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    vi.spyOn(study, "addCards").mockRejectedValue(new Error("full"));
    await press("Missed it");
    expect(words(".ck-at")).toBe("2 of 3");
    expect(s.toasts[0].msg).toMatch(/^Couldn’t keep it for tomorrow\./);
  });
});

describe("with AI", () => {
  it("asks for questions only when that button is pressed, keeps them, and leaves out the bad ones", async () => {
    withAi();
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    expect(ai.data).not.toHaveBeenCalled();
    await all("Had it");
    expect(s.button("Ask me questions")!.querySelector("svg")).toBeTruthy();
    await press("Ask me questions");
    expect(ai.data).toHaveBeenCalledTimes(1);
    expect(ai.data.mock.calls[0][0]).toBe("quiz");
    expect(request().prompt).toContain("4 questions about the main points of “What helps”");
    expect(request().context!.map((c) => c.text).join()).toContain("The gaps do the work");
    expect(request().context!.map((c) => c.text).join()).not.toContain("patience"); // nothing from further on

    // Of seven, the three that rest on the text and make sense.
    expect(words(".ck-at")).toBe("1 of 3");
    expect(words(".pc-ask")).toBe("What makes remembering stronger?");
    await press(/Closing the book/);
    expect(words(".pc-said")).toBe("That’s right.");
    expect(words(".pc-answer")).toContain("because it is harder");
    expect(words(".pc-context")).toMatch(/^People who close the book .* same page twice\.$/); // the whole sentence it rests on
    expect(words(".ai-by")).toContain("Written by AI");
    await press("Next");
    await press(/The spotlight/);
    expect(words(".pc-said")).toBe("Not this time.");
    await press("Next");
    await type(".ck-page textarea", "It is harder");
    await press("Show the answer");
    expect(words(".ck-wrote")).toBe("You wrote It is harder");
    await press("Had it");
    expect(title()).toBe("You remembered 2 of 3.");
    expect(await cards()).toMatchObject([{ kind: "quiz", source: "ai", back: "The testing effect\nThe testing effect." }]);
    expect(await kept("quiz")).toHaveLength(1);

    // “New questions” asks for others.
    await press("New questions");
    expect(request(1).prompt).toContain("I was already asked these");
    expect(request(1).prompt).toContain("- What do psychologists call it?\n");
  });

  it("uses kept questions a second time, also without a connection", async () => {
    await show(<Check />);
    await study.keep(s.r.doc.id, "quiz", "x", QUIZ, "Test");
    await s.run("check");
    await press("Ask me questions instead");
    expect(words(".pc-ask")).toBe("What makes remembering stronger?");
    expect(words(".ck-at")).toBe("1 of 3");
    await press("Close quick check");
    withAi();
    await s.run("check");
    await press("Ask me questions instead");
    expect(words(".pc-ask")).toBe("What makes remembering stronger?");
    expect(ai.data).not.toHaveBeenCalled();
  });

  it("can begin with questions, the kept ones and the text’s own, without asking for new ones", async () => {
    withAi();
    await show(<Check />);
    await s.run("check", { text: "questions" });
    expect(words(".ck-at")).toBe("1 of 4");
    expect(words(".ck-lead")).toMatch(/^Which words? (is|are) missing\?$/);
    await press("Close quick check");
    await study.keep(s.r.doc.id, "quiz", "x", QUIZ, "Test");
    await s.run("check", { text: "questions" });
    expect(words(".ck-at")).toBe("1 of 4"); // the three that fit, and one from the text
    expect(words(".pc-ask")).toBe("What makes remembering stronger?");
    expect(ai.data).not.toHaveBeenCalled();
    await s.close();

    // Nothing was read yet.
    await show(<Check />, { at: null });
    atTheTop(s.api);
    await s.run("check", { text: "questions" });
    expect(title()).toBe("You’ve only just opened this.");
    await s.close();
    // Nothing in it to make a question of: one's own words are still something to try.
    await show(<Check />, { html: "<p>Eggs, flour and milk.</p><p>Butter, too.</p>", at: "Butter" });
    await s.run("check", { text: "questions" });
    expect(title()).toBe("What do you remember?");
  });

  it("says when no question fits the text, and asks from the text itself", async () => {
    withAi();
    ai.data.mockResolvedValue({ data: { questions: QUIZ.questions.slice(3) }, by: "Test" });
    await show(<Check />);
    await s.run("check");
    await press("Ask me questions instead");
    expect(words(".ck-note")).toBe("The AI’s questions didn’t fit the text, so these come from the text itself.");
    expect(document.querySelector(".pc-gap")).toBeTruthy();
    expect(box()!.textContent).not.toContain("Written by AI");
  });

  it("offers a way on when the AI can’t be reached, and can be stopped", async () => {
    withAi();
    ai.data.mockRejectedValue(new AiError("network", "No connection."));
    await show(<Check />);
    await s.run("check");
    await press("Ask me questions instead");
    expect(words("[role=alert]")).toContain("No connection.");
    ai.data.mockImplementation((_: string, { signal }: AiRequest) => new Promise((_ok, no) => { signal!.addEventListener("abort", () => no(new DOMException("", "AbortError"))); }));
    await press("Try again");
    expect(words(".ai-wait")).toContain("Writing questions about “What helps”…");
    await press("Stop");
    expect(title()).toBe("What do you remember?");
    ai.data.mockRejectedValue(new AiError("network", "No connection."));
    await press("Ask me questions instead");
    await press("Go on without AI");
    expect(document.querySelector(".pc-gap")).toBeTruthy();
  });

  it("keeps the words in the field until there are questions, also when asking is stopped or fails", async () => {
    withAi();
    const open = async () => { await show(<Check />, { doc: { id: "asked-and-left" } }); await s.run("check"); await s.act(() => {}); };
    const field = () => document.querySelector<HTMLTextAreaElement>(".ck-own")!.value;
    const reopened = async () => {
      await press("Close quick check");
      await s.run("check");
      expect(field()).toBe("Half written");
      await s.close();
      await open();
      await seen(() => expect(field()).toBe("Half written"));
    };
    ai.data.mockImplementation((_: string, { signal }: AiRequest) => new Promise((_ok, no) => { signal!.addEventListener("abort", () => no(new DOMException("", "AbortError"))); }));
    await open();
    await type(".ck-own", "Half written");
    await press("Ask me questions instead");
    await press("Stop");
    await reopened();
    ai.data.mockRejectedValue(new AiError("network", "No connection."));
    await press("Ask me questions instead");
    await reopened();
    // Once there is something to answer, they are done with.
    await press("Ask me questions instead");
    await press("Go on without AI");
    await press("Close quick check");
    await s.run("check");
    expect(field()).toBe("");
  });

  it("sums the part up when it is asked to, with a card in the text’s own words", async () => {
    withAi();
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    await press("Let AI sum it up instead");
    expect(words(".ck-point")).toBe("Trying to remember works better than reading twice.");
    expect(words(".ck-at")).toBe("1 of 2"); // the third rests on nothing
    expect(words(".ai-by")).toContain("Written by AI (Test)");
    await press("Missed it");
    expect(await cards()).toMatchObject([{ source: "auto", context: "People who close the book and try to remember do better a week later than people who read the same page twice." }]);
    // Kept with the item: the next time it is there straight away.
    await press("Close quick check");
    ai.settings = { ...ai.settings, available: false };
    await s.run("check");
    await press("Show me the main points");
    expect(words(".ck-point")).toBe("Trying to remember works better than reading twice.");
    expect(ai.data).toHaveBeenCalledTimes(1);
  });

  it("asks it only about highlights or selected words when nothing else may be sent", async () => {
    withAi("passage");
    await show(<Check />, { highlights: [mark("h1", "People who close the book and try to remember do better a week later"), mark("h2", "Psychologists call this the testing effect"), mark("h3", "each time you have to reach a little further for the answer")] });
    await s.run("check");
    expect(s.button("Ask me questions instead")!.querySelector("svg")).toBeNull();
    await press("Show me the main points");
    expect(s.button("Let AI sum it up instead")).toBeNull();
    await all("Had it");
    await press("Ask me questions");
    expect(document.querySelector(".pc-gap")).toBeTruthy();
    expect(ai.data).not.toHaveBeenCalled();
    await press("Close quick check");
    await s.run("check");
    await pick("marks");
    await press("Ask me questions instead");
    expect(ai.data).toHaveBeenCalledTimes(1);
    const sent = request().context!.map((c) => c.text).join("\n");
    expect(sent).toContain("Psychologists call this the testing effect");
    expect(sent).not.toMatch(/spotlight|Spacing helps/);
    expect(words(".ck-at")).toBe("1 of 3");
  });
});

describe("the flashcards that are due", () => {
  const DAY = 86_400_000;
  // Cards answered today count against today's share, whichever item they are from: each test starts with none.
  beforeEach(() => db().cards.clear());
  const due = async () => {
    const old = { docId: s.r.doc.id, due: Date.now() - DAY, step: 1, reviews: 2, right: 1 };
    await study.addCards([
      { ...old, id: `${s.r.doc.id}-a`, kind: "basic", front: "What does working memory hold?", back: "A few ideas.", context: "It holds only a few ideas at once, perhaps four", due: old.due - 4 },
      { ...old, id: `${s.r.doc.id}-b`, kind: "cloze", front: "Psychologists call this the {{testing effect}}.", back: "testing effect", due: old.due - 3 },
      { ...old, id: `${s.r.doc.id}-c`, kind: "word", front: "clauses", back: "Parts of a sentence.", due: old.due - 2 },
      { ...old, id: `${s.r.doc.id}-d`, kind: "quiz", front: "Attention is like…\n- a spotlight\n- a river", back: "a spotlight\nIt makes a small area bright.", due: old.due - 1 },
      { ...old, id: `${s.r.doc.id}-later`, front: "Not yet", back: "No", due: Date.now() + DAY },
    ]);
  };
  const card = async (id: string) => (await cards()).find((c) => c.id === `${s.r.doc.id}-${id}`)!;

  it("shows the answer with Space, takes 1 to 4, says when each comes back, and takes the last one back", async () => {
    await show(<Check />);
    await due();
    await s.run("check", { text: "due" });
    expect(about()).toBe("Flashcards from this item");
    expect(words(".ck-at")).toBe("1 of 4");
    expect(words(".pc-ask")).toBe("What does working memory hold?");
    await key("3"); // too early: the answer isn't showing
    expect(words(".ck-at")).toBe("1 of 4");
    await key(" ");
    expect(words(".pc-back")).toBe("A few ideas.");
    expect(s.button("See it in the text")).toBeTruthy();
    expect(buttons().slice(-4)).toEqual(["Again10 min1", "Hard3 days2", "Good7 days3", "Easy30 days4"]);
    await key("3");
    expect(await card("a")).toMatchObject({ step: 2, reviews: 3, right: 2 });

    await type(".pc-gap", "testing effct");
    await press("Check it");
    expect(words(".pc-said")).toMatch(/^Right, but for a letter/);
    expect(words(".pc-grades .is-main")).toMatch(/^Good/);
    await key("4");
    await key("u");
    expect(words(".ck-at")).toBe("2 of 4");
    expect(words(".pc-said")).toMatch(/You wrote “testing effct”/); // as it was left
    expect(await card("b")).toMatchObject({ step: 1, reviews: 2 });
    await key("2");

    expect(words(".pc-hint")).toBe("What does it mean?");
    await key(" ");
    await key("1");
    await press(/a river/);
    expect(s.button("See it in the text")).toBeNull(); // nothing on this card says where it comes from
    expect(words(".pc-grades .is-main")).toMatch(/^Again/);
    await key("1");
    expect(title()).toBe("You remembered 2 of 4.");
    expect(words(".ck-lead")).toBe("The missed ones will come back in a few minutes.");
    // The last one can be taken back as well.
    await key("u");
    expect(words(".ck-at")).toBe("4 of 4");
    expect(await card("d")).toMatchObject({ step: 1, reviews: 2 });
    await key("1");
    expect(title()).toBe("You remembered 2 of 4.");
    expect((await study.dueCards(Date.now() + 11 * 60_000, s.r.doc.id)).map((c) => c.front)).toEqual(expect.arrayContaining(["clauses"]));

    // The missed ones again, straight away.
    await press("Ask me the missed ones again");
    expect(answered).toEqual([true, true, false, false].map((right) => ({ right })));
    expect(words(".ck-at")).toBe("1 of 2");
    expect(words(".pc-ask")).toBe("clauses");
  });

  it("shows two buttons for a missed card asked once more, also with the plan that adapts", async () => {
    await show(<Check />, { settings: { recall: { ...SETTINGS.recall, plan: "adaptive" } } });
    await due();
    for (const id of ["b", "c", "d"]) await study.removeCard(`${s.r.doc.id}-${id}`);
    await s.run("check", { text: "due" });
    await key(" ");
    await key("1");
    await press("Ask me the missed one again");
    await key(" ");
    expect(buttons().slice(-2)).toEqual(["Again10 min1", expect.stringMatching(/^Got it/)]);
    expect(s.button("Hard")).toBeFalsy();
  });

  it("says when none are due, and offers the part just read instead", async () => {
    await show(<Check />);
    await s.run("check", { text: "due" });
    expect(title()).toBe("No flashcards are due now.");
    await press("Check what you just read");
    expect(title()).toBe("What do you remember?");
  });

  it("asks no more than the most cards a day, and leaves the rest for another day", async () => {
    await show(<Check />, { settings: { recall: { ...SETTINGS.recall, perDay: 3 } } });
    await due();
    await s.run("check", { text: "due" });
    expect(words(".ck-at")).toBe("1 of 3");
    for (let i = 0; i < 3; i++) { await key(" "); if (!s.button("Good")) await press("Show the answer"); await key("3"); }
    expect(s.button("One more is waiting")).toBeNull();
    await s.run("check", { text: "due" });
    expect(title()).toBe("No flashcards are due now.");
  });

  it("asks no more than what is left of today’s share, also of flashcards answered somewhere else", async () => {
    await show(<Check />, { settings: { recall: { ...SETTINGS.recall, perDay: 3 } } });
    await due();
    await study.addCards([1, 2, 3].map((i) => ({ id: `other-${i}`, docId: "other", front: "Q", back: "A", last: Date.now(), reviews: 1, due: Date.now() + DAY })));
    await s.run("check", { text: "due" });
    expect(title()).toBe("No flashcards are due now.");
  });

  it("goes on when a card was removed elsewhere", async () => {
    await show(<Check />);
    await due();
    await s.run("check", { text: "due" });
    await key(" ");
    await study.removeCard(`${s.r.doc.id}-a`);
    await key("3");
    expect(s.toasts[0].msg).toBe("That flashcard was removed, so it doesn’t count.");
    expect(words(".ck-at")).toBe("1 of 3");
    // When it was the only one, nothing is due any more.
    for (const id of ["b", "c"]) { await key(" "); if (!s.button("Good")) await press("Show the answer"); await study.removeCard(`${s.r.doc.id}-${id}`); await key("3"); }
    expect(words(".ck-at")).toBe("1 of 1");
    await key(" "); if (!s.button("Good")) await press("Show the answer");
    await study.removeCard(`${s.r.doc.id}-d`);
    await key("3");
    expect(title()).toBe("No flashcards are due now.");
  });

  it("keeps an answer that is written on a card without one", async () => {
    await show(<Check />);
    await study.addCards([{ id: `${s.r.doc.id}-x`, docId: s.r.doc.id, kind: "word", front: "clauses", back: "", due: Date.now() - 1 }]);
    await s.run("check", { text: "due" });
    await key(" ");
    await type(".pc-missing textarea", "Parts of a sentence");
    await press("Keep it");
    expect(words(".pc-back")).toBe("Parts of a sentence");
    expect(await card("x")).toMatchObject({ back: "Parts of a sentence" });
  });
});

describe("the mood “Revising”", () => {
  const revising = moodOf("revising")!.preset;
  it("begins with the flashcards that are due, once in a visit", async () => {
    await show(<Check />, { preset: revising });
    await study.addCards([{ docId: s.r.doc.id, front: "One?", back: "Two", due: Date.now() - 1 }]);
    await s.run("check");
    expect(words(".pc-ask")).toBe("One?");
    await press("Close quick check");
    await s.run("check");
    expect(title()).toBe("What do you remember?");
  });
  it("else asks about the highlights, else goes the usual way", async () => {
    await show(<Check />, { preset: revising, highlights: [mark("h1", "spotlight")] });
    await s.run("check");
    expect(about()).toBe("Your highlight");
    expect(hidden()).toBe("spotlight");
    await s.close();
    await show(<Check />, { preset: revising });
    await s.run("check");
    expect(title()).toBe("What do you remember?");
  });
});

describe("the text behind it", () => {
  it("shows the passage and comes back to the same question", async () => {
    await show(<Check />);
    await s.run("check");
    await press("Ask me questions instead");
    const word = hidden(), reveal = vi.spyOn(s.api, "revealRange");
    await type(".pc-gap", "bananas");
    await press("Check it");
    await press("See it in the text");
    expect(box()).toBeNull();
    expect(s.api.text().slice(...reveal.mock.calls[0])).toContain(word);
    await press("Back to the question");
    expect(words(".pc-said")).toBe("Not this time. You wrote “bananas”.");
    // The key for a check goes back as well.
    await press("See it in the text");
    await s.run("check");
    expect(words(".pc-said")).toBe("Not this time. You wrote “bananas”.");
    // So does Esc, on the page and on the bar, but not when it is for something else: a field, a menu, a panel over the text.
    const esc = (on: Element) => s.act(() => on.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    const other = document.body.appendChild(document.createElement("div"));
    for (const on of [() => document.body, () => s.button("Back to the question")!]) {
      await press("See it in the text");
      other.innerHTML = "<input>";
      await esc(other.firstElementChild!);
      other.innerHTML = "<div role=menu></div>";
      await esc(on());
      other.innerHTML = "";
      Object.assign(s.r.panel, { open: true, placement: "sheet" });
      await esc(on());
      expect(box()).toBeNull();
      Object.assign(s.r.panel, { placement: "right" }); // beside the text it is in nobody's way
      await esc(on());
      expect(words(".pc-said")).toBe("Not this time. You wrote “bananas”.");
    }
    other.remove();
    // Or one stays there.
    await press("See it in the text");
    await press("Stay here");
    expect(s.button("Back to the question")).toBeNull();
    await s.run("check");
    expect(title()).toBe("What do you remember?");
  });

  it("comes back with Android’s Back button too, and doesn’t leave the item", async () => {
    const armed: { onclose: (() => void) | null; gone: boolean }[] = [], waiting = () => armed.filter((w) => !w.gone);
    vi.stubGlobal("CloseWatcher", class { onclose = null; gone = false; constructor() { armed.push(this); } destroy() { this.gone = true; } });
    try {
      await show(<Check />);
      await s.run("check");
      await press("Ask me questions instead");
      await press("Show me");
      await press("See it in the text");
      expect([box(), waiting().length]).toEqual([null, 1]);
      await s.act(() => waiting()[0].onclose!());
      expect(box()).not.toBeNull();
      expect(s.button("See it in the text")).not.toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });

  it("leads to the missed ones, one after the other", async () => {
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    const reveal = vi.spyOn(s.api, "revealRange"), first = words(".ck-point");
    await press("Missed it");
    const second = words(".ck-point");
    await press("Missed it");
    await all("Had it");
    await press("Look at them again");
    expect(words(".ck-bar")).toContain("1 of 2");
    await press("Next one");
    expect(words(".ck-bar")).toContain("2 of 2");
    expect(reveal.mock.calls.map((p) => s.api.text().slice(...p))).toEqual([first, second]);
    await press("Go on reading");
    expect(document.querySelector(".ck-bar")).toBeNull();
  });

  it("stops reading aloud, and goes on with it afterwards", async () => {
    await show(<Check />);
    const reads = readAloud();
    vi.spyOn(s.api.narrator, "at").mockReturnValue([s.api.text().indexOf("Working memory"), 5]);
    await s.run("check");
    expect(reads()).toBe(false);
    expect(about()).toBe("“What attention does”");
    await key("Escape");
    expect(box()).toBeNull();
    expect(reads()).toBe(true);

    // Someone who stays at a passage has gone on by themselves.
    await s.run("check");
    await press("Show me the main points");
    await press("See it in the text");
    await press("Stay here");
    expect(reads()).toBe(false);
    await s.run("check");
    await key("Escape");
    expect(reads()).toBe(false);
  });
});

describe("keys and focus", () => {
  it("begins every turn with its words, and leaves the keys in a field alone", async () => {
    await show(<Check />);
    await s.run("check");
    await s.act(() => {});
    expect(document.activeElement).toBe(document.querySelector(".ck h2"));
    await key(" ");
    expect(document.activeElement).toBe(document.querySelector(".ck-point"));
    await key("2");
    expect(words(".ck-at")).toBe("2 of 3");
    await key("1");
    await key("u");
    expect(words(".ck-at")).toBe("2 of 3");
    await key("1");
    await key("2");
    expect(document.activeElement!.textContent).toBe("You remembered 2 of 3.");
    await press("Ask me questions");
    await s.act(() => document.querySelector<HTMLElement>(".pc-gap")!.focus());
    await key("1");
    await key("u");
    expect(words(".ck-at")).toBe("1 of 4");
    await key("Enter");
    expect(document.activeElement).toBe(document.querySelector("[data-answer]"));
    await key("Escape");
    expect(box()).toBeNull();
  });
  it("never lets the focus fall out of the window", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ matches: /hover/.test(q), media: q, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList); // a desktop
    await show(<Check />);
    await s.run("check");
    // Choosing with the arrow keys goes on from one part to the next.
    const select = document.querySelector<HTMLSelectElement>(".ck-about select")!;
    await s.act(() => { select.focus(); select.value = "all"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(about()).toBe("Everything so far");
    expect(document.activeElement).toBe(select);
    await type(".ck-own", "Something about habits.");
    await press("Show me the main points");
    await press("Missed it");
    while (s.button("Had it")) await press("Had it");
    /** Presses a button the way a keyboard does: the focus is on it. */
    const go = async (name: string) => { await s.act(() => s.button(name)!.focus()); await press(name); };
    await go("Add what you wrote to your notepad");
    expect(document.activeElement).toBe(s.button("It’s in your notepad"));
    await press("It’s in your notepad");
    expect(s.opened).toHaveLength(1); // once is enough
    await go("Undo: don’t bring it back");
    expect(s.button("Undo: don’t bring it back")).toBeNull();
    expect(document.activeElement!.textContent).toMatch(/^You remembered \d of \d\.$/);
  });
  it("counts two quick taps as one", async () => {
    await show(<Check />);
    await s.run("check");
    await press("Show me the main points");
    later(1000);
    const had = s.button("Had it")!;
    await s.act(() => { had.click(); had.click(); });
    await s.act(() => s.button("Had it")!.click());
    expect(words(".ck-at")).toBe("2 of 3");
  });
});
