// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import * as experiments from "../../lib/experiments";
import { saveHermesMemory } from "../../lib/hermesMemory";
import { saveReadingPath } from "../../lib/readingPath";
import { daysLater } from "../../lib/recall";
import { normalizeCard, normalizeSession, normalizeTask } from "../../lib/studyRows";
import { byText, cleanup, click, flush, makeDoc, render, SETTINGS } from "../test-utils";
import { Today } from "./Today";

const now = new Date(2026, 5, 17, 12).getTime();
const book = makeDoc({ title: "Time well spent", goal: "Focus while coding", words: 9000, progress: 0.1 });
const next = makeDoc({ id: "next", title: "Coding exercises", goal: "Practise debugging" });
const privateBook = makeDoc({ id: "secret", title: "Private", goal: "Private goal", noAi: true });
const cards = Array.from({ length: 15 }, (_, i) => normalizeCard({ id: "c" + i, due: now - 1, docId: book.id }));
const tasks = ["Quiet mornings", "Walk", "Private action"].map((text, i) =>
  normalizeTask({ id: "t" + i, text, docId: i < 2 ? book.id : privateBook.id, repeat: "daily" }));
const data = { now, sessions: [], cards, tasks, settings: SETTINGS };

beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  await db().docs.bulkPut([book, next, privateBook]);
  await db().tasks.bulkPut(tasks);
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await db().delete();
  setCurrentUser(null);
});

async function select(el: Element, value: string) {
  await act(async () => {
    (el as HTMLSelectElement).value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("Plan my day", () => {
  it("reads measurements only when opened, changes the budget and links to each activity", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const find = vi.spyOn(experiments, "dueExperiments");
    for (const [i, task] of tasks.entries()) {
      await experiments.startExperiment({ docId: task.docId, taskId: task.id, days: 7, measure: ["Focus minutes", "Steps", "Private metric"][i], before: 2, direction: "higher" }, daysLater(now, i === 1 ? -3 : -8));
    }
    const el = await render(<Today docs={[book, next, privateBook]} data={data} />);
    expect(find).not.toHaveBeenCalled();
    const plan = el.querySelector(".reading-plan")!;
    await click(plan.querySelector("summary"));
    await flush();
    expect(plan.textContent).toContain("Focus while coding");
    expect(plan.textContent).not.toContain("Private");
    expect(plan.textContent).toContain("Steps");
    const address = (name: string) => byText(plan, "a", name)?.getAttribute("href");
    expect(address("Focus minutes")).toBe("#/read/d1?do=report");
    expect(address("Steps")).toBe("#/read/d1?do=report");
    expect(address("Read “Time well spent”")).toBe("#/read/d1?do=learning");
    expect(address("Quiet mornings")).toBe("#/actions");
    expect(address("Next · Coding exercises")).toBe("#/read/next?do=learning");
    const sum = () => [...plan.querySelectorAll("ol small")].reduce((s, e) => s + parseInt(e.textContent!), 0);
    expect(sum()).toBe(15);
    await select(plan.querySelectorAll("select")[1], "5");
    expect(sum()).toBe(5);
    expect(address("Review 4 flashcards")).toBe("#/practice?ids=c0%2Cc1%2Cc2%2Cc3");
    await select(plan.querySelector("select")!, next.id);
    expect(plan.querySelector(".rp-goal")?.textContent).toContain("Practise debugging");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps measurements reachable when the book and all its actions are finished", async () => {
    await experiments.startExperiment({ docId: book.id, taskId: tasks[0].id, days: 7, measure: "Minutes", direction: "higher", before: 5 }, daysLater(now, -10));
    const el = await render(<Today docs={[{ ...book, done: true, goal: "" }]}
      data={{ ...data, cards: [], tasks: [{ ...tasks[0], done: true, doneAt: daysLater(now, -5) }] }} />);
    await click(el.querySelector(".reading-plan summary"));
    await flush();
    expect(byText(el, "a", "Record Minutes")?.getAttribute("href")).toBe("#/read/d1?do=report");
  });
});

it("adapts time from session history without overriding a saved path or explicit budget", async () => {
  await saveReadingPath([next.id, book.id]);
  await saveHermesMemory({ enabled: true, learn: true });
  await db().sessions.bulkPut([5, 8, 50].map((m,i) => {
    const start = daysLater(Date.now(), -7 + i);
    return normalizeSession({ id: String(i), docId: book.id, kind: "read", start, ms: m * 60000, end: start + m * 60000 });
  }));
  const el = await render(<Today docs={[book, next]} data={data} />);
  await click(el.querySelector(".reading-plan summary"));
  await vi.waitFor(async () => { await flush(); expect(el.querySelector(".rp-adapt")?.textContent).toContain("8 minutes"); });
  const [focus, budget] = el.querySelectorAll<HTMLSelectElement>(".rp-options select");
  expect(focus.value).toBe(next.id);
  expect(budget.value).toBe("8");
  await select(budget, "25");
  await select(focus, book.id);
  expect(budget.value).toBe("25");
  expect(focus.value).toBe(book.id);
});
