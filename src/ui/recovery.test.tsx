// @vitest-environment jsdom
// Recovery and the way back, on the real database: what a person sees after a clash between devices, and after
// removing something.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../lib/db";
import { importAll } from "../lib/exporter";
import { keepRevision } from "../lib/recovery";
import { getDoc, saveDoc, saveNote } from "../lib/repo";
import { addCard, removeCard } from "../lib/study";
import { Details } from "./Details";
import { Recovery } from "./Recovery";
import { removeItem } from "./removing";
import { parseHash } from "./router";
import { Toaster } from "./toast";
import { byText, cleanup, click, flush, render } from "./test-utils";

beforeEach(() => setCurrentUser(`recovery-ui-${crypto.randomUUID()}`));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const patiently = (f: () => void) => vi.waitFor(async () => { await flush(1); f(); }, { timeout: 5000 });
const article = () => saveDoc({ kind: "article", title: "The spotlight", author: "", siteName: "", url: "", sourceKey: "url:s", html: "<p>Attention</p>", text: "Attention", words: 1, leadImage: "", published: "", summary: "", genre: "Other", tags: [], userSet: {}, previewOnly: false, extractor: "test" });

describe("Recovery", () => {
  it("shows a clash with the lost remark on top, also after 60 newer note versions, and brings back just that", async () => {
    const h = { id: "h", docId: "d", color: "yellow", note: "My lost remark", start: 0, end: 3, text: "abc", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false };
    await db().transaction("rw", db().revisions, () => keepRevision(db(), "highlights", h, "sync-conflict"));
    await db().highlights.put({ ...h, color: "mint", note: "" });
    await db().revisions.bulkPut(Array.from({ length: 64 }, (_, i) => ({ id: `n${i}`, table: "notes" as const, rowId: `n${i % 4}`, savedAt: Date.now() + 1000 + i, reason: "edit" as const, row: { title: `Version ${i}`, text: "" } })));
    const el = await render(<Recovery />);
    await patiently(() => expect(el.querySelector("h2")!.textContent).toBe("Changed on two devices"));
    expect(el.textContent).toContain("My lost remark");
    await click(el.querySelector('[aria-label^="Bring back remark"]'));
    await patiently(() => expect(el.querySelector('[aria-label^="Bring back remark"]')).toBeNull());
    expect(await db().highlights.get("h")).toMatchObject({ note: "My lost remark", color: "mint" });
  });

  it("lets a clash be put away as it is now, with the version kept, and Undo asks about it again", async () => {
    const h = { id: "h", docId: "d", color: "yellow", note: "Left out", start: 0, end: 3, text: "abc", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false };
    await db().transaction("rw", db().revisions, () => keepRevision(db(), "highlights", h, "sync-conflict", ["note"]));
    await db().highlights.put({ ...h, color: "yellow", note: "" });
    const el = await render(<><Recovery /><Toaster /></>);
    await patiently(() => expect(el.textContent).toContain("Left out"));
    await click(byText(el, "button", "Keep it as it is now"));
    await patiently(() => expect(el.textContent).not.toContain("Changed on two devices"));
    expect((await db().highlights.get("h"))!.note).toBe("");
    expect(await db().revisions.count()).toBe(1);
    expect(el.querySelector(".toast")!.textContent).toContain("Kept as it is now");
    await click(byText(el, ".toast button", "Undo"));
    await patiently(() => expect(el.querySelector(".recovery-clash")?.textContent).toContain("Left out"));
  });

  it("shows the earlier versions a backup brought of a card, a task and a preset, gaps as blanks, and brings a card back", async () => {
    const card = { id: "c", kind: "cloze", docId: "", front: "A {{spotlight}} moves", back: "spotlight", created: 1, updatedAt: 1, deleted: false };
    const rows = [["cards", card], ["tasks", { id: "t", text: "Old task words", updatedAt: 1 }], ["presets", { id: "p", name: "Old preset", updatedAt: 1 }]] as const;
    const file = { app: "paperdesk", version: 1, exportedAt: 1, docs: [], highlights: [], positions: [], settings: null, cards: [{ ...card, front: "Now {{this}}", back: "this", updatedAt: 2 }],
      revisions: rows.map(([table, row], i) => ({ id: `r${i}`, table, rowId: row.id, savedAt: 1000 + i, reason: "restore", row })) };
    await importAll(new File([JSON.stringify(file)], "backup.json"));
    const el = await render(<Recovery />);
    await patiently(() => expect(el.textContent).toContain("Old preset"));
    expect(el.textContent).toContain("Old task words");
    expect(el.textContent).toContain("A _____ moves");
    expect(el.textContent).not.toContain("{{");
    const item = [...el.querySelectorAll("li")].find((li) => li.textContent!.includes("A _____ moves"))!;
    expect(item.querySelector(".recovery-preview")!.textContent).toBe("spotlight");
    await click(byText(item, "button", "Restore version"));
    await vi.waitFor(async () => expect((await db().cards.get("c"))!.front).toBe("A {{spotlight}} moves"), { timeout: 5000 });
  });

  it("has no part about two devices when nothing clashed, and lists a removed flashcard", async () => {
    await addCard({ id: "c", front: "What is attention?", back: "A spotlight" });
    await removeCard("c");
    const el = await render(<Recovery />);
    await patiently(() => expect(el.textContent).toContain("What is attention?"));
    expect(el.textContent).toContain("Flashcard");
    expect(el.textContent).not.toContain("Changed on two devices");
  });
});

describe("after removing an item", () => {
  it("Undo brings it back", async () => {
    const d = await article();
    const el = await render(<Toaster />);
    await removeItem(d.id);
    await flush();
    expect(await getDoc(d.id)).toBeUndefined();
    await click(byText(el, ".toast button", "Undo"));
    await patiently(() => expect(el.textContent).toContain("Back in your library"));
    expect(await getDoc(d.id)).toBeDefined();
  });

  it("its page offers to bring it back", async () => {
    const d = await article();
    await saveNote({ id: "other", title: "Other", text: "Other", doc: { type: "doc" } });
    await db().docs.update(d.id, { deleted: true });
    const el = await render(<Details route={parseHash(`#/item/${d.id}`)} />);
    await patiently(() => expect(el.textContent).toContain("It is in Trash"));
    await click(byText(el, "button", "Bring it back"));
    await patiently(() => expect(el.querySelector("h1")?.textContent).toBe("The spotlight"));
  });
});
