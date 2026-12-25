import "fake-indexeddb/auto";
// Test helpers for the Practice screens (not part of the app): the real study functions, live query and settings on a
// database in memory, and the screen as the address asks for it. Use with:
//   vi.mock("../deps", async () => (await import("./test-practice")).realDeps());
import { act } from "react";
import { expect, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { normalizeCard } from "../../lib/studyRows";
import type { Card, Doc, Settings } from "../../lib/types";
import { useRoute } from "../router";
import { flush, makeDeps, makeDoc, render } from "../test-utils";
import { Toaster } from "../toast";
import { keepSitting } from "./sitting";

export async function realDeps() {
  const repo = await import("../../lib/repo"), study = await import("../../lib/study");
  // Each one can still be watched, or made to fail.
  const watched = Object.fromEntries(Object.entries(study).map(([k, v]) => [k, vi.fn(v as (...a: unknown[]) => unknown)]));
  return {
    ...makeDeps(), ...watched, listDocs: repo.listDocs, getDoc: repo.getDoc, allHighlights: repo.allHighlights,
    getSettings: repo.getSettings, setSettings: repo.setSettings, useLive: (await import("../../lib/useLive")).useLive,
  };
}

export const HOUR = 3_600_000, DAY = 24 * HOUR;
const clock = Date.now;
let ahead = 0;
/** The time as the app sees it. */
export const now = () => clock() + ahead;
/** Lets time pass at once. */
export const later = (ms: number) => { ahead += ms; };

/** An empty library of its own for each test, and a clock that can be moved on. */
export async function freshLibrary() {
  ahead = 0;
  vi.spyOn(Date, "now").mockImplementation(now);
  setCurrentUser(`practice-${crypto.randomUUID()}`);
  keepSitting(null);
  localStorage.clear(); sessionStorage.clear();
  document.documentElement.scrollTop = 0;
}
let made = 0;
/** A card that is due since yesterday; each one a little later than the one before. */
export const card = (more: Partial<Card> = {}): Card => normalizeCard({ id: `c${++made}`, front: `Question ${made}`, back: `Answer ${made}`, due: now() - DAY + made * 1000, created: made, ...more });
export async function put(cards: Card[], docs: Partial<Doc>[] = []) {
  await db().docs.bulkPut(docs.map((d) => makeDoc(d)));
  await db().cards.bulkPut(cards);
}
export const stored = async (id: string) => (await db().cards.get(id))!;
export const settings = async (patch: Partial<Settings>) => { await (await import("../../lib/repo")).setSettings(patch); };

function Screen({ page: Page }: { page: React.ComponentType<{ route: ReturnType<typeof useRoute> }> }) {
  return <div className="ui"><Page route={useRoute()} /><Toaster /></div>;
}
export async function open(hash = "#/practice") {
  location.hash = hash;
  const { default: page } = await import("./Practice"), el = await render(<Screen page={page} />);
  await until(() => el.querySelector("main:not([aria-busy=true])"));
  return el;
}
/** Waits for something to come true: live queries answer in their own time. */
export async function until(ok: () => unknown) {
  for (let i = 0; i < 80 && !ok(); i++) await flush(1);
  expect(ok()).toBeTruthy();
}
/** Presses a key where the focus is. */
export async function key(k: string, more: KeyboardEventInit = {}) {
  await act(async () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more })); });
  await flush();
}
/** The words on the screen, as one line. */
export const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
