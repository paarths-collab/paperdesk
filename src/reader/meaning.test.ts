import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AiRequest, AiResult } from "../lib/ai";

const ask = vi.hoisted(() => vi.fn());
vi.mock("../lib/ai", () => ({ askAi: ask }));

import { parseAiInput } from "../../worker/ai";
import { planFor } from "../../worker/models";
import { explainMeaning, MEANING_MAX_CHARS } from "./meaning";

const answer = (text: string, over: Partial<AiResult> = {}): AiResult => ({ text, sources: [], engine: "openai", modelName: "Quick", ...over });
const request = { text: "arouse resentment", sentence: "Criticism will only arouse resentment.", paragraph: "He knew this. Criticism will only arouse resentment. So he praised.", title: "A Book" };
const sent = () => ask.mock.calls[0][0] as AiRequest;

beforeEach(() => { ask.mockReset(); ask.mockResolvedValue(answer("  It makes people angry.\n")); });
afterEach(() => vi.useRealTimers());

it("asks the Quick model with no thinking and no web, and returns the tidy answer", async () => {
  expect(await explainMeaning(request)).toEqual({ ok: true, meaning: "It makes people angry." });
  expect(sent()).toMatchObject({ task: "ask", model: "quick", effort: "none", engine: "openai", web: false });
  // The words are quoted material, not part of the prompt.
  expect(sent().prompt).not.toContain("resentment");
  expect(sent().context).toEqual([
    { label: "Selected words", text: request.text },
    { label: "Sentence", text: request.sentence },
    { label: "Paragraph", title: "A Book", text: request.paragraph },
  ]);
  const { signal: _signal, ...body } = sent();
  const input = parseAiInput(body as unknown as Record<string, unknown>);
  expect(input.context.map((c) => c.label)).toEqual(["Selected words", "Sentence", "Paragraph"]);
  expect(planFor(input.task, input.model, input.effort, input.web)).toMatchObject({ effort: "none", usage: "quick", webSearches: 0 });
});

it("sends only the part of a long paragraph around the sentence that was selected from", async () => {
  // The same words appear earlier; the sentence decides which part is sent.
  const paragraph = "Others arouse resentment too. " + "a ".repeat(20_000) + request.sentence + " NEAR " + "b ".repeat(20_000);
  await explainMeaning({ ...request, paragraph });
  const part = sent().context![2].text;
  expect(part).toContain(request.sentence + " NEAR");
  expect(part.length).toBe(1500);
  ask.mockClear();
  await explainMeaning({ ...request, sentence: "", paragraph: "c ".repeat(5000) + "arouse resentment" });
  expect(sent().context![2].text).toMatch(/arouse resentment$/);
});

it("sends nothing for a long selection", async () => {
  const result = await explainMeaning({ ...request, text: "x".repeat(MEANING_MAX_CHARS + 1) });
  expect(result).toMatchObject({ ok: false, code: "too-long", retry: false, message: expect.stringContaining("Ask AI under More") });
  expect(ask).not.toHaveBeenCalled();
  expect((await explainMeaning({ ...request, text: "x".repeat(MEANING_MAX_CHARS) })).ok).toBe(true);
});

it("counts empty and cut-short answers as failures", async () => {
  ask.mockResolvedValueOnce(answer("  \n"));
  expect(await explainMeaning(request)).toMatchObject({ ok: false, code: "server", retry: true });
  ask.mockResolvedValueOnce(answer("It makes people", { incomplete: true }));
  expect(await explainMeaning(request)).toMatchObject({ ok: false, code: "server", retry: true });
});

it("gives up after 30 seconds, stops the request and reports a connection problem", async () => {
  vi.useFakeTimers();
  ask.mockReturnValue(new Promise(() => {}));
  const result = explainMeaning(request);
  await vi.advanceTimersByTimeAsync(29_999);
  expect(sent().signal!.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await result).toEqual({ ok: false, code: "network", message: "Couldn’t reach the AI. Check your connection and try again.", retry: true });
  expect(sent().signal!.aborted).toBe(true);
});

it("passes on why the AI said no, with its code", async () => {
  vi.useFakeTimers();
  ask.mockRejectedValueOnce({ code: "off" });
  expect(await explainMeaning(request)).toEqual({ ok: false, code: "off", message: "AI is switched off. You can turn it on in Settings.", retry: false });
  ask.mockRejectedValueOnce(Object.assign(new Error("You’ve used today’s Quick questions."), { code: "limit" }));
  expect(await explainMeaning(request)).toMatchObject({ code: "limit", message: "You’ve used today’s Quick questions.", retry: false });
  ask.mockRejectedValueOnce(new Error());
  expect(await explainMeaning(request)).toMatchObject({ code: "server", retry: true });
  expect(vi.getTimerCount()).toBe(0);
});
