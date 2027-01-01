// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import { happened, feedItems, takeSent, type Sent } from "./connect";
import { setCurrentUser } from "./db";
import type { Letter } from "./inbox";
import { listDocs, listFolders, listHighlights, putHighlight, updateDoc } from "./repo";
import { addTask } from "./study";

beforeEach(() => setCurrentUser(`connect-${crypto.randomUUID()}`));
const letter = (id: string, meta: Record<string, unknown> = {}): Letter => ({ id, kind: "in", door: "d", sender: "", received: 1, size: 1, meta: { from: "Shortcuts", ...meta } });
const take = (id: string, sent: Sent) => takeSent(letter(id), new TextEncoder().encode(JSON.stringify(sent)));
const page = "<html><head><title>Tides</title></head><body><article><h1>Tides</h1><p>" + "The sea rises and falls twice a day, pulled by the moon. ".repeat(20) + "</p></article></body></html>";

it("fetches a link the usual way, files and tags it, and counts it once", async () => {
  const fetch = vi.fn(async () => Response.json({ html: page, url: "https://a.example/tides" }));
  vi.stubGlobal("fetch", fetch);
  await take("aaaaaaaa1", { url: "https://a.example/tides?utm_source=x", tags: ["sea"], folder: "Later", quote: "pulled by the moon", note: "Why" });
  await take("aaaaaaaa2", { url: "https://a.example/tides" });
  const [doc, ...more] = await listDocs();
  expect(more).toEqual([]);
  expect([doc.id, doc.title, doc.folderId]).toEqual(["in-aaaaaaaa1", "Tides", (await listFolders())[0].id]);
  expect(doc.tags).toContain("sea");
  expect((await listHighlights(doc.id)).map((h) => [h.text, h.note])).toEqual([["pulled by the moon", "Why"]]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("waits when the server can't be reached, and keeps the link of a page that says no", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("down"); }));
  await expect(take("bbbbbbbb1", { url: "https://a.example/x" })).rejects.toThrow();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "No", code: "blocked" }, { status: 403 })));
  await take("bbbbbbbb1", { url: "https://a.example/x" });
  expect((await listDocs()).map((d) => [d.previewOnly, d.url])).toEqual([[true, "https://a.example/x"]]);
});

it("cleans HTML, reads Markdown and words, and files sent over", async () => {
  await take("cccccccc1", { title: "H", html: '<p onclick="x()">Hello<script>bad()</script></p>' });
  await take("cccccccc2", { title: "M", markdown: "# M\n\nSome **bold** words" });
  await take("cccccccc3", { quote: "Only a quote", note: "n" });
  await takeSent(letter("cccccccc4", { file: "note.md" }), new TextEncoder().encode("# From a file\n\nWords in a file."));
  const docs = (await listDocs()).sort((a, b) => a.id.localeCompare(b.id));
  expect(docs.map((d) => d.html)).toEqual(expect.arrayContaining([expect.stringContaining("<strong>bold</strong>")]));
  expect(docs[0].html).toBe("<p>Hello</p>");
  expect((await listHighlights("in-cccccccc3")).map((h) => h.text)).toEqual(["Only a quote"]);
  expect(docs).toHaveLength(4);
});

it("sends only the chosen highlights, and tells what happened since", async () => {
  await take("dddddddd1", { title: "A", text: "Alpha beta gamma delta." });
  const h = (id: string, color: string, tags: string[]) => putHighlight({ id, docId: "in-dddddddd1", color, note: "", start: 0, end: 5, text: "Alpha", prefix: "", suffix: "", tags, created: 0, updatedAt: 0, deleted: false });
  await h("h1", "yellow", ["x"]); await h("h2", "blue", []);
  const ids = async (by: "all" | "meaning" | "tag", value: string) => (await feedItems({ by, value })).map((i) => i.id).sort();
  expect([await ids("all", ""), await ids("meaning", "important"), await ids("tag", "x")]).toEqual([["h1", "h2"], ["h1"], ["h1"]]);
  await addTask({ text: "Do it", docId: "", highlightId: "" });
  const events = await happened(0);
  expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(["item.saved", "highlight.created", "task.created"]));
  expect(await happened(Date.now() + 1000, Date.now() + 1000)).toEqual([]);
});

it("sends nothing of an item kept away from AI, and no letter's own address", async () => {
  await take("eeeeeeee1", { title: "Private", text: "Alpha beta gamma delta." });
  await take("eeeeeeee2", { title: "News", text: "Epsilon zeta eta theta." });
  await updateDoc("in-eeeeeeee1", { noAi: true });
  await updateDoc("in-eeeeeeee2", { extractor: "mail", url: "https://news.example/view?e=WHO" });
  for (const n of [1, 2]) await putHighlight({ id: `h${n}`, docId: `in-eeeeeeee${n}`, color: "yellow", note: "mine", start: 0, end: 5, text: "Words", prefix: "", suffix: "", tags: [], created: 0, updatedAt: 0, deleted: false });
  await addTask({ id: "t1", text: "ring", docId: "in-eeeeeeee1" });
  const out = JSON.stringify([await feedItems({ by: "all", value: "" }), await happened(0)]);
  expect(out).toContain("News");
  expect(out).not.toMatch(/Private|in-eeeeeeee1|ring|WHO/);
});
