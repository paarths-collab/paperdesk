// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { firstReview } from "../../lib/recall";
import { addCards, keep, listCards, updateCard } from "../../lib/study";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { newCard, type Ask } from "./asks";
import { partOf } from "./part";
import { missedIn, newRound, whatComesBack, withAnswer } from "./round";
import { comeBack, earlier, keepWords } from "./save";
import { DIGEST, QUIZ, TEXT } from "./test-check";
import { keptAsks } from "./written";

let n = 0;
const DAY = 86_400_000, now = Date.now(), tomorrow = firstReview(now).due;
const item = () => `save-${n++}`;
const ask = (docId: string, more: Partial<Ask["card"]> = {}): Ask => ({ card: newCard({ docId, kind: "cloze", front: "Attention works like a {{spotlight}}.", back: "spotlight", ...more }), at: null });
const live = async (docId: string) => (await listCards(docId)).map((c) => ({ front: c.front, due: c.due }));

describe("what was missed comes back tomorrow", () => {
  it("as a new card, which can be taken back", async () => {
    const doc = item(), back = await comeBack(doc, ask(doc), now);
    expect(back!.was).toBe("made");
    expect(await live(doc)).toEqual([{ front: "Attention works like a {{spotlight}}.", due: tomorrow }]);
    await back!.undo!();
    expect(await live(doc)).toEqual([]);
  });
  it("as the card that is there already, about the same sentence or the same highlight", async () => {
    const doc = item(), late = now + 30 * DAY;
    await addCards([{ id: `${doc}-1`, docId: doc, kind: "cloze", front: "{{Attention}} works like a spotlight.", back: "Attention", due: late }, { id: `${doc}-2`, docId: doc, highlightId: "h", front: "Mine?", back: "Yes", due: late }]);
    const back = await comeBack(doc, ask(doc), now);
    expect(back!.was).toBe("sooner");
    await comeBack(doc, ask(doc, { highlightId: "h", front: "Another {{gap}}" }), now);
    expect((await live(doc)).sort((a, b) => a.front.localeCompare(b.front))).toEqual([{ front: "{{Attention}} works like a spotlight.", due: tomorrow }, { front: "Mine?", due: tomorrow }].sort((a, b) => a.front.localeCompare(b.front)));
    await back!.undo!();
    expect((await live(doc)).find((c) => c.front.startsWith("{{"))!.due).toBe(late);
  });
  it("not later than it would have, and not when its card is paused", async () => {
    const doc = item();
    await addCards([{ id: `${doc}-1`, docId: doc, kind: "cloze", front: "Attention works like a {{spotlight}}.", back: "spotlight", due: now - 1 }]);
    // (Nothing was done, so there is nothing to take back.)
    expect(await comeBack(doc, ask(doc), now)).toEqual({ was: "there", undo: null });
    expect(await live(doc)).toMatchObject([{ due: now - 1 }]);
    await updateCard(`${doc}-1`, { suspended: true });
    expect(await comeBack(doc, ask(doc), now)).toBeNull();
    expect(await live(doc)).toHaveLength(1);
  });
  it("is said the way it is", () => {
    const three = newRound("questions", [ask("a"), ask("b"), ask("c")]), miss = (back?: "tomorrow" | "never", was: "made" | "there" = "made") => ({ right: false, tried: [], undo: back === "tomorrow" && was === "made" ? async () => {} : null, back });
    const said = (...backs: (("tomorrow" | "never") | undefined)[]) => { const r = backs.reduce((x, b) => withAnswer(x, miss(b)), three); expect(missedIn(r)).toHaveLength(backs.length); return whatComesBack(r); };
    expect(said("tomorrow")).toEqual({ says: "The missed one will come back tomorrow.", undo: "Undo: don’t bring it back" });
    expect(said("tomorrow", "tomorrow")).toEqual({ says: "The 2 missed ones will come back tomorrow.", undo: "Undo: don’t bring them back" });
    expect(said("tomorrow", undefined)).toEqual({ says: "One of them will come back tomorrow.", undo: "Undo: don’t bring it back" });
    expect(said("never", "never")).toEqual({ says: "All right, they won’t come back.", undo: "" });
    expect(said(undefined)).toEqual({ says: "", undo: "" });
    // Cards that were there and due by then: only what can be taken back is offered.
    const some = (...answers: ReturnType<typeof miss>[]) => whatComesBack(answers.reduce((x, a) => withAnswer(x, a), three));
    expect(some(miss("tomorrow", "there"), miss("tomorrow", "there"))).toEqual({ says: "The 2 missed ones will come back tomorrow.", undo: "" });
    expect(some(miss("tomorrow", "there"), miss("tomorrow"), miss("tomorrow", "there"))).toEqual({ says: "The 3 missed ones will come back tomorrow.", undo: "Undo: don’t bring it back" });
    expect(some(miss("tomorrow", "there"), miss("never"), miss("tomorrow", "there"))).toEqual({ says: "2 of them will come back tomorrow.", undo: "" });
  });
});

describe("an earlier go at the same words", () => {
  const span = (start: number, end: number) => ({ start, end, name: "A part", title: "" }) as Parameters<typeof keepWords>[1];
  it("is one about mostly the same words both ways, not any that touches them", async () => {
    const doc = item();
    await keepWords(doc, span(0, 1000), "everything", 1, { had: 4, of: 5, by: "ticks" });
    expect(await earlier(doc, span(800, 1000), now)).toBeNull(); // a small part inside a big one
    expect(await earlier(doc, span(900, 1900), now)).toBeNull();
    expect(await earlier(doc, span(0, 1150), now)).toMatchObject({ text: "everything", had: 4, of: 5, by: "ticks" });
  });
});

describe("what the AI wrote before", () => {
  let api: KitApi;
  afterEach(() => { api.destroy(); document.body.innerHTML = ""; });
  const part = (heading: string) => {
    installDomStubs();
    document.body.innerHTML = `<article>${TEXT}</article>`;
    api = create({ root: document.querySelector("article")!, docId: "d" });
    const s = api.sections().find((x) => x.title === heading)!;
    return partOf(api, "here", heading, [[s.start, s.end]], heading);
  };
  it("is used for the part it is about, the newest first, and nothing twice", async () => {
    const doc = item(), helps = part("What helps"), other = { questions: [{ question: "How long does it hold?", options: ["Months", "Hours"], right: 0, answer: "Months.", quote: "will hold an idea for months" }, QUIZ.questions[0]] };
    await keep(doc, "quiz", "old", QUIZ, "Test");
    await new Promise((r) => setTimeout(r, 5));
    await keep(doc, "quiz", "new", other, "Test");
    const asks = await keptAsks("quiz", helps, doc, "en");
    expect(asks.map((q) => q.card.front.split("\n")[0])).toEqual(["How long does it hold?", "What makes remembering stronger?", "What do psychologists call it?", "Why do the gaps help?"]);
    expect(asks.every((q) => q.by === "Test" && q.card.source === "ai")).toBe(true);
    api.destroy();
    expect((await keptAsks("quiz", part("The secret"), doc, "en")).map((q) => q.card.front.split("\n")[0])).toEqual(["What is the secret?"]);
    api.destroy();
    expect(await keptAsks("quiz", part("What attention does"), doc, "en")).toEqual([]);
  });
  it("needs two main points that are in the text, and is passed over when it is muddled", async () => {
    const doc = item(), helps = part("What helps");
    await keep(doc, "digest", "x", { ...DIGEST, points: DIGEST.points.slice(1) }, "Test");
    expect(await keptAsks("digest", helps, doc, "en")).toEqual([]);
    await keep(doc, "digest", "y", DIGEST, "Test");
    expect((await keptAsks("digest", helps, doc, "en")).map((q) => q.point)).toEqual(DIGEST.points.slice(0, 2).map((p) => p.text));
    await keep(doc, "quiz", "z", { questions: "none" }, "Test");
    expect(await keptAsks("quiz", helps, doc, "en")).toEqual([]);
  });
});
