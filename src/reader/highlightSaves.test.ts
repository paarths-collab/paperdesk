import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../lib/db";
import { dropHighlight, highlightStored, saveHighlight, whenStored } from "./highlightSaves";

const full = () => Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError" });
const mark = (id: string) => ({ id, docId: "d", color: "blue" as const, note: "", start: 0, end: 3, text: "abc", prefix: "", suffix: "", created: 1, updatedAt: 0, deleted: false });
/** The disk is full until `mockRestore`. */
const fill = () => vi.spyOn(db().highlights, "put").mockImplementation(() => { throw full(); });

beforeEach(() => setCurrentUser(`saves-${crypto.randomUUID()}`));

describe("a highlight that couldn't be stored", () => {
  it("waits, is stored when there is room again, and only then lets its card be made", async () => {
    const disk = fill(), made = vi.fn();
    await expect(saveHighlight(mark("h"))).rejects.toMatchObject({ code: "quota" });
    expect(await highlightStored("h")).toBe(false);
    whenStored("h", made);
    disk.mockRestore();
    expect(made).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(made).toHaveBeenCalled(), { timeout: 8000 });
    expect(await db().highlights.get("h")).toBeDefined();
  }, 10_000);

  it("just leaves the line when it is removed first", async () => {
    const disk = fill(), made = vi.fn();
    await saveHighlight(mark("gone")).catch(() => {});
    whenStored("gone", made);
    disk.mockRestore();
    await dropHighlight("gone");
    // Another write that gets through sends the waiting ones at once; this one is no longer among them.
    await saveHighlight(mark("other"));
    await new Promise((r) => setTimeout(r, 50));
    expect(await db().highlights.get("gone")).toBeUndefined();
    expect(made).not.toHaveBeenCalled();
  });
});
