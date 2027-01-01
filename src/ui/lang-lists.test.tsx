// @vitest-environment jsdom
// Titles, snippets and quotes in lists are told in the item's own language, so a screen reader takes the right voice.
import { afterEach, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import type { Found, Piece } from "../lib/find";
import { Results } from "./explore/Results";
import { Home } from "./Home";
import { StatusLine } from "./StatusLine";
import { cleanup, flush, makeDoc, render } from "./test-utils";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const HI = "सुबह की सैर";
const words = (text: string): Piece[] => [{ text, mark: false }];
const none = { hits: [], total: 0 };
/** The language each piece of Hindi on the screen is told in. */
const told = (el: Element) => [...el.querySelectorAll("*")].filter((e) => !e.children.length && /\p{Script=Devanagari}/u.test(e.textContent!))
  .map((e) => e.closest("[lang]")?.getAttribute("lang") ?? "");

it("in what a search found: highlights, notes, cards and actions", async () => {
  const found: Found = {
    folders: [], items: none, inside: none, colors: {}, within: "", looked: 0, of: 0, done: true,
    highlights: { total: 1, hits: [{ id: "h", docId: "d", title: HI, lang: "hi", color: "yellow", text: words(HI), note: [], label: [] }] },
    notes: { total: 1, hits: [{ id: "n", title: words(HI), text: words(HI), label: [], about: HI, aboutLang: "hi", lang: "hi", updatedAt: 1 }] },
    cards: { total: 1, hits: [{ id: "c", type: "card", front: words(HI), back: words(HI), docId: "d", highlightId: "", about: HI, aboutLang: "hi", lang: "hi", done: false }] },
  };
  const el = await render(<Results view={{ q: "x", kind: "all", scope: {} }} found={found} looking={false} onMore={() => {}} />);
  const got = told(el);
  expect(got.length).toBeGreaterThanOrEqual(8);
  expect(new Set(got)).toEqual(new Set(["hi"]));
});

it("in “Already in your library”", async () => {
  const el = await render(<StatusLine status={{ text: "", twin: makeDoc({ title: HI, lang: "hi" }) }} />);
  expect(told(el)).toEqual(["hi"]);
});

it("in the introductions on Home", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ title: HI, lang: "hi", summary: HI, addedAt: Date.now() })]);
  const el = await render(<Home />);
  await flush();
  expect(el.querySelector(".feed-intro")!.getAttribute("lang")).toBe("hi");
});
