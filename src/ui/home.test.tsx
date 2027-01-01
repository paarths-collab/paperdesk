// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import { getSettings, setSettings } from "../lib/repo";
import { Home } from "./Home";
import { SETTINGS, cleanup, click, makeDoc, makeNote, render, submit, type } from "./test-utils";

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("saves a private note with editable paragraphs and a title", async () => {
  const el = await render(<Home />);
  await click(el.querySelector(".compose-trigger"));
  expect(el.querySelector(".compose-bottom .primary:disabled")).toBeTruthy();
  await type(el.querySelector("textarea"), "Reading list\n\nNext week");
  await submit(el.querySelector(".compose-dialog form"));
  expect(deps.saveNote).toHaveBeenCalledWith(expect.objectContaining({
    title: "Reading list", text: "Reading list\n\nNext week",
    doc: { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Reading list" }] },
      { type: "paragraph" },
      { type: "paragraph", content: [{ type: "text", text: "Next week" }] },
    ] },
  }));
  expect(el.querySelector(".compose-dialog")).toBeNull();
});

it("keeps what was typed in the box until it is saved or cleared, also when the tab is ended", async () => {
  let el = await render(<Home />);
  const box = () => el.querySelector<HTMLTextAreaElement>(".compose-dialog textarea")!, open = () => click(el.querySelector(".compose-trigger"));
  const esc = () => act(async () => { el.querySelector(".compose-dialog")!.dispatchEvent(new Event("cancel", { cancelable: true })); });
  await open();
  await type(box(), "Half a thought");
  await esc();
  await open();
  expect(box().value).toBe("Half a thought");
  cleanup(); // the tab is ended: nothing is called
  el = await render(<Home />);
  await click(el.querySelector('[aria-label="Write a note"]'));
  expect(box().value).toMatch(/^Half a thought\n\n.+\n$/);
  await esc();
  await open();
  expect(box().value).toBe("Half a thought"); // the post's title alone was nothing of theirs
  await submit(el.querySelector(".compose-dialog form"));
  await open();
  expect(box().value).toBe("");
  await type(box(), "Never mind");
  await type(box(), "");
  await esc();
  await open();
  expect(box().value).toBe("");
});

it("previews a sample without writing, then saves it when asked", async () => {
  const el = await render(<Home />);
  await click(el.querySelector(".feed-open"));
  expect(el.querySelector("#preview-title")?.textContent).toBeTruthy();
  expect(deps.saveDoc).not.toHaveBeenCalled();
  await click(el.querySelector('[aria-label="Close preview"]'));
  await click(el.querySelector("button.feed-link"));
  expect(deps.saveDoc).toHaveBeenCalledTimes(1);
  expect(deps.saveDoc).toHaveBeenCalledWith(expect.objectContaining({sourceKey: expect.stringMatching(/^edition:/)}));
});

it("shows saved items and standalone notes, and remembers likes across visits", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ addedAt: 3 })]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote(), makeNote({ id: "attached", docId: "d1" })]);
  let el = await render(<Home />);
  expect(el.querySelectorAll(".feed-post")).toHaveLength(2);
  await click(el.querySelector('[aria-label="Like"]'));
  cleanup();
  el = await render(<Home />);
  const mode = el.querySelector("select")!;
  await act(async () => { mode.value = "Liked"; mode.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(el.querySelectorAll(".feed-post")).toHaveLength(1);
  expect(el.querySelector(".feed-open")?.textContent).toContain("A title");
  await click(el.querySelector('[aria-label="Like"]'));
  expect(el.querySelector(".feed-post")).toBeNull();
});

it("opens one chat card, keeps follow-ups when minimized and saves a reply as a note", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ text: "Unselected article" })]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ text: "Private note", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Private note" }] }] } })]);
  vi.mocked(deps.askAi).mockResolvedValue({ engine: "openai", modelName: "Test model", text: "An **answer**.", sources: [] });
  const el = await render(<Home />);
  const toggle = () => click(el.querySelector(".hc-launch"));
  expect(el.querySelector(".hc-card")).toBeNull();
  await toggle();
  expect(el.querySelectorAll(".hc-card textarea")).toHaveLength(1);
  expect(el.querySelector('[aria-label="Dictate question"]')).toBeTruthy();
  expect(deps.askAi).not.toHaveBeenCalled();
  await type(el.querySelector(".hc-card textarea"), "Reading tips?");
  await submit(el.querySelector(".hc-compose"));
  expect(deps.askAi).toHaveBeenCalledWith(expect.objectContaining({ prompt: "Reading tips?", context: [], history: [] }), expect.any(Function));
  expect(el.querySelector(".rp-answer b")?.textContent).toBe("answer");
  await toggle();
  expect(el.querySelector(".hc-card")).toBeNull();
  await toggle();
  await click(el.querySelector(".hc-actions button:last-child"));
  expect(deps.saveNote).toHaveBeenCalledWith(expect.objectContaining({ title: "Reading tips?", text: expect.stringMatching(/^An answer\.\nWritten by AI · Test model, /) }));
  await type(el.querySelector(".hc-card textarea"), "Why?");
  await submit(el.querySelector(".hc-compose"));
  expect(vi.mocked(deps.askAi).mock.calls[1][0].history).toEqual([
    { role: "user", text: "Reading tips?" }, { role: "assistant", text: "An **answer**." },
  ]);
  await click(el.querySelector('[aria-label="New chat"]'));
  expect(el.querySelector(".hc-turn")).toBeNull();
  await click(el.querySelector('[aria-label="Recent chats"]'));
  await click(el.querySelector(".hc-history button"));
  expect(el.querySelectorAll(".hc-turn")).toHaveLength(2);
});

it("sends only the selected reference and honors the model, effort and web controls", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ title: "Stars", html: "<p>A star</p>", text: "A star" })]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ text: "Private note", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Private note" }] }] } })]);
  vi.mocked(deps.askAi).mockResolvedValue({ engine: "openai", modelName: "Test model", text: "Answer", sources: [] });
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  const select = el.querySelector<HTMLSelectElement>(".hc-context select")!;
  await act(async () => { select.value = "doc:d1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await click(el.querySelector(".chat-model button"));
  await click(el.querySelectorAll(".chat-menu button")[1]);
  await click(el.querySelector(".chat-effort"));
  await click(el.querySelector('[aria-label="Search the web"]'));
  await click(el.querySelector(".hc-intro button"));
  await submit(el.querySelector(".hc-compose"));
  expect(vi.mocked(deps.askAi).mock.calls[0][0]).toMatchObject({
    task: "ask", model: "deeper", effort: "none", web: true, context: [{ label: "Article", title: "Stars", text: "A star" }],
  });
  await act(async () => { select.value = "note:n1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector(".hc-card textarea"), "What did I write?");
  await submit(el.querySelector(".hc-compose"));
  expect(vi.mocked(deps.askAi).mock.calls[1][0]).toMatchObject({ task: "ask-note", context: [{ label: "Note", text: "Private note" }] });
});

it("can't ask about an item that is kept away from the AI, nor about its notepad", async () => {
  const doc = makeDoc({ title: "Diary", text: "Private" });
  vi.mocked(deps.listDocs).mockResolvedValue([doc, makeDoc({ id: "d2", title: "Stars", noAi: true })]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ docId: "d2", title: "On stars" })]);
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  const option = (v: string) => el.querySelector<HTMLOptionElement>(`.hc-context option[value="${v}"]`)!;
  expect([option("doc:d1").disabled, option("doc:d2").disabled, option("note:n1").disabled]).toEqual([false, true, true]);
  expect(option("doc:d2").textContent).toBe("Stars (kept away from AI)");
  // Picked first and kept away afterwards: still nothing is sent.
  const select = el.querySelector<HTMLSelectElement>(".hc-context select")!;
  await act(async () => { option("doc:d2").disabled = false; select.value = "doc:d2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector(".hc-card textarea"), "What is it about?");
  await submit(el.querySelector(".hc-compose"));
  expect(el.querySelector(".hc-compose [role=alert]")!.textContent).toContain("You keep this item away from AI.");
  expect(deps.askAi).not.toHaveBeenCalled();
});

it("waits, with sync on, to hear from the other devices about an item that says nothing of the lock", async () => {
  localStorage.setItem("reader:sync-enabled", "1");
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ title: "Diary", text: "Private" }), makeDoc({ id: "d2", title: "Stars", noAi: false })]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ docId: "d1", title: "Its notepad" })]);
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  const option = (v: string) => el.querySelector<HTMLOptionElement>(`.hc-context option[value="${v}"]`)!;
  await vi.waitFor(() => expect(option("doc:d1").textContent).toBe("Diary (checking with your other devices)"));
  expect([option("doc:d1").disabled, option("doc:d2").disabled, option("note:n1").disabled]).toEqual([true, false, true]);
  const select = el.querySelector<HTMLSelectElement>(".hc-context select")!;
  await act(async () => { option("doc:d1").disabled = false; select.value = "doc:d1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector(".hc-card textarea"), "What is it about?");
  await submit(el.querySelector(".hc-compose"));
  expect(el.querySelector(".hc-compose [role=alert]")!.textContent).toContain("Checking with your other devices…");
  expect(deps.askAi).not.toHaveBeenCalled();
});

it("sends a question about an item once, however fast it is sent twice", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ title: "Stars", text: "A star" })]);
  vi.mocked(deps.askAi).mockResolvedValue({ engine: "openai", modelName: "Test model", text: "Answer", sources: [] });
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  const select = el.querySelector<HTMLSelectElement>(".hc-context select")!;
  await act(async () => { select.value = "doc:d1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector(".hc-card textarea"), "Why?");
  await act(async () => {
    const form = el.querySelector(".hc-compose")!;
    for (let i = 0; i < 2; i++) form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await vi.waitFor(() => expect(el.textContent).toContain("Answer"));
  expect(deps.askAi).toHaveBeenCalledTimes(1);
  expect(el.querySelectorAll(".hc-turn")).toHaveLength(1);
});

it.each([
  ["kept away from the AI", { noAi: true }],
  ["not yet heard about", {}],
])("sends a note without the quotes and the title from an item %s", async (_, lock) => {
  localStorage.setItem("reader:sync-enabled", "1");
  const said = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  const card = { type: "quoteCard", attrs: { docId: "d2", highlightId: "h", text: "PRIVATE DIAGNOSIS", note: "", title: "Clinic letter" } };
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d2", title: "Clinic letter", ...lock })]);
  // A note that starts with a quote is named after it.
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ title: "“PRIVATE DIAGNOSIS”", text: "“PRIVATE DIAGNOSIS”\n— Clinic letter\nMy thoughts", doc: { type: "doc", content: [card, said("My thoughts")] } })]);
  vi.mocked(deps.askAi).mockResolvedValue({ engine: "openai", modelName: "Test model", text: "Answer", sources: [] });
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  const select = el.querySelector<HTMLSelectElement>(".hc-context select")!;
  await act(async () => { select.value = "note:n1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector(".hc-card textarea"), "What did I write?");
  await submit(el.querySelector(".hc-compose"));
  await vi.waitFor(() => expect(deps.askAi).toHaveBeenCalled());
  expect(vi.mocked(deps.askAi).mock.calls[0][0]).toMatchObject({ context: [{ label: "Note", title: "My thoughts", text: "My thoughts" }] });
});

it.each([["in the library", false], ["in Trash", true]])("sends neither quote nor title of a kept-away item %s with a note made from its highlights", async (_, deleted) => {
  const line = (type: string, text: string) => ({ type, content: [{ type: "text", text }] });
  const card = { type: "quoteCard", attrs: { docId: "d2", highlightId: "h", text: "Zebrafish glimmer", note: "", title: "Lantern secrets" } };
  vi.mocked(deps.listDocs).mockResolvedValue(deleted ? [] : [makeDoc({ id: "d2", title: "Lantern secrets", noAi: true })]);
  vi.mocked(deps.docLocks).mockResolvedValue([{ id: "d2", noAi: true }]);
  vi.mocked(deps.docPlaces).mockResolvedValue([{ id: "d2", title: "Lantern secrets", noAi: true, folderId: "", tags: [], deleted }]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ title: "Notes on Lantern secrets", doc: { type: "doc", content: [line("heading", "Notes on Lantern secrets"), card, line("paragraph", "My thoughts")] } })]);
  vi.mocked(deps.askAi).mockResolvedValue({ engine: "openai", modelName: "Test model", text: "Answer", sources: [] });
  vi.mocked(deps.useAiSettings).mockReturnValue({ ...SETTINGS.ai, available: true });
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  const select = el.querySelector<HTMLSelectElement>(".hc-context select")!;
  await act(async () => { select.value = "note:n1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector(".hc-card textarea"), "What did I write?");
  await submit(el.querySelector(".hc-compose"));
  await vi.waitFor(() => expect(el.textContent).toContain("Answer"));
  expect(JSON.stringify(vi.mocked(deps.askAi).mock.calls[0][0])).not.toMatch(/Lantern|Zebrafish/);
  expect(el.querySelector(".hc-turn")!.textContent).toContain("What you keep away from AI was left out.");
  expect(el.querySelector(".hc-card")!.textContent).toContain("Your chat and this note are sent to OpenAI.");
});

it("has no microphone in the chat when AI is off", async () => {
  vi.mocked(deps.useAiSettings).mockReturnValue({ ...SETTINGS.ai, enabled: false, available: true });
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  expect(el.querySelector(".hc-compose [aria-label='Dictate question']")).toBeNull();
  expect(el.querySelector(".hc-compose [aria-label='Upload audio']")).toBeNull();
});

it("says, with AI off, that the New note microphone only records", async () => {
  const before = await getSettings();
  await setSettings({ ai: { ...before.ai, enabled: false } });
  const el = await render(<Home />);
  await click(el.querySelector(".compose-trigger"));
  const mic = el.querySelector<HTMLButtonElement>(".compose-bottom [aria-label^='Record only']")!;
  expect(mic.title).toBe("Record only. AI is off, so it isn’t turned into text");
  expect(el.querySelector(".compose-dialog")!.innerHTML).not.toContain("OpenAI");
  await setSettings({ ai: before.ai });
});

it("sends nothing of the notepad of an item that is kept away and in Trash", async () => {
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote({ docId: "gone" })]);
  vi.mocked(deps.docLocks).mockResolvedValue([{ id: "gone", noAi: true }]);
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  const select = el.querySelector<HTMLSelectElement>(".hc-context select")!;
  await act(async () => { select.value = "note:n1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector(".hc-card textarea"), "What did I write?");
  await submit(el.querySelector(".hc-compose"));
  expect(deps.askAi).not.toHaveBeenCalled();
  expect(el.querySelector(".hc-turn")).toBeNull();
});

it("stops a streaming reply and makes a failed question editable", async () => {
  vi.mocked(deps.askAi).mockImplementationOnce(async ({ signal }, onText) => {
    onText?.("Partial answer");
    return new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
  }).mockRejectedValueOnce(new Error("Connection lost"));
  const el = await render(<Home />);
  await click(el.querySelector(".hc-launch"));
  await type(el.querySelector(".hc-card textarea"), "Help?");
  await submit(el.querySelector(".hc-compose"));
  expect(el.querySelector(".rp-answer")?.textContent).toBe("Partial answer");
  await click(el.querySelector('[aria-label="Stop"]'));
  expect(el.querySelector(".hc-log")?.textContent).toContain("Stopped.");
  await click(el.querySelector(".hc-answer p button"));
  await submit(el.querySelector(".hc-compose"));
  expect(el.querySelector(".hc-log")?.textContent).toContain("Connection lost");
  expect(vi.mocked(deps.askAi).mock.calls[1][0].history).toEqual([]);
});

it("has one control for a post besides the heart, which on a phone stands beside it", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ addedAt: 3 })]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote()]);
  const controls = (el: Element, part: string) => [...el.querySelectorAll(`.feed-post ${part} :is(a, button)`)].map((b) => b.textContent || b.getAttribute("aria-label"));
  let el = await render(<Home />);
  expect(el.querySelectorAll(".feed-post .feed-link")).toHaveLength(2);
  expect(el.querySelector('[aria-label="View in library"]')).toBeNull();
  expect(controls(el, "header").sort()).toEqual(["Details", "Edit"]);
  cleanup();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(max-width: 639.98px)", addEventListener() {}, removeEventListener() {} }));
  el = await render(<Home />);
  expect(controls(el, "header")).toEqual([]);
  expect(controls(el, "footer").slice(0, 2)).toEqual(["Like", expect.stringMatching(/Details|Edit/)]);
  vi.unstubAllGlobals();
});

it("recommends only what isn't in the library, so nothing under way stands there a second time", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ title: "Half read", progress: 0.5, words: 2000 })]);
  const el = await render(<Home />);
  expect(el.querySelector(".feed-recs")!.textContent).not.toContain("Half read");
});
