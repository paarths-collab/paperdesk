// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { dayKey } from "../../lib/recall";
import { useLive } from "../../lib/useLive";
import { db } from "../../lib/db";
import { getNote, removeNote, saveNote, newNote } from "../../lib/repo";
import { listSessions, saveSession } from "../../lib/study";
import type { Note } from "../../lib/types";
import { click, render, type } from "../test-utils";
import { parseHash } from "../router";
import Insights from "./Insights";

// The real database: the screen is about what was saved.
vi.mock("../deps", async () => {
  const repo = await import("../../lib/repo"), study = await import("../../lib/study"), live = await import("../../lib/useLive");
  return { ...repo, ...study, ...live };
});

const DAY = 86_400_000;
const show = (hash = "#/insights") => render(<Insights route={parseHash(hash)} />);
/** Waits for what is looked for: the database and the thinking take a moment. */
const until = async (check: () => void) => vi.waitFor(async () => { await act(async () => { await new Promise((done) => setTimeout(done, 20)); }); check(); }, { timeout: 5000 });
const sitting = (i: number) => {
  const start = Date.now() - i * DAY - 3_600_000;
  return saveSession({ id: `s${i}`, kind: "read", docId: "gone", start, end: start + 600_000, ms: 600_000, words: 2000, modes: i % 2 ? ["spotlight"] : [], understood: i % 2 ? 5 : 2 });
};

beforeEach(async () => { await Promise.all([db().sessions.clear(), db().kept.clear(), db().notes.clear(), db().cards.clear(), db().outbox.clear()]); });

describe("Insights", () => {
  it("says what will appear when there is nothing yet, without empty charts", async () => {
    const el = await show();
    await until(() => expect(el.textContent).toContain("Nothing to show yet"));
    expect(el.querySelector(".in-chart, .in-grid, table")).toBeNull();
    expect(el.textContent).not.toContain("%");
  });

  it("doesn’t say they told it, when a level may have been worked out for them", async () => {
    const start = Date.now() - 3_600_000;
    await saveSession({ id: "hard", kind: "read", docId: "gone", start, end: start + 600_000, ms: 600_000, words: 2000, modes: [], understood: 2 });
    const el = await show();
    await until(() => expect(el.textContent).toContain("Following all of it was hard in 1 sitting."));
    expect(el.textContent).not.toMatch(/told us|you rated/);
  });

  it("shows the week, what was followed, what helps and the year, and keeps the aid on when asked", async () => {
    for (let i = 0; i < 20; i++) await sitting(i);
    const el = await show();
    await until(() => expect(el.textContent).toContain("When the rest of the page was dimmed you followed more: 10 of 10 against 0 of 10."));
    expect(el.textContent).toContain("You read 70 minutes on 7 days.");
    expect(el.textContent).toContain("You followed most of it in 10 of 20 sittings.");
    expect(el.textContent).toContain("20 days with reading");
    expect(el.textContent).toContain("Make a card from a highlight");
    expect(el.querySelectorAll("table").length).toBeGreaterThanOrEqual(3);
    expect([...el.querySelectorAll('[role="grid"] [tabindex="0"]')]).toHaveLength(1);
    await click([...el.querySelectorAll("button")].find((b) => b.textContent === "Keep it on")!);
    const { getSettings } = await import("../../lib/repo");
    await until(() => expect(el.textContent).toContain("It’s on."));
    expect((await getSettings()).modes.spotlight).toBe(true);
    expect(await listSessions()).toHaveLength(20);
  });

  it("moves through the calendar with the arrows", async () => {
    await sitting(1);
    const el = await show();
    await until(() => expect(el.querySelector('[role="grid"] [tabindex="0"]')).not.toBeNull());
    const cell = () => el.querySelector<HTMLElement>('[role="grid"] [tabindex="0"]')!;
    const before = cell().getAttribute("aria-label");
    await act(async () => { cell().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); });
    expect(cell().getAttribute("aria-label")).not.toBe(before);
    expect(el.querySelector(".in-chosen")!.textContent).toContain("10 minutes");
  });

  const today = () => dayKey(Date.now()), noteNow = async () => (await db().notes.get(`day:${today()}`)) as Note | undefined;
  it("keeps one note for a day, titled with the date, and takes it up again after it was removed", async () => {
    let el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.querySelector("textarea")).not.toBeNull());
    expect(el.textContent).toContain("Nothing that day");
    const write = async (words: string) => {
      await type(el.querySelector("textarea")!, words);
      await act(async () => { el.querySelector("textarea")!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    };
    await write("Rain all day.\nRead by the window.");
    await until(async () => expect(el.textContent).toContain("Saved to your notes"));
    const note = (await noteNow())!;
    expect(note.title).toMatch(/^\w+ \d+ \w+ \d{4}$/);
    expect(note.text).toBe(`${note.title}\nRain all day.\nRead by the window.`);

    await removeNote(note.id);
    el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.querySelector("textarea")?.value).toBe(""));
    await write("Again.");
    await until(() => expect(el.textContent).toContain("Saved to your notes"));
    expect((await getNote(note.id))?.text).toBe(`${note.title}\nAgain.`);
    expect(await db().notes.count()).toBe(1);
  });

  it("leaves a note that holds more than plain lines to the notes editor", async () => {
    await saveNote({ ...newNote(), id: `day:${today()}`, title: "T", text: "T\nitem", doc: { type: "doc", content: [{ type: "heading", content: [{ type: "text", text: "T" }] }, { type: "bulletList", content: [] }] } });
    const el = await show(`#/insights?day=${today()}`);
    await until(() => expect(el.textContent).toContain("Edit in Notes"));
    expect(el.querySelector("textarea")).toBeNull();
  });
});

describe("the suggestion on Home", () => {
  it("can be undone, back to how it was before", async () => {
    const { HomeSuggestion } = await import("./HomeSuggestion");
    const repo = await import("../../lib/repo");
    for (let i = 0; i < 20; i++) await sitting(i);
    await repo.setSettings({ modes: repo.DEFAULT_SETTINGS.modes, preset: "" });
    const Live = () => {
      const settings = useLive(() => repo.getSettings(), [], null), sessions = useLive(() => listSessions(), [], []);
      return settings && <HomeSuggestion docs={[]} settings={settings} sessions={sessions} />;
    };
    const el = await render(<Live />);
    const button = (name: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === name)!;
    await until(() => expect(button("Keep it on")).toBeTruthy());
    await click(button("Keep it on"));
    await until(async () => expect(button("Undo")).toBeTruthy());
    expect((await repo.getSettings()).modes.spotlight).toBe(true);
    await click(button("Undo"));
    await until(() => expect(button("Keep it on")).toBeTruthy());
    expect((await repo.getSettings()).modes.spotlight).toBe(false);
  });
});
