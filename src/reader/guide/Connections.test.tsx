// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { normalizeCard } from "../../lib/studyRows";
import { DOC, showPart, type Shown } from "../test-reader";
import { Connections } from "./Connections";

const source = { ...DOC, goal: "Protect my focus" };
let view: Shown | undefined;
beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  await db().docs.bulkPut([source, { ...DOC, id: "prior", title: "Focus techniques", done: true },
    { ...DOC, id: "unread", title: "Retrieval practice" }, { ...DOC, id: "hidden", title: "Focus and retrieval", noAi: true }]);
  await db().cards.put(normalizeCard({ id: "q", docId: source.id, front: "Why does retrieval help?", history: [{ grade: "again", at: Date.now() - 5000 }] }));
});
afterEach(async () => {
  await view?.close();
  view = undefined;
  vi.unstubAllGlobals();
  await db().delete();
  setCurrentUser(null);
});

it("connects this goal and a missed question to earlier and next reading without a request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  view = await showPart(<Connections />, { doc: source });
  await view.act(() => {});
  expect(view.button("Revisit Focus techniques")?.getAttribute("href")).toBe("#/read/prior");
  expect(view.button("Read next · Retrieval practice")?.getAttribute("href")).toBe("#/read/unread?do=learning");
  expect(view.button("Review 1 missed")?.getAttribute("href")).toBe("#/practice?ids=q");
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps a private source out of connections", async () => {
  view = await showPart(<Connections />, { doc: { ...source, noAi: true } });
  expect(view.page.querySelector(".rx-group")).toBeNull();
});

it("compares a matching highlight and lets the reader save the order without copying any notes", async () => {
  const { normalizeHighlight } = await import("../../lib/repo");
  await db().highlights.put(normalizeHighlight({ id: "mark", docId: "prior", start: 3, end: 18, text: "Focus starts with a question.", note: "Not a citation" }));
  view = await showPart(<Connections />, { doc: source });
  await view.act(() => {});
  await view.press("Compare ideas");
  expect(view.page.querySelector(".cx-compare")?.textContent).toContain("Focus starts with a question.");
  expect(view.page.textContent).not.toContain("Not a citation");
  expect(view.button("Your highlight in")?.getAttribute("href")).toBe("#/read/prior?h=mark");
  await view.press("Save path on this device");
  const { readPathIds } = await import("../../lib/readingPath");
  expect(await readPathIds()).toEqual([source.id, "unread"]);
});

it("still finds a highlight in an item with more saved words than it looks through", async () => {
  const { normalizeHighlight } = await import("../../lib/repo");
  await db().highlights.put(normalizeHighlight({ id: "00mark", docId: "prior", start: 3, end: 18, text: "Focus starts with a question." }));
  await db().highlights.bulkPut(Array.from({ length: 60 }, (_, i) => normalizeHighlight({ id: `word${i}`, docId: "prior", start: 0, end: 4, text: "word", lookup: { meaning: "m", sentence: "" } })));
  view = await showPart(<Connections />, { doc: source });
  await view.act(() => {});
  await view.press("Compare ideas");
  expect(view.page.querySelector(".cx-compare")?.textContent).toContain("Focus starts with a question.");
});
