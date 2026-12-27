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
