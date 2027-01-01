// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { deleteForGood } from "../../lib/forever";
import { allHighlights, setSettings } from "../../lib/repo";
import { listCards } from "../../lib/study";
import { listTasks } from "../../lib/study";
import type { Doc, Highlight } from "../../lib/types";
import { HighlightsView } from "../NotesHighlights";
import { byText, cleanup, click, flush, makeDoc, render, submit, type } from "../test-utils";
import { make, makeCards, undoMade } from "../../reader/after/made";
import { cardsFrom, changeMeaning, editHighlights, makeOne, removeHighlights } from "./changes";
import { toCsv, toMarkdown } from "./export";
import { filterHighlights, grouped, kindOf, kindsIn, rowsOf } from "./model";
import { arrange, draw, wrap } from "./picture";
import { passageFrom } from "./passage";
import { renamed, retag, withTags } from "./tags";

const said = vi.hoisted(() => vi.fn());
vi.mock("../toast", async (real) => ({ ...await real<typeof import("../toast")>(), toast: said }));

const NOW = Date.now(), DAY = 86_400_000;
const hl = (id: string, over: Partial<Highlight> = {}): Highlight => ({ id, docId: "d1", start: 0, end: 10, text: `Passage number ${id} about attention`, prefix: "", suffix: "", color: "yellow", note: "", created: NOW - 40 * DAY, updatedAt: 1, deleted: false, section: "Focus", ...over });
const DOCS: Doc[] = [
  makeDoc({ id: "d1", title: "On attention", folderId: "f1", tags: ["mind"], author: "Ann Writer", text: "Before it. Passage number a about attention in a sentence. After it." }),
  makeDoc({ id: "d2", title: "Sleep", sourceKey: "url:b", tags: [] }),
];

async function seed(list: Highlight[], docs = DOCS) {
  await db().docs.bulkAdd(docs);
  await db().highlights.bulkAdd(list);
}
/** As the app draws it: what is in the address is what the page gets. */
function Page() {
  const hash = useSyncExternalStore((fn) => { window.addEventListener("hashchange", fn); return () => window.removeEventListener("hashchange", fn); }, () => location.hash);
  return <HighlightsView params={new URLSearchParams(hash.split("?")[1])} />;
}
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); await flush(); };
const show = async (query = "") => { location.hash = `#/notes?view=highlights${query}`; const el = await render(<Page />); await settle(); return el; };
const texts = (el: HTMLElement) => [...el.querySelectorAll(".hl-row blockquote")].map((q) => q.textContent!);
const ids = (el: HTMLElement) => texts(el).map((t) => /number (\w+)/.exec(t)![1]).sort();
const press = async (el: ParentNode, name: string) => {
  const b = [...el.querySelectorAll<HTMLElement>("button, a, [role=menuitem]")].find((x) => (x.getAttribute("aria-label") || x.textContent || "").trim().startsWith(name));
  if (!b) throw new Error(`No button “${name}”: ${el.textContent}`);
  await click(b);
  await settle();
};
const menuOf = async (el: HTMLElement, id: string, item: string) => {
  const row = [...el.querySelectorAll<HTMLElement>(".hl-row")].find((r) => r.textContent!.includes(`number ${id} `))!;
  await click(row.querySelector<HTMLElement>('[aria-haspopup="menu"]')!);
  await press(row, item);
};

beforeEach(async () => { localStorage.clear(); await Promise.all(db().tables.map((t) => t.clear())); await db().meta.put({ key: "docsRev", value: Math.random() }); });
afterEach(() => { cleanup(); document.body.innerHTML = ""; location.hash = ""; });

const SET = [
  hl("a", { color: "yellow", note: "Read again", tags: ["focus"] }),
  hl("b", { color: "coral", docId: "d2", created: NOW }),
  hl("c", { color: "mint", docId: "d2", tags: ["Focus", "later"] }),
  hl("d", { color: "blue", created: NOW - 400 * DAY }),
];

describe("filters", () => {
  const rows = () => rowsOf(SET, DOCS);
  const meanings = { yellow: { does: "important" as const, label: "" }, coral: { does: "confusing" as const, label: "" }, mint: { does: "action" as const, label: "" }, blue: { does: "important" as const, label: "Quote for the talk" } };
  const found = (f: Parameters<typeof filterHighlights>[1], cards = new Set<string>()) => filterHighlights(rows(), f, meanings, cards).map((r) => r.h.id).sort();

  it("work together", () => {
    expect(found({ kind: "action", doc: "d2", tag: "focus" })).toEqual(["c"]);
    expect(found({ tag: "FOCUS" })).toEqual(["a", "c"]);
    expect(found({ tag: "mind" })).toEqual(["a", "d"]); // the item's own tag
    expect(found({ folder: "f1", note: true })).toEqual(["a"]);
    expect(found({ when: "week" })).toEqual(["b"]);
    expect(found({ when: "range", to: "2000-01-01" })).toEqual([]);
    expect(found({ nocard: true }, new Set(["a", "b"]))).toEqual(["c", "d"]);
    expect(found({ q: "read AGAIN" })).toEqual(["a"]);
    expect(found({ q: "sleep", kind: "confusing" })).toEqual(["b"]);
  });

  it("keep a meaning under the person’s own name apart from the same meaning under ours", () => {
    const kinds = kindsIn(rows(), meanings).map((k) => k.label);
    expect(kinds).toEqual(["Important", "Quote for the talk", "Confusing", "Actionable"]);
    expect(found({ kind: "important" })).toEqual(["a"]);
    expect(found({ kind: kindOf("blue", meanings).key })).toEqual(["d"]);
  });

  it("group by date, item or tag", () => {
    const heads = (by: "date" | "item" | "tag") => grouped(filterHighlights(rows(), {}, meanings), by).flatMap((e) => ("head" in e ? [e.head] : []));
    expect(heads("item")).toEqual(["Sleep", "On attention"]);
    expect(heads("tag")).toEqual(["focus", "later", "mind", "No tag"].filter((h) => heads("tag").includes(h)));
    expect(heads("date")[0]).toBe("Today");
  });

  it("live in the address and show on the page", async () => {
    await seed(SET);
    await setSettings({ meanings });
    const el = await show("&kind=action&tag=focus");
    expect(ids(el)).toEqual(["c"]);
    expect(el.textContent).toContain("1 of 4");
    await press(el, "Everything");
    expect(ids(el)).toEqual(["a", "c"]);
    expect(location.hash).toBe("#/notes?view=highlights&tag=focus");
  });
});

describe("what can be done with a highlight", () => {
  it("opens at its place, explains what is to clear up, and clears it up with Undo", async () => {
    await seed(SET);
    await setSettings({ meanings: { coral: { does: "confusing", label: "" }, yellow: { does: "important", label: "" } } });
    const el = await show("&kind=confusing");
    expect(el.querySelector(".hl-src a")?.getAttribute("href")).toBe("#/read/d2?h=b");
    expect(el.querySelector(".hl-clear a")?.getAttribute("href")).toBe("#/read/d2?h=b&do=explain");
    await press(el, "Got it");
    expect((await db().highlights.get("b"))!.color).not.toBe("coral");
    expect(texts(el)).toEqual([]);
    expect(el.textContent).toContain("Cleared up");
    await press(el.querySelector(".hl-undo")!, "Undo");
    expect((await db().highlights.get("b"))!.color).toBe("coral");
    expect(texts(el)).toHaveLength(1);
  });

  it("removes with Undo", async () => {
    await seed(SET);
    const el = await show();
    await menuOf(el, "a", "Remove");
    expect((await allHighlights()).map((h) => h.id)).not.toContain("a");
    await press(el, "Undo");
    expect((await db().highlights.get("a"))).toMatchObject({ deleted: false, note: "Read again" });
    expect(ids(el)).toContain("a");
  });

  it("doesn’t bring back with Undo what was deleted for good in another tab, nor what it had made", async () => {
    await seed(SET);
    const undo = await removeHighlights(SET);
    await deleteForGood([{ table: "highlights", id: "a" }]);
    expect(await undo()).toBe(1);
    expect((await allHighlights()).map((h) => h.id).sort()).toEqual(["b", "c", "d"]);
    expect(await db().highlights.get("a")).toMatchObject({ text: "", deleted: true, gone: true });

    const list = await allHighlights(), tagged = await editHighlights(list, () => ({ tags: ["exam"] })), seen = await retag("exam", "test");
    const changed = await changeMeaning([list.find((h) => h.id === "b")!], "blue", { coral: { does: "new", label: "" }, blue: { does: "confusing", label: "" } });
    await db().highlights.update("b", { deleted: true });
    await deleteForGood([{ table: "highlights", id: "b" }]);
    expect([await changed.undo(), await seen.undo(), await tagged()]).toEqual([1, 1, 1]);
    expect((await allHighlights()).map((h) => h.id).sort()).toEqual(["c", "d"]);
  });

  it("says so when Undo comes too late", async () => {
    await seed(SET);
    const el = await show();
    await menuOf(el, "a", "Remove");
    await deleteForGood([{ table: "highlights", id: "a" }]);
    await press(el.querySelector(".hl-undo")!, "Undo");
    expect(ids(el)).toEqual(["b", "c", "d"]);
    expect(said).toHaveBeenLastCalledWith("That was deleted for good, so it didn’t come back");
  });

  it("edits the note and tags, suggesting tags in use", async () => {
    await seed(SET);
    const el = await show();
    await menuOf(el, "b", "Add a note or tags");
    const dlg = document.querySelector<HTMLElement>(".dlg")!;
    await type(dlg.querySelector("textarea")!, "Ask Sam");
    await press(dlg, "later");
    await type(dlg.querySelector<HTMLInputElement>(".hl-tagfield input")!, "#new one, focus");
    await submit(dlg.closest("form") ?? dlg.querySelector("form")!);
    await settle();
    expect(await db().highlights.get("b")).toMatchObject({ note: "Ask Sam", tags: ["later", "new one", "focus"] });
  });

  it("makes flashcards and actions once, and takes them back", async () => {
    await seed(SET);
    const el = await show();
    await menuOf(el, "a", "Make a flashcard");
    expect((await listCards()).map((c) => c.highlightId)).toEqual(["a"]);
    await menuOf(el, "a", "Make a flashcard");
    expect(el.textContent).toContain("It has a flashcard already");
    await menuOf(el, "c", "Make an action");
    expect(await listTasks()).toHaveLength(1);
    await press(el.querySelector(".hl-undo")!, "Undo");
    expect(await listTasks()).toHaveLength(0);
  });

  it("never takes away what was asked for by name when the highlight changes", async () => {
    await seed([hl("a", { color: "coral" }), hl("b", { color: "yellow" })]);
    await setSettings({ meanings: { coral: { does: "confusing", label: "" }, yellow: { does: "new", label: "" } } });
    // One the colour made by itself still goes with the colour.
    await make(hl("b"), "new", passageFrom(undefined, hl("b")), "On attention");
    await makeOne(hl("a", { color: "coral" }), "card", { coral: { does: "confusing", label: "" } });
    await makeOne(hl("a", { color: "coral" }), "action", { coral: { does: "confusing", label: "" } });
    await changeMeaning([hl("a", { color: "coral" }), hl("b")], "blue", { coral: { does: "confusing", label: "" }, yellow: { does: "new", label: "" } });
    expect((await listCards()).map((c) => c.highlightId)).toEqual(["a"]);
    expect((await listTasks()).map((t) => t.highlightId)).toEqual(["a"]);
  });

  it("keeps a card the colour had made once it is asked for by name, or with several", async () => {
    await seed([hl("a"), hl("b")]);
    const meanings = { yellow: { does: "new" as const, label: "" } };
    for (const id of ["a", "b"]) await make(hl(id), "new", passageFrom(undefined, hl(id)), "On attention");
    expect((await makeOne(hl("a"), "card", meanings)).had).toBe(true);
    await cardsFrom([hl("b")], meanings);
    await changeMeaning([hl("a"), hl("b")], "blue", meanings);
    expect(await listCards()).toHaveLength(2);
  });

  it("keeps a card with a looked-up meaning that was asked for, still says the AI wrote it, and Undo removes it", async () => {
    const list = [hl("a", { text: "spotlight", color: "orange" }), hl("b", { text: "ennui", color: "orange" })];
    await seed(list);
    const meanings = { orange: { does: "word" as const, label: "" }, yellow: { does: "new" as const, label: "" } }, known = async () => "What it means";
    await makeCards([list[0]], (h) => ({ does: "word", p: passageFrom(undefined, h) }), "On attention", known);
    // This one the colour made by itself, and it is asked for later.
    await make(list[1], "word", passageFrom(undefined, list[1]), "On attention", known);
    await cardsFrom([list[1]], meanings);
    await changeMeaning(list, "blue", meanings);
    expect((await listCards()).map((c) => [c.back, c.source])).toEqual([["What it means", "ai"], ["What it means", "ai"]]);
    await undoMade(list[0]);
    expect((await listCards()).map((c) => c.highlightId)).toEqual(["b"]);
  });

  it("changes many in one transaction, says how far it is, and one Undo puts all back", async () => {
    const list = Array.from({ length: 1000 }, (_, i) => hl(`m${i}`, { color: "coral" }));
    await seed(list);
    const meanings = { yellow: { does: "new" as const, label: "" }, coral: { does: "confusing" as const, label: "" } };
    const transactions = vi.spyOn(db(), "transaction"), told: number[] = [];
    const undo = await editHighlights(list, () => ({ tags: ["exam"] }), (done) => told.push(done));
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(told).toEqual([250, 500, 750, 1000]);
    expect((await allHighlights()).filter((h) => h.tags?.includes("exam"))).toHaveLength(1000);
    await undo();
    expect((await allHighlights()).filter((h) => h.tags?.length)).toHaveLength(0);
    transactions.mockRestore();

    const changed = await changeMeaning(await allHighlights(), "yellow", meanings);
    expect(changed.cards).toBe(1000);
    await changed.undo();
    expect(await listCards()).toHaveLength(0);
    expect((await allHighlights()).every((h) => h.color === "coral")).toBe(true);
    const putBack = await removeHighlights(await allHighlights());
    expect(await allHighlights()).toHaveLength(0);
    await putBack();
    expect(await allHighlights()).toHaveLength(1000);
  }, 120_000);

  it("changes nothing when it can’t save them all", async () => {
    await seed([hl("a", { color: "coral" }), hl("b", { color: "coral" })]);
    const full = vi.spyOn(db().cards, "bulkPut").mockRejectedValue(new Error("no room"));
    await expect(changeMeaning([hl("a", { color: "coral" }), hl("b", { color: "coral" })], "yellow", { yellow: { does: "new", label: "" }, coral: { does: "confusing", label: "" } })).rejects.toThrow();
    full.mockRestore();
    expect((await allHighlights()).map((h) => h.color)).toEqual(["coral", "coral"]);
  });

  it("does several at once: tag, flashcards, change what they are", async () => {
    await seed(SET);
    await setSettings({ meanings: { coral: { does: "confusing", label: "" } } });
    const el = await show();
    await press(el, "Select all shown");
    expect(el.querySelector(".hl-bar-n")!.textContent).toBe("4 selected");
    const more = async (item: string) => { await press(el.querySelector(".hl-bar")!, "More for the selected"); await press(el.querySelector(".hl-bar")!, item); };
    await more("Add a tag");
    const dlg = document.querySelector<HTMLElement>(".dlg")!;
    await type(dlg.querySelector<HTMLInputElement>("input")!, "exam");
    await press(dlg, "Add tag");
    expect((await allHighlights()).every((h) => h.tags?.includes("exam"))).toBe(true);
    await more("Make flashcards");
    // Working the questions out takes longer than a moment on a busy machine.
    await vi.waitFor(() => expect(el.querySelector(".hl-undo")!.textContent).toContain("4 flashcards made"), { timeout: 4000 });
    expect(await listCards()).toHaveLength(4);
    await press(el.querySelector(".hl-undo")!, "Undo");
    expect(await listCards()).toHaveLength(0);
    await more("Change what they are");
    await click(document.querySelector<HTMLElement>(".hl-kinds button")!);
    await settle();
    expect(new Set((await allHighlights()).map((h) => h.color)).size).toBe(1);
    await press(el.querySelector(".hl-undo")!, "Undo");
    expect((await db().highlights.get("b"))!.color).toBe("coral");
  });

  it("says nothing of an item that was removed beyond its name", async () => {
    await seed([hl("x", { docId: "gone" })]);
    const el = await show();
    expect(el.querySelector(".hl-src a")).toBeNull();
  });
});

describe("tags", () => {
  it("renames, joins and removes a tag everywhere, with Undo", async () => {
    await seed(SET);
    expect(withTags(["a"], "#B, a ,  c  d")).toEqual(["a", "B", "c d"]);
    expect(renamed(["x", "y"], "x", "Y")).toEqual(["Y"]);
    const { changed, undo } = await retag("focus", "attention");
    expect(changed).toBe(2);
    expect((await db().highlights.get("c"))!.tags).toEqual(["attention", "later"]);
    await retag("mind", "");
    expect((await db().docs.get("d1"))!.tags).toEqual([]);
    expect((await db().docs.get("d1"))!.userSet.tags).toBe(true);
    await undo();
    expect((await db().highlights.get("c"))!.tags).toEqual(["Focus", "later"]);
  });

  it("can be managed from the page, and the filter follows a new name", async () => {
    await seed(SET);
    const el = await show("&tag=focus");
    // A filter chosen from the address shows where it was chosen.
    await press(el, "Rename or remove tags");
    const dlg = () => document.querySelector<HTMLElement>(".dlg")!;
    await press(dlg(), "Rename the tag focus");
    await type(dlg().querySelector("input")!, "later");
    await press(dlg(), "Join");
    expect((await db().highlights.get("a"))!.tags).toEqual(["later"]);
    expect(location.hash).toContain("tag=later");
    expect(el.textContent).toContain("joined with");
  });
});

describe("a passage over two paragraphs", () => {
  it("has its words apart on a card, whether it is found in the text or not", () => {
    const h = { text: "the walk.Always stretch", words: "the walk.\nAlways stretch", start: 7 } as Highlight;
    expect(passageFrom({ text: "Before the walk.\n\nAlways stretch.", lang: "en" }, h).text).toBe("the walk. Always stretch");
    expect(passageFrom(undefined, h).text).toBe("the walk. Always stretch");
  });
});

describe("taking them elsewhere", () => {
  const rows = rowsOf([hl("a", { note: "A \"note\", twice", tags: ["x"], end: 20 }), hl("b", { docId: "d2", text: "=SUM(A1)\nsecond line" })], DOCS);
  it("writes Markdown grouped by item with links back", () => {
    const md = toMarkdown(rows, {}, "https://p.example/");
    expect(md).toContain("## On attention");
    expect(md).toContain("> Passage number a about attention");
    expect(md).toContain("[Open](https://p.example/#/read/d1?h=a)");
  });
  it("writes CSV that a spreadsheet won’t run", () => {
    const csv = toCsv(rows, {}, "https://p.example/");
    expect(csv).toContain('"A ""note"", twice"');
    expect(csv).toContain("'=SUM(A1)");
  });
});

describe("five thousand highlights", () => {
  it("draws the first hundred quickly, and grows", async () => {
    const colors = ["yellow", "coral", "mint", "blue"];
    await seed(Array.from({ length: 5000 }, (_, i) => hl(`n${i}`, { color: colors[i % 4], docId: i % 2 ? "d1" : "d2", created: NOW - i * 60_000, tags: i % 9 ? undefined : ["x"] })));
    const at = performance.now();
    const rows = rowsOf(await allHighlights(), DOCS);
    const read = performance.now();
    for (const by of ["date", "item", "tag"] as const) grouped(filterHighlights(rows, { q: "attention" }), by);
    expect(performance.now() - read).toBeLessThan(1500);
    const el = await show();
    expect(performance.now() - at).toBeLessThan(8000);
    expect(texts(el)).toHaveLength(100);
    expect(el.textContent).toContain("5,000 highlights");
  }, 30_000);
});

describe("a passage as a picture", () => {
  const measure = (text: string, size: number) => text.length * size * 0.5;
  it("wraps, shrinks or cuts so that it fits", () => {
    expect(wrap("one two three four", 40, 10, measure)).toEqual(["one two", "three", "four"]);
    expect(wrap("abcdefghij", 25, 10, measure)).toEqual(["abcde", "fghij"]);
    expect(wrap("नमस्ते दुनिया", 20, 10, measure).join("")).toBe("नमस्तेदुनिया");
    const short = arrange("A short line.", "square", "smaller", measure);
    expect(short).toMatchObject({ size: 64, cut: false, lines: ["A short line."] });
    const long = "word ".repeat(400);
    const small = arrange(long, "square", "smaller", measure), cut = arrange(long, "square", "cut", measure);
    expect(small.size).toBeLessThan(cut.size);
    expect(cut.cut).toBe(true);
    expect(cut.lines.at(-1)!.endsWith("word…")).toBe(true);
    expect(cut.lines.length * cut.size * 1.45).toBeLessThanOrEqual(1080 - 2 * 96 - 170);
    expect(arrange("word ".repeat(70), "tall", "cut", measure).lines.length).toBeGreaterThan(0);
  });

  it("is drawn with the title and the author", () => {
    const said: string[] = [], ctx = { fillRect: vi.fn(), fillText: (t: string) => said.push(t), measureText: (t: string) => ({ width: t.length * 10 }) } as unknown as CanvasRenderingContext2D;
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(ctx as never);
    draw(canvas, { text: "A short line.", title: "On attention", author: "Ann Writer", shape: "tall", long: "smaller", font: "serif", bg: "white", ink: "black", mark: "gold" });
    expect([canvas.width, canvas.height]).toEqual([1080, 1350]);
    expect(said).toEqual(["A short line.", "On attention", "Ann Writer"]);
  });

  it("can be asked for from a highlight and downloaded", async () => {
    const ctx = { fillRect: vi.fn(), fillText: vi.fn(), measureText: (t: string) => ({ width: t.length * 10 }) };
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    const blob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["x"])));
    URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await seed(SET);
    const el = await show("&doc=d1");
    await menuOf(el, "a", "Share as a picture");
    await settle();
    expect(ctx.fillText).toHaveBeenCalledWith("Ann Writer", expect.any(Number), expect.any(Number));
    await press(document.querySelector<HTMLElement>(".dlg")!, "Download");
    expect(clicked).toHaveBeenCalled();
    [context, blob, clicked].forEach((s) => s.mockRestore());
    expect(byText(document.body, ".dlg-title, h2", "Share as a picture")).toBeTruthy();
  });
});
