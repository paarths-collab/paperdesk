// @vitest-environment jsdom
// The Practice screen from "7 flashcards today" to "Done", on the real study functions and a database in memory.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../deps", async () => (await import("./test-practice")).realDeps());
import { db } from "../../lib/db";
import type { Highlight } from "../../lib/types";
import { makeCards, undoMade } from "../../reader/after/made";
import { plainPassage } from "../../reader/after/make";
import { passageIn } from "./FromHighlights";
import { daysLater } from "../../lib/recall";
import { byText, cleanup, click, render, type } from "../test-utils";
import * as deps from "../deps";
import { parseHash } from "../router";
import { Shell } from "../Shell";
import { quizSides } from "./grade";
import { card, DAY, freshLibrary, HOUR, key, later, now, open, put, settings, stored, text, until } from "./test-practice";

beforeEach(freshLibrary);
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const button = (el: ParentNode, name: string | RegExp) => byText(el, "button", name) as HTMLButtonElement;
const link = (el: ParentNode, name: string | RegExp) => byText(el, "a", name) as HTMLAnchorElement;
const asked = (el: Element) => text(el.querySelector("[data-ask]"));
const at = (el: Element) => text(el.querySelector(".pr-at"));
const pick = async (el: Element, value: string) => {
  const select = el.querySelector("select")!;
  select.value = value;
  await (await import("react")).act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
  await until(() => el.querySelector("main:not([aria-busy=true])"));
};
/** Shows the answer and gives one, with a moment in between. */
const answer = async (n: 1 | 2 | 3 | 4) => { await key(" "); later(2000); await key(String(n)); };
const begin = async (el: Element) => { await click(button(el, "Start")); await until(() => el.querySelector(".pr-sit")); };
const sessions = () => db().sessions.toArray();

describe("before", () => {
  it("shows a day’s worth of a pile, how long it takes, and what it is from", async () => {
    await put([...Array.from({ length: 200 }, (_, i) => card({ docId: i % 4 ? "d1" : "d2" })), card({ kind: "word", due: now() - 9 * DAY }), card({ kind: "word", due: now() - 9 * DAY })],
      [{ id: "d1", title: "Why we sleep" }, { id: "d2", title: "On memory" }]);
    const el = await open(), now1 = el.querySelector(".pr-now")!;
    expect(text(now1.querySelector("h2"))).toBe("20 flashcards today");
    expect(text(now1)).toContain("About 8 minutes. The rest can wait.");
    expect(text(now1)).toContain("From “Why we sleep” and 2 more. 2 are words.");
    // The size of the pile is nowhere to be seen, until someone opens "How it's going".
    const seen = el.cloneNode(true) as Element;
    seen.querySelectorAll("details > :not(summary)").forEach((x) => x.remove());
    expect(text(seen)).not.toMatch(/182|202/);
    expect([...now1.querySelectorAll("button")].map(text)).toEqual(["Start"]);
    await begin(el);
    expect(at(el)).toBe("1 of 20");
  });

  it("follows the most cards a day from the settings", async () => {
    await put(Array.from({ length: 12 }, () => card()));
    await settings({ recall: { plan: "fixed", questions: false, perDay: 5 } });
    expect(text((await open()).querySelector("h2"))).toBe("5 flashcards today");
  });

  it("puts a day’s worth on the badge in the sidebar as well, not the whole pile", async () => {
    await put(Array.from({ length: 30 }, () => card()));
    const el = await render(<Shell route={parseHash("#/practice")}>{null}</Shell>);
    await until(() => el.querySelector(".tab-due"));
    expect(text(el.querySelector(".tab-due"))).toBe("20");
  });

  it("asks only one item’s cards, only words, or what was missed lately", async () => {
    await put([
      card({ id: "a", docId: "d1", due: now() - 3 * DAY }), card({ id: "b", kind: "word", front: "clause", docId: "d2", due: now() - 2 * DAY }),
      card({ id: "c", history: [{ at: now() - 2 * DAY, grade: "again" }], reviews: 1 }), card({ id: "later", docId: "d3", due: now() + 3 * DAY }),
    ], [{ id: "d1", title: "Why we sleep", openedAt: 9 }, { id: "d2", title: "On memory", openedAt: 8 }, { id: "d3", title: "Tea", openedAt: 7 }, { id: "d4", title: "No cards here", openedAt: 6 }]);
    const el = await open();
    expect([...el.querySelectorAll(".pr-which option")].map(text)).toEqual(["Everything (3)", "Only words (1)", "Only what I missed lately (1)", "“Why we sleep” (1)", "“On memory” (1)", "“Tea”"]);
    await pick(el, "words");
    expect(location.hash).toBe("#/practice?only=words");
    expect(text(el.querySelector(".pr-now"))).toContain("1 flashcard today");
    expect(text(el.querySelector(".pr-now"))).toContain("Only words.");
    await pick(el, "missed");
    expect(text(el.querySelector(".pr-now"))).toContain("Only what you missed in the last week.");
    await begin(el);
    expect(asked(el)).toBe((await stored("c")).front);
    cleanup();
    // One item with nothing due yet: when it comes, and a way back to everything.
    sessionStorage.clear();
    const tea = await open("#/practice?doc=d3");
    await until(() => tea.querySelector("h2"));
    expect(text(tea.querySelector(".pr-now"))).toContain("Nothing here for today");
    expect(text(tea.querySelector(".pr-now"))).toContain("The next one comes in 3 days.");
    expect(link(tea, "Everything instead").getAttribute("href")).toBe("#/practice");
  });

  it("says what to do when there is nothing for a choice", async () => {
    await put([card()], [{ id: "d1", title: "Why we sleep" }]);
    for (const [hash, title, how] of [["only=words", "No words yet", "Look up a word while you read"], ["only=missed", "Nothing missed lately", "Cards you didn’t know in the last week show up here."], ["doc=d1", "No flashcards from here yet", "mark something and choose “New”"]]) {
      const el = await open(`#/practice?${hash}`);
      expect(text(el.querySelector("h2"))).toBe(title);
      expect(text(el.querySelector(".pr-now"))).toContain(how);
      expect([...el.querySelectorAll(".pr-now :is(a, button)")].map(text)).toEqual(["Everything instead"]);
      cleanup();
    }
  });

  it("says when the next ones come when nothing is due, and lets someone go on anyway", async () => {
    const soon = daysLater(now(), 1) + HOUR;
    await put([card({ id: "a", due: soon, reviews: 1, step: 1, last: now() - 2 * DAY }), card({ due: soon }), card({ due: soon + 5 * DAY })]);
    const el = await open();
    expect(text(el.querySelector(".pr-now"))).toBe("Nothing to do todayThe next 2 come tomorrow.Practise 3 ahead anyway");
    await click(button(el, "Practise 3 ahead anyway"));
    expect(at(el)).toBe("1 of 3");
    // An early answer never brings a card forward or pushes it further than its plan.
    await answer(3);
    expect((await stored("a")).due).toBeGreaterThanOrEqual(soon);
  });

  it("stops at the day’s limit, without closing the door", async () => {
    await settings({ recall: { plan: "fixed", questions: false, perDay: 5 } });
    await put([...Array.from({ length: 5 }, () => card({ last: now() - 1000, due: now() + DAY, reviews: 1 })), ...Array.from({ length: 30 }, () => card())]);
    const el = await open();
    expect(text(el.querySelector(".pr-now"))).toBe("That’s enough for today5 flashcards answered. The rest can wait until tomorrow.A few more");
    await click(button(el, "A few more"));
    expect(at(el)).toBe("1 of 10");
  });

  it("makes flashcards from what is marked already, when there are no cards yet", async () => {
    const words = "Sleep matters. During deep sleep the brain replays what happened during the day. Then it rests.", quote = "During deep sleep the brain replays what happened during the day.";
    await put([], [{ id: "d1", title: "Why we sleep", text: words, openedAt: 5 }]);
    const mark = (id: string, color: string, extra = {}) => ({ id, docId: "d1", color, text: quote, start: words.indexOf(quote), end: words.indexOf(quote) + quote.length, note: "", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false, ...extra });
    await db().highlights.bulkPut([mark("h1", "yellow"), mark("h2", "coral"), mark("h3", "yellow", { docId: "gone" })]);
    const el = await open();
    await until(() => button(el, "Make flashcards from your highlights"));
    await click(button(el, "Make flashcards from your highlights"));
    await until(() => el.querySelector(".note-undo"));
    const cards = await db().cards.toArray();
    expect(cards.map((c) => [c.id, c.kind, c.highlightId, c.due > now()])).toEqual([["h1:card", "cloze", "h1", true]]);
    expect(cards[0].context).toContain("Sleep matters.");
    expect(text(el.querySelector(".note-undo"))).toContain("1 flashcard made");
    await click(button(el, "Undo"));
    await until(() => el.textContent!.includes("1 flashcard removed"));
    expect((await db().cards.get("h1:card"))!.deleted).toBe(true);
  });

  it("takes every card back, however long a batch took to work out", async () => {
    const marks = [1, 2, 3].map((i) => ({ id: `s${i}`, docId: "d1" }) as Highlight);
    const p = (h: Highlight) => ({ ...plainPassage(`Sleep keeps memory number ${h.id}.`, "", "en"), before: "", after: "" });
    // Each card takes three seconds to work out, as a batch does on a slow phone.
    const done = await makeCards(marks, (h) => { later(3000); return { does: "new", p: p(h) }; }, "Why we sleep");
    expect((await Promise.all(done.map(undoMade))).filter((m) => m.card)).toHaveLength(3);
    expect((await db().cards.toArray()).map((c) => c.deleted)).toEqual([true, true, true]);
  });

  it("says how many it really took back", async () => {
    const words = "Sleep matters. The brain replays the day. Then it rests.", quotes = ["The brain replays the day.", "Then it rests."];
    await put([], [{ id: "d1", title: "Why we sleep", text: words, openedAt: 5 }]);
    await db().highlights.bulkPut(quotes.map((q, i) => ({ id: `h${i}`, docId: "d1", color: "yellow", text: q, start: words.indexOf(q), end: words.indexOf(q) + q.length, note: "", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false })));
    const el = await open();
    await until(() => button(el, "Make flashcards from your highlights"));
    await click(button(el, "Make flashcards from your highlights"));
    await until(() => el.querySelector(".note-undo"));
    await db().cards.update("h0:card", { reviews: 1 }); // answered somewhere else meanwhile
    await click(button(el, "Undo"));
    await until(() => el.textContent!.includes("1 flashcard removed"));
  });

  it("takes the sentence that was marked, not another one with the same words", () => {
    const paras = Array.from({ length: 100 }, (_, i) => `In paragraph ${i + 1} the harbour master spoke about tides. Working memory number ${i + 1} was what he called it.`);
    // The page has one line break between two paragraphs, the saved text two.
    const page = paras.join("\n"), start = page.indexOf("Working memory number 80 "), end = start + "Working memory".length;
    const h = { id: "h", docId: "d", text: "Working memory", start, end, prefix: page.slice(start - 32, start), suffix: page.slice(end, end + 32) } as Highlight;
    const doc = { text: paras.join("\n\n"), lang: "en" };
    expect(passageIn(doc, h).tail).toBe(" number 80 was what he called it.");
    // Words whose surroundings are nowhere any more are not given somebody else's sentence.
    expect(passageIn(doc, { ...h, prefix: "a lighthouse stood there. ", suffix: " is a phrase of old keepers" })).toMatchObject({ head: "", tail: "", before: "" });
    // Without surroundings (brought in from another app) the nearest place is taken.
    expect(passageIn(doc, { ...h, prefix: "", suffix: "", start: doc.text.indexOf("Working memory number 7 ") }).tail).toBe(" number 7 was what he called it.");
  });

  it("finds a marked part of a word, and words written without spaces, where they were marked", () => {
    const marked = "Sleep is when the brain remembers the day.", other = "You need not remember every dream.";
    /** A highlight as the page saves it: the words with what stood around them. */
    const mark = (page: string, words: string) => { const start = page.indexOf(words), end = start + words.length; return { id: "h", docId: "d", text: words, start, end, prefix: page.slice(Math.max(0, start - 32), start), suffix: page.slice(end, end + 32) } as Highlight; };
    for (const paras of [[`${marked} It sorts what matters.`, `${other} Rest is enough.`], ["A short note on sleep.", `${marked} It sorts what matters.`, `${other} Rest is enough.`]]) {
      expect(passageIn({ text: paras.join("\n\n"), lang: "en" }, mark(paras.join("\n"), "remember"))).toMatchObject({ head: "Sleep is when the brain ", tail: "s the day." });
    }
    const ja = ["はじめに。", "私たちは毎日よく眠ると記憶が強くなります。犬は走る。"];
    expect(passageIn({ text: ja.join("\n\n"), lang: "ja" }, mark(ja.join("\n"), "記憶が強く"))).toMatchObject({ head: "私たちは毎日よく眠ると", tail: "なります。" });
    // The one place left with these words is not taken when something else stands around it.
    expect(passageIn({ text: other, lang: "en" }, mark(marked, "remember"))).toMatchObject({ head: "", tail: "" });
  });

  it("explains where cards come from while there are none, and where to try it", async () => {
    await put([], [{ id: "d1", title: "Why we sleep", openedAt: 5 }]);
    const el = await open(), text1 = text(el.querySelector(".pr-now"));
    expect(text1).toContain("No flashcards yet");
    expect(text1).toContain("To make a flashcard, mark something and choose “New”, or look up a word and add it to your words. Paperdesk then asks you tomorrow, and again after 3, 7 and 30 days");
    expect(button(el, "Make flashcards from your highlights")).toBeNull();
    expect(link(el, "Try it now").getAttribute("href")).toBe("#/read/d1");
    expect(el.querySelector(".pr-rows")).toBeNull();
    await click(button(el, "Write a flashcard yourself"));
    const [front, back] = el.querySelectorAll<HTMLTextAreaElement>(".dlg textarea");
    await type(front, "Why do cards come back?"); await type(back, "So they stay.");
    await click(button(el, "Save"));
    await until(() => text(el).includes("Nothing to do today"));
    expect(text(el)).toContain("The next one comes tomorrow.");
    expect(await db().cards.toArray()).toMatchObject([{ front: "Why do cards come back?", back: "So they stay.", kind: "basic", source: "me", docId: "" }]);
    cleanup();
    await db().cards.clear(); await db().docs.clear();
    expect(link(await open(), "Add something to read").getAttribute("href")).toBe("#/add");
  });

  it("promises no fixed days to someone whose cards adapt to them", async () => {
    await settings({ recall: { plan: "adaptive", questions: false, perDay: 20 } });
    expect(text((await open()).querySelector(".pr-now"))).toContain("Paperdesk then asks you tomorrow, and again after longer and longer waits, so it stays with you.");
  });

  it("doesn’t ask what is paused, and says so when that is everything", async () => {
    await put([card({ suspended: true })]);
    expect(text((await open()).querySelector(".pr-now"))).toBe("Nothing to do todayNone of your flashcards are asked for now.");
  });
});

describe("one card at a time", () => {
  it("goes from the first card to “Done” with the keyboard alone, and a forgotten card comes once more", async () => {
    await put([card({ id: "a", docId: "d1" }), card({ id: "b", docId: "d1" }), card({ id: "c", docId: "d1" })], [{ id: "d1", title: "Why we sleep", openedAt: 3, progress: 0.4 }]);
    const el = await open();
    await begin(el);
    expect(document.activeElement).toBe(el.querySelector("[data-ask]"));
    expect(text(el.querySelector(".pr-sit"))).not.toContain("Answer");
    await key(" ");
    expect(text(el.querySelector("[data-answer]"))).toBe((await stored("a")).back);
    expect(document.activeElement).toBe(el.querySelector("[data-answer]"));
    expect([...el.querySelectorAll(".pc-grades button")].map((b) => text(b))).toEqual(["Againtoday1", "Hardtomorrow2", "Good3 days3", "Easy7 days4"]);
    expect(text(el.querySelector(".is-main"))).toContain("Good");
    await key("1");
    expect([at(el), asked(el)]).toEqual(["2 of 3", (await stored("b")).front]);
    await answer(3);
    await answer(4);
    expect([at(el), asked(el)]).toEqual(["Once more", (await stored("a")).front]);
    // Every grade would bring it tomorrow now, so there is nothing to choose between but knowing it or not.
    await key(" ");
    expect([...el.querySelectorAll(".pc-grades button")].map((b) => text(b))).toEqual(["Againtoday1", "Got ittomorrow2"]);
    later(2000);
    await key("3");
    await until(() => el.querySelector(".pr-done"));
    expect(text(el.querySelector("h1"))).toBe("Done. 3 flashcards, 2 remembered.");
    expect(document.activeElement).toBe(el.querySelector("h1"));
    await until(() => text(el).includes("The next one comes tomorrow."));
    expect(text(el)).toContain("You were reading “Why we sleep”.");
    expect(link(el, "Go on reading").getAttribute("href")).toBe("#/read/d1");
    expect(await stored("a")).toMatchObject({ reviews: 2, right: 1 });
    expect(await Promise.all(["a", "b", "c"].map(async (id) => (await stored(id)).due))).toEqual([1, 3, 7].map((d) => daysLater(now(), d)));
    expect(await sessions()).toMatchObject([{ kind: "recall", docId: "d1", asked: 3, right: 2, deleted: false }]);
    expect((await sessions())[0].ms).toBeGreaterThanOrEqual(6000); // three times two seconds
  });

  it("shows the answer with Space after a press with the mouse, and presses the button someone tabbed to", async () => {
    await put([card(), card()]);
    const el = await open();
    await begin(el);
    const more = el.querySelector<HTMLElement>('[aria-label="More for this flashcard"]')!;
    more.focus();
    await key(" ");
    expect(el.querySelector("[data-answer]")).toBeNull(); // the browser opens the menu
    more.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await key(" ");
    expect(el.querySelector("[data-answer]")).not.toBeNull();
    // Enter does the same, but is never an answer.
    later(1000); await key("3");
    await key("Enter");
    expect(el.querySelector("[data-answer]")).not.toBeNull();
    later(1000); await key("Enter"); await key(" ");
    expect(at(el)).toBe("2 of 2");
  });

  it("doesn’t take the second tap of a double tap for an answer", async () => {
    await put([card({ id: "a" }), card()]);
    const el = await open();
    await begin(el);
    await click(button(el, "Show the answer"));
    await click(button(el, /^Good/));
    expect(at(el)).toBe("1 of 2");
    expect((await stored("a")).reviews).toBe(0);
    later(400);
    await click(button(el, /^Good/));
    expect(at(el)).toBe("2 of 2");
  });

  it("counts an answer once, however fast the keys are", async () => {
    await put([card({ id: "a" }), card({ id: "b" })]);
    const el = await open();
    await begin(el);
    await key(" ");
    const press = () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "3", bubbles: true, cancelable: true }));
    await (await import("react")).act(async () => { press(); press(); press(); });
    await until(() => at(el) === "2 of 2");
    expect((await stored("a")).reviews).toBe(1);
    expect((await stored("b")).reviews).toBe(0);
  });

  it("takes back the last answer, also in what is saved", async () => {
    await put([card({ id: "a", step: 1, reviews: 2, right: 2 }), card({ id: "b" })]);
    const before = await stored("a"), el = await open();
    await begin(el);
    expect(el.querySelector('[aria-label="Undo"]')).toBeNull();
    await answer(1);
    expect((await stored("a")).step).toBe(-1);
    expect(await sessions()).toMatchObject([{ asked: 1, right: 0, deleted: false }]);
    await key("u");
    expect([at(el), asked(el)]).toEqual(["1 of 2", before.front]);
    expect(el.querySelector("[data-answer]")).toBeNull();
    const { updatedAt: _, ...same } = before;
    expect(await stored("a")).toMatchObject(same);
    expect((await sessions())[0].deleted).toBe(true); // nothing was answered after all
    // Also from the end.
    await answer(3); await answer(3);
    await until(() => el.querySelector(".pr-done"));
    await click(button(el, "Undo the last one"));
    expect([at(el), asked(el)]).toEqual(["2 of 2", (await stored("b")).front]);
    expect((await stored("b")).reviews).toBe(0);
  });

  it("takes back an answer, but not the words that were changed since", async () => {
    await put([card({ id: "a", front: "Old words?" }), card({ id: "b" })]);
    const el = await open();
    await begin(el);
    await answer(3);
    await until(() => at(el) === "2 of 2");
    await deps.updateCard("a", { front: "Better words?" }); // in the list of all cards, or on another device
    await key("u");
    await until(() => at(el) === "1 of 2");
    expect(asked(el)).toBe("Better words?");
    expect(await stored("a")).toMatchObject({ front: "Better words?", reviews: 0, last: 0, history: [] });
  });

  it("puts a card off until later today, with Undo", async () => {
    await put([card({ id: "a" }), card({ id: "b" })]);
    const el = await open();
    await begin(el);
    await key("ArrowRight");
    expect([at(el), asked(el)]).toEqual(["1 of 1", (await stored("b")).front]);
    expect(text(el.querySelector(".pr-note"))).toBe("Put off until later today.Undo");
    await click(button(el.querySelector(".pr-note")!, "Undo"));
    expect([at(el), asked(el)]).toEqual(["1 of 2", (await stored("a")).front]);
    await click(el.querySelector('[aria-label="More for this flashcard"]'));
    await click(byText(el, '[role="menuitem"]', "Later today"));
    await answer(3);
    await until(() => text(el).includes("1 flashcard waits until you feel like it."));
    expect((await stored("a")).reviews).toBe(0);
    await click(button(el, "Back to Practice"));
    await until(() => text(el).includes("1 flashcard today"));
    expect(document.activeElement).toBe(el.querySelector("h1"));
  });

  it("removes a card while practising, with Undo", async () => {
    await put([card({ id: "a" }), card({ id: "b" })]);
    const el = await open();
    await begin(el);
    const more = async () => { await click(el.querySelector('[aria-label="More for this flashcard"]')); await click(byText(el, '[role="menuitem"]', "Remove this flashcard")); };
    await more();
    expect((await stored("a")).deleted).toBe(true);
    expect(text(el.querySelector(".pr-note"))).toBe("Flashcard removed.Undo");
    await key("u");
    expect([asked(el), (await stored("a")).deleted]).toEqual([(await stored("a")).front, false]);
    await more(); await more();
    await until(() => text(el).includes("That’s all for now."));
    expect(await sessions()).toEqual([]);
  });

  it("changes a card on the way, and lets go of one that is paused", async () => {
    await put([card({ id: "a" }), card({ id: "b" })]);
    const el = await open();
    await begin(el);
    await key(" ");
    await key("e");
    const front = el.querySelector<HTMLTextAreaElement>(".dlg textarea")!;
    expect(document.activeElement).toBe(front);
    // The keys of the screen are asleep under the dialog.
    await key("3"); await key("u");
    expect((await stored("a")).reviews).toBe(0);
    await type(front, "Better words?");
    await click(button(el, "Save"));
    await until(() => !el.querySelector(".dlg"));
    expect([asked(el), !!el.querySelector("[data-answer]")]).toEqual(["Better words?", true]);
    expect(await stored("a")).toMatchObject({ front: "Better words?", reviews: 0 });
    later(1000); await key("3");
    expect(asked(el)).toBe((await stored("b")).front);
    await key("e");
    await click(el.querySelector(".pr-tick input"));
    await click(button(el, "Save"));
    await until(() => el.querySelector(".pr-done"));
    expect((await stored("b")).suspended).toBe(true);
    expect(text(el)).toContain("Saved. This flashcard isn’t asked for now.");
  });

  it("stops in the middle and keeps what was done", async () => {
    await put([card(), card(), card()]);
    const el = await open();
    await begin(el);
    await click(button(el, "Stop"));
    expect(text(el.querySelector("h2"))).toBe("3 flashcards today"); // nothing answered: nothing to report
    await begin(el);
    await answer(3);
    await click(button(el, "Stop"));
    await until(() => text(el).includes("2 flashcards wait until you feel like it."));
    expect(text(el.querySelector("h1"))).toBe("Done. 1 flashcard, remembered.");
    expect(await sessions()).toMatchObject([{ asked: 1, right: 1 }]);
  });

  it("offers Undo after stopping, also when only a card was removed", async () => {
    await put([card({ id: "a" }), card()]);
    const el = await open();
    await begin(el);
    await click(el.querySelector('[aria-label="More for this flashcard"]'));
    await click(byText(el, '[role="menuitem"]', "Remove this flashcard"));
    await click(button(el, "Stop"));
    await until(() => text(el).includes("1 flashcard waits until you feel like it."));
    expect(text(el.querySelector("h1"))).toBe("That’s all for now.");
    await click(button(el, "Undo the last one"));
    expect([at(el), asked(el), (await stored("a")).deleted]).toEqual(["1 of 2", (await stored("a")).front, false]);
  });

  it("keeps the card and says so when an answer can’t be saved", async () => {
    await put([card({ id: "a" }), card()]);
    const el = await open();
    await begin(el);
    vi.mocked(deps.gradeCard).mockRejectedValueOnce(new Error("The disk is full."));
    await answer(3);
    expect(at(el)).toBe("1 of 2");
    expect(text(el.querySelector('[role="alert"]'))).toContain("Couldn’t save your answer.");
    await key("3");
    expect(at(el)).toBe("2 of 2");
  });

  it("goes on when the card was removed on another device meanwhile", async () => {
    await put([card({ id: "a" }), card({ id: "b" })]);
    const el = await open();
    await begin(el);
    await deps.removeCard("a");
    later(10_000); // a warning from before gives way
    await answer(3);
    expect(asked(el)).toBe((await stored("b")).front);
    expect(text(el)).toContain("That flashcard was removed, so here is the next one.");
  });
});

describe("the kinds of cards", () => {
  it("takes the missing words kindly, and puts forward the answer that fits", async () => {
    const gap = (front: string) => card({ kind: "cloze", front, back: "" });
    await put([gap("Psychologists call this the {{testing effect}}."), gap("He asked for {{crème brûlée}}."), gap("हर दिन पढ़ने से मन {{शांत}} रहता है।"), gap("It fades after {{four}} days.")]);
    const el = await open();
    await begin(el);
    const fill = async (words: string) => { await type(el.querySelector(".pc-gap"), words); el.querySelector<HTMLElement>(".pc-gap")!.focus(); await key("Enter"); };
    const said = () => [text(el.querySelector(".pc-said")), text(el.querySelector(".is-main b"))];
    expect(asked(el)).toBe("Psychologists call this the .");
    await fill("testng efect");
    expect(said()).toEqual(["Right, but for a letter. You wrote “testng efect”.", "Good"]);
    expect(asked(el)).toBe("Psychologists call this the testing effect.");
    later(1000); await key("3");
    await fill("CREME BRULEE");
    expect(said()).toEqual(["That’s right.", "Good"]);
    later(1000); await key("3");
    await fill("शान्त");
    expect(said()).toEqual(["That’s right.", "Good"]);
    later(1000); await key("3");
    // Numbers have to be right; the person still decides.
    await fill("five");
    expect(said()).toEqual(["Not this time. You wrote “five”.", "Again"]);
    later(1000); await key("2");
    await until(() => text(el.querySelector("h1")).includes("4 flashcards, all remembered."));
  });

  it("types in the gap without setting off the keys", async () => {
    await put([card({ id: "a", kind: "cloze", front: "It takes {{3 units}}.", back: "" })]);
    const el = await open();
    await begin(el);
    el.querySelector<HTMLElement>(".pc-gap")!.focus();
    for (const k of [" ", "u", "e", "3", "ArrowRight"]) await key(k);
    expect([at(el), !!el.querySelector("[data-answer]"), !!el.querySelector(".dlg")]).toEqual(["1 of 1", false, false]);
  });

  it("asks a word in its sentence, and keeps the meaning someone writes on a card without one", async () => {
    await put([card({ id: "a", kind: "word", front: "clause", back: "", context: "A sentence with several clauses is hard." })]);
    const el = await open();
    await begin(el);
    expect(text(el.querySelector(".pc-hint"))).toBe("What does it mean here?");
    expect(text(el.querySelector(".pc-context mark"))).toBe("clauses");
    await key(" ");
    await type(el.querySelector(".pc-missing textarea"), "A part of a sentence with its own verb.");
    await click(button(el, "Keep it"));
    await until(() => text(el.querySelector(".pc-back")) === "A part of a sentence with its own verb.");
    expect(await stored("a")).toMatchObject({ back: "A part of a sentence with its own verb.", reviews: 0 });
    later(1000); await key("3");
    await until(() => el.querySelector(".pr-done"));
  });

  it("lets someone pick from the options, by tapping or with 1 to 4", async () => {
    const quiz = (id: string) => card({ id, ...quizSides({ question: "What helps most?", options: ["Reading twice", "Trying to remember", "Underlining"], right: "Trying to remember", why: "Reaching for it makes it stick." }), source: "ai" });
    await put([quiz("a"), quiz("b"), card()]);
    const el = await open();
    await begin(el);
    expect(asked(el)).toBe("What helps most?");
    await click(button(el.querySelector(".pc-options")!, "Trying to remember"));
    expect(text(el.querySelector(".is-right"))).toContain("Your answer, and it’s right");
    expect(text(el.querySelector("[data-answer]"))).toContain("Reaching for it makes it stick.");
    expect(text(el.querySelector(".ai-by"))).toContain("Written by AI.");
    expect(text(el.querySelector(".is-main b"))).toBe("Good");
    later(1000); await key("3");
    // The same key pressed twice picks an option, and doesn't answer the card at once.
    const wrong = [...el.querySelectorAll(".pc-options button")].findIndex((b) => !text(b).includes("Trying")) + 1;
    await key(String(wrong)); await key(String(wrong));
    expect(at(el)).toBe("2 of 3");
    expect([text(el.querySelector(".pc-said")), text(el.querySelector(".is-main b"))]).toEqual(["Not this time.", "Again"]);
    expect([...el.querySelectorAll(".pc-options button")].every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    later(1000); await key("1");
    expect((await stored("b")).lapses + (await stored("b")).reviews).toBe(1);
  });
});

describe("leaving and coming back", () => {
  it("opens the place a card comes from, and goes on with the same card afterwards", async () => {
    const before = "First things first. ", sentence = "Researchers call it mind wandering.";
    await put([card(), card({ id: "b", docId: "d1", context: sentence, front: "What do researchers call it?" }), card()], [{ id: "d1", title: "Attention", text: before + sentence }]);
    const el = await open();
    await begin(el);
    expect(el.querySelector(".pr-from a")).toBeNull(); // written by hand: no place to go
    await answer(3);
    await key(" ");
    const a = el.querySelector<HTMLAnchorElement>(".pr-from a")!;
    expect(text(a)).toBe("Attention");
    await click(a);
    await until(() => location.hash.startsWith("#/read/d1"));
    expect(new URLSearchParams(location.hash.split("?")[1]).get("at")).toBe(String(before.length));
    cleanup();
    const again = await open("#/practice");
    await until(() => again.querySelector(".pr-sit"));
    expect([at(again), asked(again), !!again.querySelector("[data-answer]")]).toEqual(["2 of 3", "What do researchers call it?", true]);
    // Undo still knows what came before.
    await key("u");
    expect(at(again)).toBe("1 of 3");
  });

  it("starts afresh the next day", async () => {
    await put([card(), card()]);
    await begin(await open());
    cleanup();
    later(DAY);
    const el = await open();
    expect([text(el.querySelector("h2")), !!el.querySelector(".pr-sit")]).toEqual(["2 flashcards today", false]);
  });
});

describe("reading aloud", () => {
  it("is not offered without a voice", async () => {
    await put([card()]);
    const el = await open();
    expect(el.querySelector('[aria-label="Read the questions aloud"]')).toBeNull();
    await begin(el);
    expect(el.querySelector('[aria-label="Read it aloud"]')).toBeNull();
  });

  it("is off to begin with, says each question once it is on, and stays on", async () => {
    const said: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class { text: string; constructor(t: string) { this.text = t; } });
    vi.stubGlobal("speechSynthesis", { getVoices: () => [], cancel: () => {}, speak: (u: { text: string; onend(): void }) => { said.push(u.text); setTimeout(() => u.onend(), 0); } });
    await put([card({ front: "First question?" }), card({ front: "Second question?" }), card({ kind: "word", front: "clause", back: "A part of a sentence.", context: "Two clauses here." })]);
    const el = await open();
    await begin(el);
    expect(said).toEqual([]);
    await click(el.querySelector('[aria-label="Read it aloud"]'));
    expect(said).toEqual(["First question?"]);
    await click(el.querySelector('[aria-label="More for this flashcard"]'));
    await click(byText(el, '[role="menuitem"]', "Read the questions aloud"));
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await answer(3);
    expect(said).toEqual(["First question?", "First question?", "Second question?"]);
    await answer(3);
    expect(said.at(-1)).toBe("clause");
    await new Promise((r) => setTimeout(r, 500)); // a breath between the word and its sentence
    expect(said.at(-1)).toBe("Two clauses here.");
    cleanup();
    sessionStorage.clear();
    const { keepSitting } = await import("./sitting");
    keepSitting(null);
    expect((await open()).querySelector('[aria-label="Read the questions aloud"]')!.getAttribute("aria-pressed")).toBe("true");
  });
});
