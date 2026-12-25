import { describe, expect, it } from "vitest";
import { joinRows, quiet } from "./joinRows";
import type { Card, Position, Task } from "./types";

describe("rows two devices changed at once", () => {
  it("joins places and study rows quietly, but never items, notes or highlights", () => {
    expect((["positions", "cards", "tasks", "sessions", "presets", "kept"] as const).every(quiet)).toBe(true);
    expect((["docs", "highlights", "notes", "folders"] as const).some(quiet)).toBe(false);
  });

  it("keeps the later place, and when the item was last opened anywhere", () => {
    const a = { docId: "d", offset: 10, snippet: "a", progress: 0.1, openedAt: 900, by: "phone", updatedAt: 100 } as Position;
    const b = { docId: "d", offset: 50, snippet: "b", progress: 0.5, openedAt: 200, by: "desk", updatedAt: 200 } as Position;
    expect(joinRows("positions", a, b)).toEqual({ ...b, openedAt: 900 });
    expect(joinRows("positions", b, a)).toEqual({ ...b, openedAt: 900 });
    expect(joinRows("positions", { ...a, openedAt: 1 }, b)).toBe(b);
  });

  it("keeps every answer to a flashcard and every tick of a habit, once each", () => {
    const card = (updatedAt: number, ...at: number[]) => ({ id: "c", step: at.length, history: at.map((t) => ({ at: t, grade: "good" })), updatedAt }) as unknown as Card;
    const joined = joinRows("cards", card(5, 1, 2, 5), card(9, 1, 2, 9));
    expect(joined.history.map((h) => h.at)).toEqual([1, 2, 5, 9]);
    expect(joined.updatedAt).toBe(9);
    const task = (updatedAt: number, ...log: number[]) => ({ id: "t", log, updatedAt }) as unknown as Task;
    expect(joinRows("tasks", task(7, 1, 3), task(4, 1, 2))).toMatchObject({ log: [1, 2, 3], updatedAt: 7 });
  });
});
