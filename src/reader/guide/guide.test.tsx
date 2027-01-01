// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { saveHermesMemory } from "../../lib/hermesMemory";
import { daysLater } from "../../lib/recall";
import { setSettings } from "../../lib/repo";
import { listCards, listTasks } from "../../lib/study";
import { dayMark } from "../../lib/tasks";
import { placesOf } from "../../ui/actions/places";
import { patient } from "../after/test-patient";
import * as after from "../check/after";
import type { Section } from "../kit";
import { DOC, SETTINGS, showPart, typeInto, type Shown } from "../test-reader";
import { LearningGuide } from "./LearningGuide";
import { outline } from "./outline";
import { savePlan } from "./Plan";

const section = "To focus, silence notifications for 20 minutes and write your notes.";
const goal = "Protect my focus", title = "Write without distractions";
const html = `<h2>Preparing</h2><p>Choose one problem to solve before lunch.</p><h2>${title}</h2><p>Some words already on screen.</p><p>${section}</p><h2>Closing</h2><p>Check your notes before you close the book.</p>`;
const doc = { ...DOC, html, goal };
const action = { title: "Silence alerts", kind: "action", why: "Try a quiet start.", answer: "", quote: "silence notifications" };
const brief = { insight: "Protected writing time.", quote: "20 minutes", exercise: "Write a page.", challenge: "Which alerts are urgent?",
  action, card: { ...action, kind: "card", title: "How long?", answer: "20 minutes" } };
let s: Shown, calls: { mode: string; goal: string; memory: string; passage: string }[];
const sheet = () => document.querySelector<HTMLElement>(".lg")!;
const label = (name: string) => sheet().querySelector<HTMLButtonElement>(`[aria-label="Reading guide"] button:nth-child(${["Focus","Coach","Plan","Report"].indexOf(name) + 1})`)!;
const tab = (name: string) => s.act(() => label(name).click());
let end: ((s: Section, from?: number) => void) | null;
const reach = () => s.act(() => end?.(s.api.sections()[1], s.api.text().indexOf(section)));

beforeEach(async () => {
  setCurrentUser(crypto.randomUUID()); localStorage.clear();
  await db().docs.put(doc); await setSettings({ ai: SETTINGS.ai });
  calls = []; end = null;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init: RequestInit) => {
    if (path !== "/api/hermes") return Response.json({});
    calls.push(JSON.parse(init.body as string));
    return Response.json(brief);
  }));
  vi.spyOn(after, "watchSections").mockImplementation((_api, _attention, fn) => {
    end = fn; return () => { if (end === fn) end = null; };
  });
});
afterEach(async () => {
  await s?.close(); setCurrentUser(null);
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});

async function show() {
  s = patient(await showPart(<LearningGuide />, { doc, html }));
  await s.act(() => {});
}

it("finds the relevant source and temporarily marks it without sending or saving anything", async () => {
  await show(); await s.run("learning");
  await vi.waitFor(async () => { await s.act(() => {}); expect(sheet().textContent).toContain(title); });
  expect(sheet().textContent).toContain(section);
  await s.press("Show goal matches");
  expect(CSS.highlights.has("reading-goal")).toBe(true);
  expect(s.ops).toEqual([]);
  await s.press("Save highlight");
  expect(s.ops[0].highlight.text).toBe(section);
  await s.press("Show goal matches");
  expect(CSS.highlights.has("reading-goal")).toBe(false);
  await s.press("Edit goal");
  await s.act(() => typeInto(sheet().querySelector("textarea"), "Learn to draft reports"));
  await s.press("Save goal");
  expect((await db().docs.get(doc.id))?.goal).toBe("Learn to draft reports");
  expect(calls).toEqual([]);
});

it("uses every section, edits a step, schedules in order, and saves the text links exactly once", async () => {
  await show(); await s.run("learning"); await tab("Plan");
  await vi.waitFor(async () => { await s.act(() => {}); expect(sheet().querySelectorAll(".lg-choice")).toHaveLength(3); });
  expect(await listTasks()).toHaveLength(0);
  await s.press("Select all");
  await s.press("Every 3 days");
  await s.act(() => typeInto(sheet().querySelector("textarea"), "Plan the first problem"));
  await tab("Report"); await tab("Plan");
  expect(sheet().querySelector("textarea")?.value).toBe("Plan the first problem");
  await s.press("Schedule 3");
  const tasks = await listTasks(doc.id), places = await placesOf(tasks);
  expect(tasks).toHaveLength(3);
  const first = tasks.find((t) => t.text === "Plan the first problem")!;
  expect(first.due).toBe(dayMark(Date.now()));
  expect(places.get(first.id)?.snippet).toMatch(/^Choose one problem/);
  expect(tasks.find((t) => places.get(t.id)?.snippet === section)?.due).toBe(dayMark(daysLater(Date.now(), 3)));
  const chapters = await outline(s.api, goal, new AbortController().signal);
  const again = chapters.map((chapter, i) => ({ chapter, text: i ? chapter.step : first.text, picked: true }));
  expect(await savePlan(doc.id, again, Date.now(), 1)).toBe(0);
  expect(await listTasks(doc.id)).toHaveLength(3);
  await s.press("Measure results");
  expect(sheet().textContent).toContain("Try an experiment");
});

it("keeps existing invitations local until explicit permission, then brings back both drafts and a challenge", async () => {
  await saveHermesMemory({ enabled: true, prompts: true, profile: "Practise by doing." });
  await show();
  await reach();
  expect(calls).toEqual([]);
  await s.run("learning", { text: "coach" });
  expect(calls).toEqual([]);
  await s.press("Allow automatic coaching");
  expect(calls).toEqual([]);
  await s.press("Continue reading");
  expect(s.button("Stop coaching")).toBeTruthy();
  vi.spyOn(after, "tooSoon").mockReturnValue(false);
  await reach();
  expect(calls).toMatchObject([{ mode: "coach", goal, memory: "Practise by doing." }]);
  expect(calls[0].passage.trim()).toBe(section);
  expect(await listCards()).toHaveLength(0);
  expect(await listTasks()).toHaveLength(0);
  await s.press("Review");
  expect(sheet().textContent).toContain(brief.insight);
  expect(sheet().textContent).toContain(brief.challenge);
  expect(sheet().textContent).toContain(brief.exercise);
  await s.press("Review flashcard"); await s.press("Save flashcard");
  await s.press("Review action"); await s.press("Save action");
  expect(await listCards()).toMatchObject([{ front: brief.card.title, context: action.quote }]);
  expect(await listTasks()).toMatchObject([{ text: action.title }]);
  await s.press("Continue reading"); await reach();
  expect(calls).toHaveLength(1);
});

it("never offers automatic permission for My selection, a private document, or disabled AI", async () => {
  await saveHermesMemory({ enabled: true, prompts: true });
  await show();
  await s.act(() => s.r.onSettings({ ai: { ...SETTINGS.ai, share: "passage" } }));
  await s.run("learning", { text: "coach" });
  expect(sheet().textContent).toContain("My selection");
  expect(s.button("Allow automatic")).toBeNull();
  await s.act(() => s.r.onSettings({ ai: { ...SETTINGS.ai, enabled: false } }));
  expect(s.button("Allow automatic")).toBeNull();
  expect(calls).toEqual([]);
  await s.close();
  s = patient(await showPart(<LearningGuide />, { doc: { ...doc, noAi: true }, html }));
  await s.run("learning", { text: "coach" });
  expect(s.button("Allow automatic")).toBeNull();
});

it("revokes consent and aborts work when the setting is switched off during a request", async () => {
  await saveHermesMemory({ enabled: true });
  await show();
  let signal!: AbortSignal;
  vi.stubGlobal("fetch", vi.fn((_path, init) => new Promise<Response>((_, reject) => {
    signal = init.signal; signal.addEventListener("abort", () => reject(new Error("aborted")));
  })));
  await s.run("learning", { text: "coach" }); await s.press("Allow automatic");
  await s.press("Continue reading"); await reach();
  expect(signal.aborted).toBe(false);
  await s.act(() => saveHermesMemory({ enabled: false }));
  expect(signal.aborted).toBe(true);
  expect(s.r.offers.some((o) => o.id === "coach-ready")).toBe(false);
  await s.act(() => saveHermesMemory({ enabled: true }));
  await s.run("learning", { text: "coach" });
  expect(s.button("Allow automatic")).toBeTruthy();
  expect(end).toBeNull();
});

it("caps the total even when restarting the coach in one visit", async () => {
  await saveHermesMemory({ enabled: true });
  await show();
  await s.run("learning", { text: "coach" }); await s.press("Allow automatic");
  const offset = s.api.text().indexOf(section);
  vi.spyOn(s.r.attention!, "exact").mockReturnValue(offset);
  await s.press("Coach this paragraph"); await s.press("Stop coaching"); await s.press("Allow automatic");
  await s.press("Coach this paragraph"); await s.press("Coach this paragraph");
  expect(calls).toHaveLength(3);
  expect(sheet().textContent).toContain("Visit limit reached");
  expect(s.button("Allow automatic")).toBeNull();
});

it("remembers one item only on explicit opt-in, resumes on reopen and stops immediately on revocation", async () => {
  await saveHermesMemory({ enabled: true });
  await show(); await s.run("learning", { text: "coach" });
  await s.press("Remember for this item");
  await s.press(/^6$/);
  expect(calls).toEqual([]);
  await s.press("Allow automatic coaching for this item");
  await vi.waitFor(() => expect(sheet().textContent).toContain("Hermes is on for this item"));
  expect(sheet().textContent).toContain("0 / 6 Quick");
  await s.close();
  await show();
  await vi.waitFor(() => expect(s.button("Stop coaching")).toBeTruthy());
  expect(calls).toEqual([]);
  await reach();
  expect(calls).toHaveLength(1);
  await s.press("Review");
  expect(sheet().textContent).toContain("1 / 6 Quick");
  await s.press("Stop coaching");
  await s.close(); await show();
  expect(end).toBeNull();
  await reach();
  expect(calls).toHaveLength(1);
});

it("keeps personal controls separate from coaching and respects a larger visit budget only when selected", async () => {
  await saveHermesMemory({ enabled: true });
  await show(); await s.run("learning", { text: "coach" });
  await s.press("Learn from study history");
  expect(calls).toEqual([]);
  await s.press(/^6$/);
  await s.press("Allow automatic coaching this visit");
  vi.spyOn(s.r.attention!, "exact").mockReturnValue(s.api.text().indexOf(section));
  for (let i = 0; i < 4; i++) await s.press("Coach this paragraph");
  expect(calls).toHaveLength(4);
  await s.press("Go deeper");
  await s.press("Coach this paragraph");
  expect(calls[4].memory).toContain("counterexample");
  await s.press("Share study patterns");
  expect(s.button("Stop coaching")).toBeNull();
  expect(calls).toHaveLength(5);
  await s.close(); await show();
  expect(end).toBeNull();
});
