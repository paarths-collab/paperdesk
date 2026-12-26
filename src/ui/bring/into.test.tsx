// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { getSettings, saveDoc, setSettings, updateDoc } from "../../lib/repo";
import { putIntoBook } from "../../lib/bring/inbook";
import { planBooks, saveBooks } from "../../lib/bring/save";
import { detectAll } from "../../lib/bring/testing";
import { cleanup, flush, render } from "../test-utils";
import IntoBook from "./IntoBook";

beforeEach(() => setCurrentUser(`into-${crypto.randomUUID()}`));
afterEach(cleanup);

const WORDS = "Emma Woodhouse, handsome, clever, and rich, with a comfortable home.";
const bring = async () => (await saveBooks(await planBooks(detectAll("My Clippings.txt", `Emma (Austen, Jane)\n- Your Highlight on Location 10-11 | Added on Monday, March 5, 2024 2:12:00 PM\n\n${WORDS}\n==========\n`).books))).docIds[0];
const book = () => saveDoc({
  kind: "book", title: "Emma", author: "Jane Austen", siteName: "", url: "", sourceKey: "file:emma", words: 100, leadImage: "", published: "", summary: "", genre: "Fiction", tags: [], userSet: {}, previewOnly: false, extractor: "epub", html: `<p>${WORDS}</p>`, text: WORDS,
});
const ai = async (enabled: boolean) => { const s = await getSettings(); await setSettings({ ai: { ...s.ai, enabled } }); };
const LINE = "AI may then use them with the book.";
const shown = async (id: string) => {
  const page = await render(<IntoBook docId={id} />);
  for (let i = 0; i < 50 && !page.textContent; i++) await flush();
  return page;
};

it("says nothing of Trash, and offers nothing, when the book isn’t on this device", async () => {
  const id = await bring(), there = await book();
  await putIntoBook(id, there.id);
  await db().docs.delete(there.id);
  await book().then((b) => db().docs.update(b.id, { title: "Another" }));
  const page = await shown(id);
  expect(page.textContent).toBe("1 of your highlights is in a book that isn’t on this device.");
  expect(page.querySelector("button")).toBeNull();
});

it.each([
  ["says before the move that AI may then use them", true, true, false, true],
  ["says nothing with AI off", false, true, false, false],
  ["says nothing when the list isn’t kept away", true, false, false, false],
  ["says nothing when the book is kept away too", true, true, true, false],
])("%s", async (_, on, list, both, said) => {
  await ai(on);
  const id = await bring(), there = await book();
  if (list) await updateDoc(id, { noAi: true });
  if (both) await updateDoc(there.id, { noAi: true });
  const page = await shown(id);
  expect(page.textContent).toContain("Put the highlights into the book’s text");
  expect(page.textContent!.includes(LINE)).toBe(said);
});
