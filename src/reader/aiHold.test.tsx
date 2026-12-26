// @vitest-environment jsdom
// With sync on, an item whose row says nothing of 'Kept away from AI' (the former version dropped it) isn't
// sent to the AI until everything has been read from the server once.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { aiHold } from "../lib/aiHold";
import { db, setCurrentUser } from "../lib/db";
import { writeOnce } from "../lib/once";
import { aboutNote, keptAway } from "../ui/NotesAiUi";
import { AskTab } from "./AskTab";
import { useAiHelp } from "./aiHelp";
import { DOC, showPart, type Shown } from "./test-reader";

let s: Shown | null = null;
beforeEach(() => setCurrentUser(`hold-${crypto.randomUUID()}`));
afterEach(async () => { await s?.close(); s = null; localStorage.clear(); });

const sync = () => localStorage.setItem("reader:sync-enabled", "1");
const readEverything = () => db().meta.put({ key: "sync:v1:cursor", value: { library: "l", after: 9, all: true } });
function Probe() {
  const ai = useAiHelp();
  return <p data-probe data-sent={ai.context().length}>{ai.why}</p>;
}
const probe = () => document.querySelector<HTMLElement>("[data-probe]")!;

it("holds such an item back until the other devices have been heard, and nothing changes without sync", async () => {
  await db().docs.put({ ...DOC });
  expect(await aiHold(DOC)).toBe("");
  sync();
  expect(await aiHold(DOC)).toBe("checking");
  expect(await aiHold({ ...DOC, noAi: false })).toBe("");
  await expect(writeOnce("explain", { docId: DOC.id, key: "k" }, { prompt: "p" })).rejects.toThrow("Checking with your other devices…");
  expect((await keptAway()).get(DOC.id)).toBe("Checking with your other devices…");
  // The reading brought the lock: the item as the screen has it still says nothing, the stored row does.
  await db().docs.put({ ...DOC, noAi: true });
  await readEverything();
  expect(await aiHold(DOC)).toBe("away");
  await db().docs.put({ ...DOC });
  expect(await aiHold(DOC)).toBe("");
  expect((await keptAway()).has(DOC.id)).toBe(false);
});

it("keeps an item's lock while it is in Trash, and takes no title for a note from its words", async () => {
  await db().docs.put({ ...DOC, noAi: true, deleted: true });
  expect((await keptAway()).has(DOC.id)).toBe(true);
  const card = { type: "quoteCard", attrs: { docId: DOC.id, highlightId: "h", text: "PRIVATE", note: "", title: "Letter" } };
  const note = { type: "doc", content: [card, { type: "paragraph", content: [{ type: "text", text: "Mine" }] }] };
  expect((await aboutNote("", "“PRIVATE”", note)).context).toEqual([{ label: "Note", title: "Mine", text: "Mine\n" }]);
});

it("sends no quote and no notepad of an item that hasn't reached this device yet, until all has been read", async () => {
  const card = { type: "quoteCard", attrs: { docId: "not-here", highlightId: "h", text: "PRIVATE", note: "", title: "Letter" } };
  const note = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Mine" }] }, card] };
  sync();
  expect(JSON.stringify(await aboutNote("", "Mine", note))).not.toMatch(/PRIVATE|Letter/);
  await expect(aboutNote("not-here", "Mine", note)).rejects.toThrow("Checking with your other devices…");
  await readEverything();
  expect(JSON.stringify(await aboutNote("", "Mine", note))).toContain("PRIVATE");
});

it("says so in the reader and sends nothing of the item, then lets go once all has been read", async () => {
  sync();
  await db().docs.put({ ...DOC });
  s = await showPart(<Probe />);
  await vi.waitFor(() => expect(probe().textContent).toBe("Checking with your other devices…"));
  expect(probe().dataset.sent).toBe("0");
  await readEverything();
  await vi.waitFor(() => expect(probe().textContent).not.toContain("Checking"));
  expect(probe().dataset.sent).not.toBe("0");
});

it("has no box to ask in while it checks", async () => {
  sync();
  await db().docs.put({ ...DOC });
  s = await showPart(<AskTab doc={DOC} articleText={() => "Words"} place={() => 0} passage={null} onClearPassage={() => {}} request={null} clip={async () => {}} toast={() => {}} clipText={() => ""} />);
  await vi.waitFor(() => expect(document.querySelector(".rp-ask")!.textContent).toContain("Checking with your other devices…"));
  expect(document.querySelector(".rp-composer")).toBeNull();
});
