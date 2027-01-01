// @vitest-environment jsdom
// The sheet on a real library: it says what there is, shows a preview, remembers the choice and saves.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentUser } from "../../lib/db";
import { putHighlight, saveDoc } from "../../lib/repo";
import { addTask } from "../../lib/study";
import { click, render } from "../test-utils";
import Sheet from "./Sheet";

const saved = vi.hoisted(() => [] as string[]);
vi.mock("../download", async (real) => ({ ...(await real<typeof import("../download")>()), downloadBlob: (_: Blob, name: string) => { saved.push(name); } }));

let n = 0;
beforeEach(() => { setCurrentUser(`sheet-${Date.now()}-${n++}`); localStorage.clear(); saved.length = 0; });
const press = async (el: HTMLElement, text: string) => click([...el.querySelectorAll("button")].find((b) => b.textContent === text)!);

describe("Take it with you", () => {
  it("previews, saves and remembers where to", async () => {
    const doc = await saveDoc({ kind: "article", title: "On rest", author: "", siteName: "", url: "", sourceKey: "", html: "<p>Rest well.</p>", text: "Rest well.", words: 2, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test" });
    await putHighlight({ id: "h", docId: doc.id, color: "yellow", note: "", start: 0, end: 4, text: "Rest", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });
    await addTask({ text: "Sleep early", docId: doc.id, remind: "21:00", repeat: "daily" });
    const el = await render(<Sheet scope={{ docId: doc.id }} onClose={() => {}} />);
    await vi.waitFor(() => expect(el.querySelector(".take-preview")?.textContent).toContain("On rest"));
    await press(el, "Readwise");
    await vi.waitFor(() => expect(el.textContent).toContain("1 highlight · paperdesk-readwise.csv"));
    await press(el, "Save file");
    await vi.waitFor(() => expect(saved).toEqual(["paperdesk-readwise.csv"]));
    await press(el, "Calendar");
    await vi.waitFor(() => expect(el.textContent).toContain("paperdesk-reminders.ics"));
    expect(el.textContent).toContain("A time to read");
    await press(el, "Anki");
    await vi.waitFor(() => expect(el.textContent).toContain("There is nothing of this kind to take."));
    expect(JSON.parse(localStorage.getItem("reader:take")!).target).toBe("anki");
  });
});

describe("what it opens on", () => {
  it("is a place that can take something, with the rest behind “More”", async () => {
    const doc = await saveDoc({ kind: "article", title: "Unmarked", author: "", siteName: "", url: "", sourceKey: "", html: "<p>Rest well.</p>", text: "Rest well.", words: 2, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test" });
    const el = await render(<Sheet scope={{ docId: doc.id }} onClose={() => {}} />);
    await vi.waitFor(() => expect(el.querySelector(".take-more")).toBeTruthy());
    await vi.waitFor(() => expect([...el.querySelectorAll("button")].find((b) => b.textContent === "Save file")?.disabled).toBe(false));
    expect(el.querySelector(".take-more summary")?.textContent).toBe("More");
    expect(el.textContent).not.toContain("There is nothing of this kind to take.");
  });
});
