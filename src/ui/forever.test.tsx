// @vitest-environment jsdom
// Recovery asks once, naming what goes, and Cancel leaves everything as it was.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../lib/db";
import { isGone } from "../lib/gone";
import { newNote, removeDoc, removeNote, saveDoc, saveNote } from "../lib/repo";
import { putFile } from "../lib/study";
import { restoreFromTrash } from "../lib/trash";
import { syncFirst } from "../lib/autoSync";
import { Forever, lossText } from "./Forever";
import { Recovery } from "./Recovery";
import { cleanup, click, render } from "./test-utils";

vi.mock("../lib/autoSync", () => ({ syncFirst: vi.fn(async () => {}) }));

let n = 0;
beforeEach(() => { setCurrentUser(`forever-ui-${Date.now()}-${n++}`); });
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;

describe("delete for good in Recovery", () => {
  it("says what goes", () => {
    expect(lossText({ names: ["On rest"], items: 1, highlights: 14, notes: 3, cards: 9, actions: 0 })).toBe("“On rest” with 14 highlights, 3 notes and 9 flashcards. On all your devices. This can’t be undone.");
    expect(lossText({ names: ["A note"], items: 0, highlights: 0, notes: 1, cards: 0, actions: 0 })).toBe("“A note”. On all your devices. This can’t be undone.");
    expect(lossText({ names: ["laconic"], items: 0, highlights: 0, words: 1, notes: 0, cards: 0, actions: 0 })).toBe("The saved word “laconic”. On all your devices. This can’t be undone.");
    expect(lossText({ names: ["On rest"], items: 1, highlights: 2, words: 1, notes: 0, cards: 0, actions: 0 })).toBe("“On rest” with 2 highlights and 1 saved word. On all your devices. This can’t be undone.");
    expect(lossText({ names: ["A", "B"], items: 1, highlights: 1, notes: 0, cards: 0, actions: 0 })).toBe("Everything in Trash: 1 item and 1 highlight. On all your devices. This can’t be undone.");
  });
  it("says which notes stay, and when another device has brought it all back", () => {
    expect(lossText({ names: ["On rest"], items: 1, highlights: 0, notes: 0, cards: 1, actions: 0, stays: 1 })).toBe("“On rest” with 1 flashcard. Your note on it stays in Notes. On all your devices. This can’t be undone.");
    expect(lossText({ names: [], items: 0, highlights: 0, notes: 0, cards: 0, actions: 0 })).toContain("brought back on another device");
  });
  it("brings in the other devices first, and says that a backup holds no files", async () => {
    const doc = await saveDoc({ kind: "pdf", title: "Scan", author: "", siteName: "", url: "", sourceKey: "s", html: "<p>w</p>", text: "w", words: 1, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "t" });
    await putFile({ docId: doc.id, name: "a.pdf", type: "application/pdf", blob: new Blob(["x"]) });
    await removeDoc(doc.id);
    // The other device had taken it out of the Trash.
    vi.mocked(syncFirst).mockImplementationOnce(async () => { await restoreFromTrash("docs", doc.id); });
    await render(<Forever targets={[{ table: "docs", id: doc.id }]} onClose={() => {}} />);
    await vi.waitFor(() => expect(document.querySelector("dialog")!.textContent).toContain("brought back on another device"));
    expect(button("Delete for good").disabled).toBe(true);
    cleanup();
    await removeDoc(doc.id);
    await render(<Forever targets={[{ table: "docs", id: doc.id }]} onClose={() => {}} />);
    await vi.waitFor(() => expect(document.body.textContent).toContain("A backup keeps your words, not files"));
    cleanup();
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
