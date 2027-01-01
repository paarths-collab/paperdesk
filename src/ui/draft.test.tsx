// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import type { Imported } from "../lib/import";
import * as deps from "./deps";
import { DraftEditor } from "./DraftEditor";
import { draftOf } from "./draft-logic";
import { byText, cleanup, click, flush, imported, makeDoc, render, result, SETTINGS, type } from "./test-utils";

afterEach(() => { cleanup(); vi.resetAllMocks(); location.hash = ""; });

const file = new File([new Uint8Array(6_800_000)], "Emma.epub");
const draft = (over: Partial<Imported> = {}) => draftOf(imported(file, over), file);
const link = { result: result(), kind: "article" as const, sourceKey: "url:example.com/a", kick: "Article" };
const aiIs = (over: object = {}) => vi.mocked(deps.useAiSettings).mockReturnValue({ ...SETTINGS.ai, available: true, ...over });

describe("Something you may already have", () => {
  it("is said, with a way to open it, and never stands in the way", async () => {
    vi.mocked(deps.findDoubles).mockResolvedValue([{ doc: makeDoc({ id: "old", title: "Emma", progress: 0.4 }), why: "title" }]);
    const el = await render(<DraftEditor draft={draft()} />), note = el.querySelector<HTMLElement>(".double-note")!;
    expect(note.getAttribute("role")).toBe("status");
    expect(note.textContent).toContain("This looks like “Emma”, which you already have (40% read).");
    expect(byText(note, "a", "Open that one")!.getAttribute("href")).toBe("#/read/old");
    expect(deps.findDoubles).toHaveBeenCalledWith(expect.objectContaining({ title: "Emma", kind: "book", sourceKey: "file:Emma.epub" }), expect.any(AbortSignal));
    await click(byText(note, "button", "Add it anyway"));
    expect(deps.saveDoc).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe("#/?added=new1");
  });

  it("is looked for whatever way something comes in, and a failed look is no trouble", async () => {
    vi.mocked(deps.findDoubles).mockRejectedValue(new Error("no"));
    const el = await render(<DraftEditor draft={link} />);
    expect(deps.findDoubles).toHaveBeenCalledWith(expect.objectContaining({ sourceKey: "url:example.com/a" }), expect.any(AbortSignal));
    expect(el.querySelector(".double-note")!.textContent).toBe("");
    await click(byText(el, "button", "Save to library"));
    expect(deps.saveDoc).toHaveBeenCalled();
  });
});

describe("The original file", () => {
  const keeps = '[aria-label="Keep the original file on this device"]';

  it("is kept unless you say no, and its size is told", async () => {
    const el = await render(<DraftEditor draft={draft({ left: 20 })} />);
    expect(el.querySelector(".keep-file")!.textContent).toContain("Keep the original file on this device6.8 MB");
    expect(el.textContent).not.toContain("only in the original file");
    await click(el.querySelector(keeps));
    expect(el.textContent).toContain("20 pictures are only in the original file. Without it you see a short note in their place.");
    await click(byText(el, "button", "Save to library"));
    expect(deps.saveDoc).toHaveBeenCalled();
    expect(deps.putFile).not.toHaveBeenCalled();
  });

  it("says of a PDF what stays in it, and where to find it while it is kept", async () => {
    const pdf = new File([new Uint8Array(1000)], "tides.pdf");
    const el = await render(<DraftEditor draft={draftOf(imported(pdf, { result: result({ extractor: "pdf" }) }), pdf)} />);
    expect(el.textContent).toContain("Pictures and tables stay in the PDF. You can open it from “Original pages” in the reader’s ⋯ menu.");
    await click(el.querySelector(keeps));
    expect(el.textContent).toContain("Pictures and tables stay in the PDF.");
    expect(el.textContent).not.toContain("You can open it");
  });

  it("isn’t spoken of when there is nothing to keep", async () => {
    const el = await render(<><DraftEditor draft={draft({ keepOriginal: false })} /><DraftEditor draft={link} /></>);
    expect(el.querySelector(keeps)).toBeNull();
  });
});

describe("AI and your own files", () => {
  const button = (el: HTMLElement) => byText(el, "button", "Suggest these with AI");

  it("sends nothing of a file until you ask for it, also when new articles are sorted by AI", async () => {
    aiIs({ sort: true });
    vi.mocked(deps.classifyDoc).mockResolvedValue({ genre: "History", tags: ["regency"], summary: "AI summary.", level: "Hard", by: "ai" });
    const el = await render(<DraftEditor draft={draft({ result: result({ title: "Emma", text: "word ".repeat(50_000) }) })} />);
    expect(deps.classifyDoc).not.toHaveBeenCalled();
    expect(el.textContent).toContain("Sends the beginning to OpenAI for a genre, tags and a short summary.");
    await type(byText(el, ".side label", "Tags")!.querySelector("input"), "mine");
    await click(button(el));
    expect(vi.mocked(deps.classifyDoc).mock.calls.map(([d]) => d.text.length)).toEqual([60_000]);
    expect(el.textContent).toContain("AI suggests History");
    expect(byText(el, ".side label", "Summary")!.querySelector("textarea")!.value).toBe("AI summary.");
    expect(byText(el, ".side label", "Tags")!.querySelector("input")!.value).toBe("mine");
    expect(button(el)).toBeNull();
  });

  it("sends two pages when that is all you allow", async () => {
    aiIs({ share: "part" });
    const el = await render(<DraftEditor draft={draft({ result: result({ text: "word ".repeat(50_000) }) })} />);
    expect(el.textContent).toContain("Sends the first two pages to OpenAI");
    await click(button(el));
    expect(vi.mocked(deps.classifyDoc).mock.calls.map(([d]) => d.text.length)).toEqual([6_000]);
  });

  it("says when the AI couldn’t help, and lets you try again", async () => {
    aiIs();
    const el = await render(<DraftEditor draft={draft()} />);
    await click(button(el));
    expect(el.querySelector(".side .why")!.textContent).toBe("Sorted as Science. The AI couldn’t help just now.");
    expect(button(el)!.hasAttribute("disabled")).toBe(false);
  });

  it.each([["AI is off", { enabled: false }], ["there is no key", { available: false }], ["only what you select may be sent", { share: "passage" }]])("isn’t offered when %s", async (_why, over) => {
    aiIs(over);
    expect(button(await render(<DraftEditor draft={draft()} />))).toBeNull();
  });
});

it("shows the beginning of a long book only, and says so", async () => {
  const p = `<p>${"word ".repeat(200)}</p>`, el = await render(<DraftEditor draft={draft({ result: result({ html: p.repeat(200), lang: "en-GB" }) })} />);
  await flush();
  const words = el.querySelector<HTMLElement>(".preview .prose")!;
  expect(words.querySelectorAll("p").length).toBeLessThan(80);
  expect(words.lang).toBe("en-GB");
  expect(el.querySelector(".preview")!.textContent).toContain("This is the beginning. The whole text will be saved.");
  await click(byText(el, "button", "Save & read"));
  expect(vi.mocked(deps.saveDoc).mock.calls[0][0].html).toBe(p.repeat(200));
});

it("keeps who wrote the summary with what is saved", async () => {
  aiIs({ sort: true });
  vi.mocked(deps.classifyDoc).mockResolvedValue({ genre: "Science", tags: [], summary: "What the AI says.", level: "Easy", by: "ai" });
  const el = await render(<DraftEditor draft={{ ...link }} />);
  await flush();
  await click(byText(el, "button", "Save to library"));
  expect(vi.mocked(deps.saveDoc).mock.calls[0][0]).toMatchObject({ summary: "What the AI says.", aiSummary: "What the AI says." });
});
