// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import type { HermesInput } from "../../lib/hermesContract";
import { hermesFollowUp } from "../../lib/hermesFollow";
import { readHermesMemory, saveHermesMemory } from "../../lib/hermesMemory";
import { setSettings } from "../../lib/repo";
import { addCard, addTask, gradeCard, listCards, listTasks, updateTask } from "../../lib/study";
import { dayMark } from "../../lib/tasks";
import { placesOf } from "../../ui/actions/places";
import { patient } from "../after/test-patient";
import * as after from "../check/after";
import type { Section } from "../kit";
import { DOC, selectWords, SETTINGS, showPart, typeInto, type Shown } from "../test-reader";
import { HermesCoach } from "./HermesCoach";

const text = "Attention works like a spotlight.", goal = "Focus while studying";
const action = { kind: "action", title: "Set aside one distraction", why: "Narrow your focus.", quote: "like a spotlight", answer: "" };
const card = { ...action, kind: "card", title: "What is attention like?", answer: "A spotlight." };
let s: Shown, reply: unknown, requests: HermesInput[];
const doc = { ...DOC, goal };
const sheet = () => document.querySelector(".hc")!;
const open = async () => {
  const offset = s.api.text().indexOf(text);
  expect(await s.run("hermes", { offset, end: offset + text.length })).toBe(true);
};
async function show(selected = false) {
  const ai = { ...SETTINGS.ai, share: selected ? "passage" as const : "all" as const };
  await setSettings({ ai });
  s = patient(await showPart(<HermesCoach />, { doc, settings: { ai } }));
  await s.act(() => {});
}
beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  localStorage.clear();
  await db().docs.put(doc);
  await saveHermesMemory({ enabled: true, profile: "I like hands-on examples." });
  requests = []; reply = action;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url !== "/api/hermes") return Response.json({});
    requests.push(JSON.parse(String(init.body)));
    return Response.json(reply);
  }));
});
afterEach(async () => {
  await s?.close();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  setCurrentUser(null);
});

it("previews before sending, lets me edit the action, and keeps its exact source and a follow-up", async () => {
  await show(); await open();
  expect(sheet().textContent).toContain(goal);
  expect(sheet().textContent).toContain("hands-on");
  expect(requests).toEqual([]);
  await s.act(() => typeInto(sheet().querySelector("textarea"), "For my desk"));
  await s.press("Ask Hermes");
  expect(requests).toEqual([{ passage: text, goal, question: "For my desk", memory: "I like hands-on examples.", preferred: "auto" }]);
  expect(sheet().textContent).toContain(action.why);
  expect(await listTasks()).toEqual([]);
  await s.act(() => typeInto(sheet().querySelector("textarea"), "Put away the phone"));
  await s.press("Today");
  await s.press("Save action");
  const tasks = await listTasks(), [task] = tasks;
  expect(tasks).toMatchObject([{ docId: doc.id, text: "Put away the phone", due: dayMark(Date.now()) }]);
  expect((await placesOf(tasks)).get(task.id)).toEqual({ offset: s.api.text().indexOf(action.quote), snippet: action.quote });
  expect((await readHermesMemory()).feedback).toEqual([]);
  await s.act(() => updateTask(task.id, { done: true }));
  expect((await hermesFollowUp(await listTasks(), [doc]))?.id).toBe(task.id);
  await s.act(() => s.toasts.at(-1)?.action?.run());
  expect(await listTasks()).toEqual([]);
  expect(await placesOf(tasks)).toEqual(new Map());
  expect(await hermesFollowUp([{ ...task, done: true }], [doc])).toBeNull();
});

it("learns from skipping an action and from explicit flashcard feedback, with no silent writes", async () => {
  await show(); await open(); await s.press("Ask Hermes");
  await s.press("Skip");
  expect(await listTasks()).toEqual([]);
  await open();
  expect(s.button("Flashcard")?.getAttribute("aria-pressed")).toBe("true");
  reply = card;
  await s.press("Ask Hermes");
  expect(requests[1].preferred).toBe("card");
  expect(requests[1].memory).toContain("skipped 1 action");
  await s.press("Rate this flashcard helpful");
  await s.press("Save flashcard");
  expect(await listCards()).toMatchObject([{ docId: doc.id, front: card.title, back: card.answer, source: "ai", context: card.quote }]);
  expect((await readHermesMemory()).feedback).toEqual([{ kind: "action", rating: "skip" }, { kind: "card", rating: "helpful" }]);
  await open(); await s.press("Ask Hermes"); await s.press("Save flashcard");
  expect(sheet().textContent).toContain("already have this question");
  expect(await listCards()).toHaveLength(1);
});

it("keeps selection-only sharing exact, and blocks a newly locked item at send time", async () => {
  await show(true);
  expect(await s.run("hermes", { offset: 0, end: 100 })).toBe(false);
  await s.act(() => selectWords(s.page, text));
  await s.act(() => document.querySelector<HTMLElement>('.kit-toolbar [data-act="hermes"]')!.click());
  expect(sheet().querySelector("blockquote")?.textContent).toBe(text);
  await s.press("Ask Hermes");
  expect(requests.map((x) => x.passage)).toEqual([text]);
  expect(requests[0]).toMatchObject({ goal: "", memory: "", preferred: "auto" });
  await s.press("Change focus");
  await db().docs.update(doc.id, { noAi: true });
  await s.press("Ask Hermes");
  expect(requests).toHaveLength(1);
  expect(sheet().textContent).toContain("privacy settings");
});

it("can add counts without a profile, only if requested, and never sends previous card or action text", async () => {
  await saveHermesMemory({ profile: "" });
  const old = await addCard({ docId: doc.id, front: "Private question", back: "Private answer" });
  await gradeCard(old.id, "again");
  await addTask({ text: "Private action", docId: doc.id, done: true });
  await show(); await open(); await s.press("Ask Hermes");
  expect(requests[0].memory).toBe("");
  await s.press("Change focus"); await s.press("Include my progress"); await s.press("Ask Hermes");
  expect(requests[1].memory).toContain("missed 1 of my last 1");
  expect(requests[1].memory).toContain("tried 1 of 1");
  expect(JSON.stringify(requests)).not.toContain("Private");
});

it("lets me leave my personal details out without erasing them", async () => {
  await show(); await open();
  await s.press("Include personal details");
  expect(sheet().textContent).not.toContain(goal);
  expect(sheet().textContent).not.toContain("hands-on");
  await s.press("Ask Hermes");
  expect(requests[0]).toMatchObject({ goal: "", memory: "" });
  expect((await readHermesMemory()).profile).toContain("hands-on");
});

it("rejects a preview if the saved goal has changed in a different tab", async () => {
  await show(); await open();
  await db().docs.update(doc.id, { goal: "Another goal" });
  await s.press("Ask Hermes");
  expect(requests).toHaveLength(0);
  expect(sheet().textContent).toContain("reading details changed");
});

it("asks only after accepting a section invitation and a preview, and remembers when a suggestion was too long", async () => {
  let ended: ((s: Section) => void) | undefined;
  vi.spyOn(after, "watchSections").mockImplementation((_a, _b, fn) => { ended = fn; return () => { ended = undefined; }; });
  await saveHermesMemory({ prompts: true });
  await show();
  await s.act(() => ended!(s.api.sections().find((x) => x.title === "What attention does")!));
  await s.press("Preview");
  expect(requests).toEqual([]);
  await s.press("Ask Hermes");
  expect(requests[0].passage).toContain(text);
  expect(requests[0].passage).not.toContain("Testing yourself");
  await s.press("Too long");
  expect(sheet().textContent).toContain("five minutes");
  expect(requests).toHaveLength(1);
  expect(await listTasks()).toHaveLength(0);
});

it("rejects invented source text and handles a passage with nothing useful to suggest", async () => {
  await show(); await open();
  reply = { ...card, quote: "Made up." };
  await s.press("Ask Hermes");
  expect(sheet().textContent).toContain("verify");
  reply = { kind: "none" };
  await s.press("Ask Hermes");
  expect(sheet().textContent).toContain("different focus");
  expect(await listCards()).toHaveLength(0);
});

it("cancels on leaving the preview and discards a late response", async () => {
  let done!: () => void, signal!: AbortSignal;
  vi.stubGlobal("fetch", vi.fn((_url, init) => new Promise<Response>((resolve) => {
    signal = init.signal; done = () => resolve(Response.json(action));
  })));
  await show(); await open(); await s.press("Ask Hermes");
  await s.press("Close");
  expect(signal.aborted).toBe(true);
  await s.act(done);
  expect(sheet()).toBeNull();
  expect(await listTasks()).toHaveLength(0);
});

it("registers no suggestions or prompts while consent is off", async () => {
  await saveHermesMemory({ enabled: false });
  await show();
  expect(s.r.can("hermes")).toBe(false);
  expect(requests).toEqual([]);
});
