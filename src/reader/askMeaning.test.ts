// @vitest-environment jsdom
// The reader's Meaning button obeys what every other AI feature obeys. Read at the moment of sending, from the rows.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AiRequest } from "../lib/ai";

const ask = vi.hoisted(() => vi.fn());
vi.mock("../lib/ai", async (original) => ({ ...(await original<typeof import("../lib/ai")>()), askAi: ask }));

import { db, setCurrentUser } from "../lib/db";
import { saveDoc, setSettings, type NewDoc } from "../lib/repo";
import { askMeaning } from "./meaning";

const DOC: NewDoc = {
  kind: "article", title: "A Book", author: "", siteName: "", url: "https://example.com/a", sourceKey: "url:a", html: "<p>Criticism will only arouse resentment.</p>",
  text: "Criticism will only arouse resentment.", words: 5, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test",
};
const WORDS = { text: "arouse resentment", sentence: "Criticism will only arouse resentment.", paragraph: "He knew this. Criticism will only arouse resentment.", section: "Part One" };
let n = 0, id = "";
beforeEach(async () => {
  setCurrentUser(`meaning-${Date.now()}-${n++}`);
  ask.mockReset().mockResolvedValue({ text: "It makes people angry.", sources: [], engine: "openai", modelName: "Quick" });
  id = (await saveDoc(DOC)).id;
});
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
const nothingSent = async (code: string) => {
  expect(await askMeaning(id, WORDS)).toMatchObject({ ok: false, code });
  expect(ask).not.toHaveBeenCalled();
};

it("sends the words with what is around them when everything may be shared", async () => {
  expect(await askMeaning(id, WORDS)).toEqual({ ok: true, meaning: "It makes people angry." });
  expect((ask.mock.calls[0][0] as AiRequest).context!.map((c) => c.label)).toEqual(["Selected words", "Sentence", "Paragraph"]);
});

it("sends nothing while AI is switched off", async () => {
  await setSettings({ ai: { enabled: false } as never });
  await nothingSent("off");
});

it("sends nothing of an item kept away, however it got the lock (another tab, sync)", async () => {
  // Written straight into the row, as a sync or another tab does: this reader hasn't heard.
  await db().docs.update(id, { noAi: true });
  await nothingSent("away");
});

it("waits while sync hasn't yet said whether the item is kept away", async () => {
  localStorage.setItem("reader:sync-enabled", "1");
  // A row that says nothing of the lock, as the former version left them.
  await db().docs.update(id, { noAi: undefined });
  await nothingSent("away");
  await db().meta.put({ key: "sync:v1:cursor", value: { library: "l", after: 9, all: true } });
  expect(await askMeaning(id, WORDS)).toMatchObject({ ok: true });
});

it("sends only the selected words, under their heading, with “My selection”", async () => {
  await setSettings({ ai: { share: "passage" } as never });
  expect(await askMeaning(id, WORDS)).toMatchObject({ ok: true });
  const sent = ask.mock.calls[0][0] as AiRequest;
  expect(sent.context).toEqual([{ label: "Selected passage", title: "Part One", text: "arouse resentment" }]);
  expect(JSON.stringify(sent)).not.toMatch(/Criticism|He knew|A Book/);
});

it("sends nothing while offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  await nothingSent("network");
});

it("sends nothing for an item that is no longer there", async () => {
  await db().docs.delete(id);
  await nothingSent("server");
});

it("says a spent daily limit as the server gives it", async () => {
  const { AiError } = await import("../lib/ai");
  ask.mockRejectedValue(new AiError("limit", "You’ve reached today’s limit."));
  expect(await askMeaning(id, WORDS)).toMatchObject({ ok: false, code: "limit", retry: false });
});
