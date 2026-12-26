// @vitest-environment jsdom
// Recovery asks once, naming what goes, and Cancel leaves everything as it was.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../lib/db";
import { isGone } from "../lib/gone";
import { newNote, removeNote, saveNote } from "../lib/repo";
import { lossText } from "./Forever";
import { Recovery } from "./Recovery";
import { click, render } from "./test-utils";

let n = 0;
beforeEach(() => { setCurrentUser(`forever-ui-${Date.now()}-${n++}`); });
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;

describe("delete for good in Recovery", () => {
  it("says what goes", () => {
    expect(lossText({ names: ["On rest"], items: 1, highlights: 14, notes: 3, cards: 9, actions: 0 })).toBe("“On rest” with 14 highlights, 3 notes and 9 cards. On all your devices. This can’t be undone.");
    expect(lossText({ names: ["A note"], items: 0, highlights: 0, notes: 1, cards: 0, actions: 0 })).toBe("“A note”. On all your devices. This can’t be undone.");
    expect(lossText({ names: ["A", "B"], items: 1, highlights: 1, notes: 0, cards: 0, actions: 0 })).toBe("Everything in Trash: 1 item and 1 highlight. On all your devices. This can’t be undone.");
  });
  it("asks first, and only then empties the Trash", async () => {
    await saveNote({ ...newNote(), id: "n1", title: "Old list", text: "x", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] } });
    await removeNote("n1");
    await render(<Recovery />);
    await vi.waitFor(() => expect(button("Empty Trash…")).toBeTruthy());
    await click(button("Delete for good…"));
    await vi.waitFor(() => expect(document.querySelector("dialog")!.textContent).toContain("“Old list”. On all your devices."));
    await click(button("Cancel"));
    expect(isGone(await db().notes.get("n1"))).toBe(false);
    await click(button("Empty Trash…"));
    await vi.waitFor(() => expect(button("Delete for good").disabled).toBe(false));
    await click(button("Delete for good"));
    await vi.waitFor(async () => expect(isGone(await db().notes.get("n1"))).toBe(true));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Nothing in Trash."));
  });
});
