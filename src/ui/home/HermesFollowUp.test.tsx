// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { trackHermesTask } from "../../lib/hermesFollow";
import { readHermesMemory, saveHermesMemory } from "../../lib/hermesMemory";
import { normalizeTask } from "../../lib/studyRows";
import { useLive } from "../../lib/useLive";
import { byText, cleanup, click, flush, makeDoc, render, SETTINGS } from "../test-utils";
import { Today } from "./Today";

const book = makeDoc({ done: true, noAi: false });
const task = normalizeTask({ id: "t", docId: book.id, text: "Work for 20 minutes without notifications", created: 1 });
const done = { ...task, done: true, doneAt: 2 };
const data = { now: Date.now(), settings: { ...SETTINGS, goal: { minutes: 0 } }, cards: [], sessions: [] };
function HomeToday() {
  const docs = useLive(() => db().docs.toArray(), [], []);
  const tasks = useLive(() => db().tasks.toArray(), [], []);
  return <Today docs={docs} data={{ ...data, tasks }} />;
}

beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  await db().docs.put(book);
  await db().tasks.put(done);
  await saveHermesMemory({ enabled: true });
  await trackHermesTask(task);
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await db().delete(); setCurrentUser(null); });

describe("a follow-up on Home", () => {
  it("appears when the task is completed, leaves on undo and hides private sources", async () => {
    await db().tasks.put(task);
    const el = await render(<HomeToday />);
    const question = () => el.querySelector(".hermes-follow");
    expect(question()).toBeNull();
    await act(async () => { await db().tasks.put(done); });
    await flush();
    expect(question()?.textContent).toContain(task.text);
    await act(async () => { await db().tasks.put(task); });
    await flush();
    expect(question()).toBeNull();
    await act(async () => {
      await db().docs.put({ ...book, noAi: true });
      await db().tasks.put(done);
    });
    await flush();
    expect(question()).toBeNull();
  });

  it.each([["Yes", "helpful"], ["No", "unhelpful"], ["Too long", "too-long"], ["Dismiss", null]])(
    "accepts %s on an otherwise quiet Home without making a request", async (label, rating) => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      const el = await render(<HomeToday />);
      expect(el.querySelectorAll(".hermes-follow")).toHaveLength(1);
      await click(byText(el, ".hermes-follow button", label!));
      expect((await readHermesMemory()).feedback).toEqual(rating ? [{ kind: "action", rating }] : []);
      expect(el.querySelector(".today")).toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
