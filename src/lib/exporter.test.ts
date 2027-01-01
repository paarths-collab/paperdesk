import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { db, setCurrentUser, type Revision } from "./db";
import {
  DEFAULT_SETTINGS, getDoc, getPosition, getSettings, listDocs, listHighlights, listWords, putHighlight, removeDoc, saveDoc, saveNote, setPosition, setSettings, takeLook, updateDoc, type NewDoc,
} from "./repo";
import { listHearts, setHeart } from "./hearts";
import { checkBackup, exportAll, exportCopy, exportFiles, exportNotesMarkdown, htmlToText, importAll, importPrototype, prototypeSettings } from "./exporter";

let n = 0;
beforeEach(() => setCurrentUser(`exp-${Date.now()}-${n++}`));

const newDoc = (over: Partial<NewDoc> = {}): NewDoc => ({
  kind: "article", title: "The Quiet Web", author: "Ada Lane", siteName: "Example", url: "https://example.com/quiet",
  sourceKey: "url:example.com/quiet", html: "<p>Small sounds matter.</p>", text: "Small sounds matter.", words: 3,
  leadImage: "", published: "", summary: "", genre: "Reading & Writing", tags: ["reading"], userSet: {}, previewOnly: false,
  extractor: "test", ...over,
});
const fileOf = (data: unknown, name = "backup.json") => new File([typeof data === "string" ? data : JSON.stringify(data)], name, { type: "application/json" });

describe("backup", () => {
  it("brings the hearts on Home back into another library", async () => {
    await setHeart("edition:alone", true);
    await setHeart("doc:a", true);
    await setHeart("doc:a", false);
    const json = JSON.parse(await (await exportAll()).text());
    setCurrentUser(`exp-hearts-${n++}`);
    await importAll(fileOf(json));
    expect(await listHearts()).toEqual(["edition:alone"]);
  });

  it("round-trips docs, highlights, positions and settings into another library", async () => {
    const a = await saveDoc(newDoc());
    const b = await saveDoc(newDoc({ title: "Second", sourceKey: "url:b", kind: "pdf" }));
    const gone = await saveDoc(newDoc({ title: "Gone", sourceKey: "url:gone" }));
    await updateDoc(a.id, { progress: 0.25, done: false });
    await putHighlight({ id: "h1", docId: a.id, color: "pink", note: "Lovely line", start: 0, end: 5, text: "Small", prefix: "", suffix: " sounds", section: "Intro", created: 11, updatedAt: 0, deleted: false });
    await putHighlight({ id: "h2", docId: b.id, color: "yellow", note: "", start: 2, end: 4, text: "co", prefix: "", suffix: "", created: 12, updatedAt: 0, deleted: false });
    await setPosition({ docId: a.id, offset: 9, snippet: "sounds matter", updatedAt: 0 });
    await setSettings({ mode: "dark", colors: ["coral", "lime"] });
    await removeDoc(gone.id);

    const blob = await exportAll();
    expect(blob.type).toBe("application/json");
    const json = JSON.parse(await blob.text());
    expect(json).toMatchObject({ app: "paperdesk", version: 1 });
    expect(json.exportedAt).toBeGreaterThan(0);
    expect(json.docs.filter((d: any) => !d.deleted).map((d: any) => d.title).sort()).toEqual(["Second", "The Quiet Web"]);
    expect(json.docs.find((d: any) => d.deleted)).toMatchObject({ title: "Gone", html: "<p>Small sounds matter.</p>" });

    const before = { docs: await listDocs(), hl: await listHighlights(a.id), pos: await getPosition(a.id), settings: await getSettings() };
    setCurrentUser(`exp-other-${n++}`);
    expect(await importAll(fileOf(json))).toEqual({ docs: 2, highlights: 2, notes: 0 });
    expect(await listDocs()).toEqual(before.docs);
    expect(await listHighlights(a.id)).toEqual(before.hl);
    expect(await getPosition(a.id)).toEqual(before.pos);
    expect(await getSettings()).toEqual(before.settings);
    expect((await db().outbox.toArray()).length).toBe(3 + 2 + 1 + 1); // queued for sync (the removed item too)
    expect(await getDoc(gone.id)).toBeUndefined();
    // Importing the same file again changes nothing.
    expect(await importAll(fileOf(json))).toEqual({ docs: 0, highlights: 0, notes: 0 });
  });

  it("carries saved words with their meaning into another library", async () => {
    const a = await saveDoc(newDoc());
    const lookup = { meaning: "Not loud.", sentence: "Small sounds matter." };
    await putHighlight({ id: "w1", docId: a.id, color: "yellow", note: "", start: 0, end: 5, text: "Small", prefix: "", suffix: " sounds", lookup, created: 11, updatedAt: 0, deleted: false });
    const before = await listWords(a.id);
    const json = JSON.parse(await (await exportAll()).text());
    setCurrentUser(`exp-words-${n++}`);
    expect(await importAll(fileOf(json))).toEqual({ docs: 1, highlights: 1, notes: 0 });
    expect(await listWords(a.id)).toEqual(before);
    expect(before[0].lookup).toEqual(lookup);
  });

  it("imports backups from before the Paperdesk rename without changing their checksum", async () => {
    const saved = await saveDoc(newDoc());
    const old = JSON.parse(await (await exportAll()).text());
    delete old.integrity;
    old.app = "reader";
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(old)));
    old.integrity = { algorithm: "SHA-256", checksum: Buffer.from(hash).toString("hex") };

    setCurrentUser(`legacy-import-${Date.now()}`);
    expect((await importAll(fileOf(old))).docs).toBe(1);
    expect((await getDoc(saved.id))?.title).toBe(saved.title);
    old.docs[0].title = "Modified";
    await expect(importAll(fileOf(old))).rejects.toThrow(/integrity check/);
  });

  it("merges: newer rows here are kept", async () => {
    const a = await saveDoc(newDoc());
    const json = JSON.parse(await (await exportAll()).text());
    await updateDoc(a.id, { title: "Renamed later" });
    expect(await importAll(fileOf(json))).toEqual({ docs: 0, highlights: 0, notes: 0 });
    expect((await getDoc(a.id))!.title).toBe("Renamed later");
  });

  it("refuses files that aren't backups", async () => {
    await expect(importAll(fileOf("not json"))).rejects.toThrow(/isn't a Paperdesk backup/);
    await expect(importAll(fileOf({ app: "other" }))).rejects.toThrow(/isn't a Paperdesk backup/);
    await expect(importAll(fileOf({ app: "reader", version: 2 }))).rejects.toThrow(/newer version/);
    await expect(importPrototype(fileOf({ app: "reader", version: 1 }))).rejects.toThrow(/prototype/);
  });

  it("writes every highlight and note as Markdown, grouped by article", async () => {
    const a = await saveDoc(newDoc({ title: "Essay One", author: "Mira Holt" }));
    const b = await saveDoc(newDoc({ title: "Essay Two", sourceKey: "url:2" }));
    await putHighlight({ id: "x1", docId: a.id, color: "yellow", note: "", start: 30, end: 40, text: "second passage", prefix: "", suffix: "", created: 1, updatedAt: 0, deleted: false });
    await putHighlight({ id: "x2", docId: a.id, color: "yellow", note: "My thought", start: 1, end: 9, text: "first line\nand more", prefix: "", suffix: "", section: "Part I", created: 2, updatedAt: 0, deleted: false });
    await putHighlight({ id: "x3", docId: b.id, color: "mint", note: "", start: 1, end: 2, text: "newest", prefix: "", suffix: "", created: 9, updatedAt: 0, deleted: false });
    await removeDoc(b.id);
    const md = await (await exportNotesMarkdown()).text();
    expect(md).toContain("# Highlights and notes");
    expect(md).toContain("Exported from Paperdesk");
    expect(md.indexOf("## Essay Two (removed from the library)")).toBeLessThan(md.indexOf("## Essay One"));
    expect(md).toContain("Mira Holt · Example · <https://example.com/quiet>");
    expect(md).toContain("> first line  \n> and more");
    expect(md).toContain("**Note:** My thought");
    expect(md).toContain("*Part I*");
    expect(md.indexOf("first line")).toBeLessThan(md.indexOf("second passage"));
    expect(md).not.toContain("**Meaning:**");
  });

  it("writes a saved word with its meaning", async () => {
    const a = await saveDoc(newDoc());
    await putHighlight({ id: "w1", docId: a.id, color: "yellow", note: "", start: 0, end: 5, text: "Small", prefix: "", suffix: "", lookup: { meaning: "Not loud.", sentence: "Small sounds matter." }, created: 1, updatedAt: 0, deleted: false });
    expect(await (await exportNotesMarkdown()).text()).toContain("> Small\n\n**Meaning:** Not loud.\n");
  });
});

// ── The prototype's export, as library.html's button writes it ──────────
const T0 = Date.UTC(2026, 9, 1);
const protoHtml = `<h2>One</h2><p>There is a small sound when a page turns &amp; it matters.</p><p>Second paragraph with <em>emphasis</em>.</p>`;
const prototypeExport = () => ({
  app: "reader-prototype",
  version: 1,
  exportedAt: T0 + 86_400_000,
  docs: [
    {
      id: "the-quiet-web-lmq3x0", kind: "article", title: "The Quiet Web", author: "Ada Lane", source: "Example Weekly", url: "https://www.example.com/quiet/?utm_source=x",
      pages: 0, image: "https://img.example.com/lead.jpg", html: protoHtml, words: 18, genre: "Reading & Writing", alsoFits: null, tags: ["reading", "page"],
      summary: "There is a small sound.", level: "Easy", sourceKey: "url:example.com/quiet", added: T0, userSet: { genre: true, tags: false },
    },
    {
      id: "deep-work-notes-lmq9zz", kind: "book", title: "Deep Work Notes", author: "", source: "deep-work.pdf", url: "", pages: 212, image: "",
      html: "<p>Chapter text.</p>", words: 3, genre: "Psychology & Mind", tags: [], summary: "", level: "Medium", sourceKey: "pdf:deep-work.pdf:123456", added: T0 + 1000,
    },
    { id: "sample-essay", kind: "article", title: "On Margins", author: "R. Writer", source: "Sample essay", url: "", pages: 0, image: "", html: "<p>Sample.</p>", words: 1, genre: "Reading & Writing", tags: [], summary: "Dek", level: "Easy", added: T0 - 86_400_000 },
  ],
  local: {
    "reader-proto:the-quiet-web-lmq3x0:hl": JSON.stringify([
      { id: "k1", color: "green", note: "", created: T0 + 500, start: 17, end: 28, text: "small sound", prefix: "One There is a ", suffix: " when a page", section: "One" },
      { id: "k2", color: "purple", note: "Why does it matter?", created: T0 + 600, start: 50, end: 60, text: "it matters", prefix: "turns & ", suffix: ".Second", section: "One" },
    ]),
    "reader-proto:the-quiet-web-lmq3x0:anchor": JSON.stringify({ o: 42, x: "turns & it matters.Second paragraph with", t: T0 + 700 }),
    "reader-proto:the-quiet-web-lmq3x0:progress": "0.35",
    "reader-proto:the-quiet-web-lmq3x0:done": "false",
    "reader-proto:the-quiet-web-lmq3x0:opened": String(T0 + 800),
    "reader-proto:the-quiet-web-lmq3x0:goal": JSON.stringify("Find the main claim"),
    "reader-proto:the-quiet-web-lmq3x0:pos:pocket": "1200",
    "reader-proto:deep-work-notes-lmq9zz:hl": "[]",
    "reader-proto:deep-work-notes-lmq9zz:done": "true",
    "reader-proto:deep-work-notes-lmq9zz:progress": "1",
    "reader-proto:sample-essay:hl": "not json",
    // Removed in the prototype, but its highlights were kept for when it's added again.
    "reader-proto:removed-sources": JSON.stringify({ "url:old.example.org/gone": "gone-article-kq1" }),
    "reader-proto:gone-article-kq1:hl": JSON.stringify([{ id: "k3", color: "blue", note: "Keep this", created: T0 - 5000, start: 3, end: 9, text: "faded", prefix: "", suffix: "" }]),
    "reader-proto:gone-article-kq1:anchor": JSON.stringify({ o: 10, x: "abc", t: T0 - 4000 }),
    "reader-proto:settings": JSON.stringify({ mode: "eyesafe", size: 21, leading: "loose", width: "narrow", justify: true }),
    "reader-proto:settings:pocket": JSON.stringify({ tones: { dark: "gray" }, font: "literata", dim: 0.2 }),
    "reader-proto:settings:studio": JSON.stringify({ tones: { eyesafe: "amber", light: "cream" }, font: "fraunces" }),
    "reader-proto:settings:app": JSON.stringify({ tones: { light: "white" } }),
    "reader-proto:hl-colors": JSON.stringify(["yellow", "coral", "cyan", "lime"]),
    "reader-proto:app:open-in": "c",
    "reader-proto:seeded": "1",
  },
});
// Stand-in for extract's sourceKeyForUrl.
const keyFor = (url: string) => "url:" + new URL(url).hostname.replace(/^www\./, "") + new URL(url).pathname.replace(/\/+$/, "");

describe("importPrototype", () => {
  it("maps the prototype's docs, highlights, place, reading state and settings", async () => {
    const res = await importPrototype(fileOf(prototypeExport(), "reader-prototype.json"), { sourceKeyForUrl: keyFor });
    expect(res).toEqual({ docs: 3, highlights: 3, notes: 0 });

    const docs = await listDocs();
    expect(docs.map((d) => d.id)).toEqual(["deep-work-notes-lmq9zz", "the-quiet-web-lmq3x0", "sample-essay"]);
    const q = (await getDoc("the-quiet-web-lmq3x0"))!;
    expect(q).toMatchObject({
      kind: "article", title: "The Quiet Web", author: "Ada Lane", siteName: "Example Weekly", url: "https://www.example.com/quiet/?utm_source=x",
      sourceKey: "url:example.com/quiet", leadImage: "https://img.example.com/lead.jpg", words: 18, genre: "Reading & Writing", tags: ["reading", "page"],
      summary: "There is a small sound.", userSet: { genre: true, tags: false }, addedAt: T0, openedAt: T0 + 800, progress: 0.35, done: false,
      extractor: "prototype", previewOnly: false, deleted: false, updatedAt: T0 + 86_400_000,
    });
    expect(q.html).toBe(protoHtml);
    expect((q as any).goal).toBe("Find the main claim");
    expect(q.text).toBe("One\n\nThere is a small sound when a page turns & it matters.\n\nSecond paragraph with emphasis.");
    const book = (await getDoc("deep-work-notes-lmq9zz"))!;
    expect(book).toMatchObject({ kind: "book", sourceKey: "pdf:deep-work.pdf:123456", done: true, progress: 1, siteName: "deep-work.pdf" });
    expect((await getDoc("sample-essay"))!.sourceKey).toBe("");

    const hls = await listHighlights("the-quiet-web-lmq3x0");
    expect(hls.map((h) => [h.id, h.color, h.note, h.start, h.end, h.section])).toEqual([
      ["k1", "mint", "", 17, 28, "One"],
      ["k2", "purple", "Why does it matter?", 50, 60, "One"],
    ]);
    expect(hls[0]).toMatchObject({ text: "small sound", prefix: "One There is a ", suffix: " when a page", created: T0 + 500, deleted: false });

    expect(await getPosition("the-quiet-web-lmq3x0")).toEqual({ docId: "the-quiet-web-lmq3x0", offset: 42, snippet: "turns & it matters.Second paragraph with", updatedAt: T0 + 700 });

    const s = await getSettings();
    expect(s).toMatchObject({ mode: "eyesafe", size: 21, leading: "loose", width: "narrow", justify: true, look: "auto", dim: 0.2, colors: ["yellow", "coral", "cyan", "lime"] });
    expect(s.tones).toEqual({
      pocket: { light: "white", dark: "gray", eyesafe: "amber" },
      studio: { light: "cream", dark: "night", eyesafe: "amber" },
      app: { light: "white", dark: "night", eyesafe: "amber" },
    });
    expect(s.font).toEqual({ pocket: "literata", studio: "fraunces" });
  });

  it("keeps a removed item's highlights, and they come back when the same link is added again", async () => {
    await importPrototype(fileOf(prototypeExport()), { sourceKeyForUrl: keyFor });
    expect(await getDoc("gone-article-kq1")).toBeUndefined();
    const placeholder = (await db().docs.get("gone-article-kq1"))!;
    expect(placeholder).toMatchObject({ deleted: true, sourceKey: "url:old.example.org/gone" });
    const back = await saveDoc(newDoc({ title: "Gone, back", url: "https://old.example.org/gone", sourceKey: keyFor("https://old.example.org/gone") }));
    expect(back.id).toBe("gone-article-kq1");
    const [h] = await listHighlights(back.id);
    expect(h).toMatchObject({ id: "k3", color: "blue", note: "Keep this" });
    expect(await getPosition(back.id)).toMatchObject({ offset: 10 });
    const md = await (await exportNotesMarkdown()).text();
    expect(md).toContain("Keep this");
  });

  it("imports again without duplicates, and newer edits here win", async () => {
    await importPrototype(fileOf(prototypeExport()), { sourceKeyForUrl: keyFor });
    await updateDoc("the-quiet-web-lmq3x0", { title: "Edited in the new app" });
    expect(await importPrototype(fileOf(prototypeExport()), { sourceKeyForUrl: keyFor })).toEqual({ docs: 0, highlights: 0, notes: 0 });
    expect((await getDoc("the-quiet-web-lmq3x0"))!.title).toBe("Edited in the new app");
    expect((await listDocs()).length).toBe(3);
  });

  it("uses extract's sourceKeyForUrl by default, so re-adding an imported link is caught as a duplicate", async () => {
    const { sourceKeyForUrl } = await import("./extract/index");
    await importPrototype(fileOf(prototypeExport()));
    const q = (await getDoc("the-quiet-web-lmq3x0"))!;
    expect(q.sourceKey).toBe(sourceKeyForUrl("https://www.example.com/quiet/?utm_source=x"));
    expect((await getDoc("deep-work-notes-lmq9zz"))!.sourceKey).toBe("pdf:deep-work.pdf:123456");
  });

  it("goes through importAll too, and keeps the prototype's keys without a key maker", async () => {
    const data = prototypeExport();
    await importPrototype(fileOf(data), { sourceKeyForUrl: () => { throw new Error("nope"); } });
    expect((await getDoc("the-quiet-web-lmq3x0"))!.sourceKey).toBe("url:example.com/quiet");
    setCurrentUser(`exp-other-${n++}`);
    expect(await importAll(fileOf(data))).toMatchObject({ docs: 3, highlights: 3 });
  });

  it("leaves settings alone when the prototype saved none, and falls back to the old app key", () => {
    expect(prototypeSettings(() => undefined, 1)).toBeNull();
    const old = prototypeSettings((k) => (k === "reader-proto:app:settings" ? { mode: "dark", size: 23, tones: { light: "cream" } } : undefined), 5)!;
    expect(old).toMatchObject({ mode: "dark", size: 23, updatedAt: 5 });
    expect(old.tones).toEqual(DEFAULT_SETTINGS.tones);
  });
});

describe("htmlToText", () => {
  it("strips tags and decodes entities without a DOM", () => {
    expect(htmlToText("<p>A &amp; B&nbsp;&#8212; <b>C</b></p><script>x()</script><p>D&#x27;s</p>")).toBe("A & B — C\n\nD's");
    expect(htmlToText("")).toBe("");
  });
});

const HOSTILE = '"><img src=x onerror=alert(1)>';
const hostileHl = (over: Record<string, unknown> = {}) => ({ id: "evil", docId: "d", color: HOSTILE, note: "", start: 0, end: 1, text: "x", prefix: "", suffix: "", created: 1, updatedAt: 5, deleted: false, ...over });

describe("hostile or odd backups", () => {
  it("only lets a known highlight colour through (backup and prototype imports, and putHighlight)", async () => {
    const a = await saveDoc(newDoc());
    const json = JSON.parse(await (await exportAll()).text());
    delete json.integrity;
    json.highlights = [hostileHl({ id: "evil1", docId: a.id }), hostileHl({ id: "evil2", docId: a.id, color: 42 }), hostileHl({ id: "old", docId: a.id, color: "green" })];
    await importAll(fileOf(json));
    const colors = Object.fromEntries((await listHighlights(a.id)).map((h) => [h.id, h.color]));
    expect(colors).toEqual({ evil1: "yellow", evil2: "yellow", old: "mint" });

    await putHighlight({ ...(hostileHl({ id: "evil3", docId: a.id }) as any) });
    expect((await db().highlights.get("evil3"))!.color).toBe("yellow");

    const proto = prototypeExport();
    (proto.local as any)["reader-proto:the-quiet-web-lmq3x0:hl"] = JSON.stringify([{ id: "p1", color: HOSTILE, text: "small", start: 1, end: 6 }]);
    await importPrototype(fileOf(proto), { sourceKeyForUrl: keyFor });
    expect((await db().highlights.get("p1"))!.color).toBe("yellow");
    expect([...(await db().highlights.toArray())].some((h) => h.color.includes("<"))).toBe(false);
  });

  it("clamps timestamps from the future to now, so a bad file can't win forever", async () => {
    const a = await saveDoc(newDoc());
    const json = JSON.parse(await (await exportAll()).text());
    delete json.integrity;
    const far = Date.now() + 10 * 365 * 86_400_000;
    json.docs = [{ ...json.docs[0], id: "future-doc", title: "From the future", updatedAt: far }];
    json.highlights = [hostileHl({ id: "future-hl", docId: a.id, color: "pink", updatedAt: far })];
    json.notes = [{ id: "future-note", title: "n", doc: { type: "doc" }, text: "n", updatedAt: far }];
    json.settings = { ...json.settings, updatedAt: far };
    const before = Date.now();
    await importAll(fileOf(json));
    const after = Date.now();
    for (const row of [await db().docs.get("future-doc"), await db().highlights.get("future-hl"), await db().notes.get("future-note"), await db().settings.get("me")]) {
      expect(row!.updatedAt).toBeGreaterThanOrEqual(before);
      expect(row!.updatedAt).toBeLessThanOrEqual(after);
    }
    // A real edit made now still beats it.
    const edited = await updateDoc("future-doc", { title: "Edited" });
    expect(edited.updatedAt).toBeGreaterThan(before);
    // A prototype export dated in the future is clamped too.
    const proto = prototypeExport(); (proto as any).exportedAt = far;
    await importPrototype(fileOf(proto), { sourceKeyForUrl: keyFor });
    expect((await db().docs.get("sample-essay"))!.updatedAt).toBeLessThanOrEqual(Date.now());
  });

  it("explains a null or non-object integrity section instead of skipping or crashing", async () => {
    await saveDoc(newDoc());
    const json = JSON.parse(await (await exportAll()).text());
    for (const bad of [null, "SHA-256", 7, [1], true]) {
      await expect(importAll(fileOf({ ...json, integrity: bad }))).rejects.toThrow(/integrity section is not valid/);
    }
    // No integrity at all (older backups) is still fine.
    delete json.integrity;
    await expect(importAll(fileOf(json))).resolves.toMatchObject({ docs: 0 });
  });

  it("keeps at most 25 imported revisions per item (the newest)", async () => {
    const json = JSON.parse(await (await exportAll()).text());
    delete json.integrity;
    json.revisions = Array.from({ length: 40 }, (_, i): Revision => ({ id: `rev-${i}`, table: "notes", rowId: "note-x", savedAt: 1000 + i, reason: "edit", row: { id: "note-x", title: "t", text: `v${i}` } }));
    json.revisions.push({ id: "rev-other", table: "notes", rowId: "other", savedAt: 1, reason: "edit", row: { id: "other" } }, { id: "far", table: "notes", rowId: "note-x", savedAt: Date.now() + 1e12, reason: "edit", row: { id: "note-x", text: "future" } });
    await importAll(fileOf(json));
    const kept = (await db().revisions.toArray()).filter((r) => r.rowId === "note-x");
    expect(kept.length).toBe(25);
    expect(kept.some((r) => r.id === "rev-0")).toBe(false);
    expect(kept.some((r) => r.id === "rev-39")).toBe(true);
    expect(Math.max(...kept.map((r) => r.savedAt))).toBeLessThanOrEqual(Date.now()); // the far-future one was clamped to now
    expect((await db().revisions.toArray()).some((r) => r.rowId === "other")).toBe(true);
  });
});

describe("safety snapshot before an import", () => {
  it("is taken by importAll and by importPrototype", async () => {
    await saveDoc(newDoc({ title: "Already here" }));
    expect(await db().snapshots.count()).toBe(0);
    await importAll(fileOf(JSON.parse(await (await exportAll()).text())));
    expect(await db().snapshots.count()).toBe(1);
    await saveDoc(newDoc({ title: "Changed again", sourceKey: "url:again" })); // a different library state needs its own snapshot
    await importPrototype(fileOf(prototypeExport()), { sourceKeyForUrl: keyFor });
    const snaps = await db().snapshots.orderBy("createdAt").toArray();
    expect(snaps.length).toBe(2);
    expect(JSON.parse(snaps[1].json).docs.map((d: any) => d.title)).toContain("Changed again"); // taken before the merge...
    expect(JSON.parse(snaps[1].json).docs.some((d: any) => d.id === "sample-essay")).toBe(false); // ...so without the imported items
  });

  it("does not block an import when no copy can be made (and says so)", async () => {
    const small = JSON.parse(await (await exportAll()).text());
    const full = vi.spyOn(db().snapshots, "put").mockRejectedValue(Object.assign(new Error("full"), { name: "QuotaExceededError" }));
    const incoming = { ...small, docs: [{ ...newDoc({ title: "Incoming", sourceKey: "url:in" }), id: "incoming", addedAt: 1, openedAt: 0, progress: 0, done: false, updatedAt: 5, deleted: false }] };
    delete incoming.integrity;
    const res = await importAll(fileOf(incoming));
    expect(res).toMatchObject({ docs: 1, warning: expect.stringMatching(/storage is full/) });
    expect((await getDoc("incoming"))?.title).toBe("Incoming");
    expect(await db().snapshots.count()).toBe(0);
    const proto = await importPrototype(fileOf(prototypeExport()), { sourceKeyForUrl: keyFor });
    expect(proto).toMatchObject({ docs: 3, warning: expect.stringMatching(/storage is full/) });
    full.mockRestore();
  });
});

describe("a backup brings the look back", () => {
  /** A file from a browser where the person had set up their look. */
  async function theirs() {
    await setSettings({ mode: "dark", size: 23, font: { pocket: "dyslexic", studio: "dyslexic" }, modes: { ...DEFAULT_SETTINGS.modes, guide: "sentence", bionic: true } });
    const file = fileOf(JSON.parse(await (await exportAll()).text()));
    setCurrentUser(`look-${Date.now()}-${n++}`);
    return file;
  }

  it("also after Skip setup, which stores only that the questions were seen", async () => {
    const file = await theirs();
    await setSettings({ setupAt: Date.now() });
    expect(await db().settings.get("me")).toBeUndefined();
    const r = await importAll(file);
    expect(r.look).toBeUndefined();
    expect(await getSettings()).toMatchObject({ mode: "dark", size: 23, font: { pocket: "dyslexic" }, modes: { guide: "sentence", bionic: true } });
  });

  it("keeps what was chosen here, takes the rest, and offers the other look", async () => {
    const file = await theirs();
    await setSettings({ size: 16, dim: 0.2 });
    const r = await importAll(file);
    expect(await getSettings()).toMatchObject({ size: 16, dim: 0.2, mode: "dark", modes: { guide: "sentence" } });
    expect(r.look).toBeDefined();
    await takeLook(r.look!);
    expect(await getSettings()).toMatchObject({ size: 23, mode: "dark" });
  });

  it("leaves the row's time alone when only a choice that goes with the library changed", async () => {
    await setSettings({ mode: "dark" });
    const before = (await db().settings.get("me"))!;
    await setSettings({ setupAt: 5 });
    expect(await db().settings.get("me")).toEqual(before);
    expect((await getSettings()).setupAt).toBe(5);
  });
});

describe("what an import says", () => {
  it("counts the items that lie in Trash here", async () => {
    const a = await saveDoc(newDoc());
    const file = fileOf(JSON.parse(await (await exportAll()).text()));
    await removeDoc(a.id);
    expect(await importAll(file)).toMatchObject({ docs: 0, inTrash: 1 });
  });

  it("counts the items whose larger pictures are only in an original file that isn't here", async () => {
    await saveDoc(newDoc({ html: '<p>x</p><img data-asset="a1" alt="A map">' }));
    const file = fileOf(JSON.parse(await (await exportAll()).text()));
    setCurrentUser(`pictures-${Date.now()}-${n++}`);
    expect(await importAll(file)).toMatchObject({ docs: 1, needFile: 1 });
  });
});

describe("a library too large for one file", () => {
  it("comes out in parts, and importing all the parts gives it back", async () => {
    const ids: string[] = [];
    for (const title of ["One", "Two", "Three"]) {
      const d = await saveDoc(newDoc({ title, sourceKey: `url:${title}`, text: `${title} ${"words ".repeat(1000)}` }));
      await putHighlight({ id: `h-${title}`, docId: d.id, color: "pink", note: title, start: 0, end: 3, text: title, prefix: "", suffix: "", created: 1, updatedAt: 0, deleted: false });
      ids.push(d.id);
    }
    await saveNote({ id: "note", title: "Loose", text: "Loose", doc: { type: "doc" } });
    expect((await exportFiles()).length).toBe(1);
    const parts = await exportFiles(12_000);
    expect(parts.length).toBeGreaterThan(1);
    setCurrentUser(`parts-${Date.now()}-${n++}`);
    for (const [i, part] of parts.entries()) {
      const data = JSON.parse(await part.text());
      // Each part is complete by itself: an item comes with what belongs to it.
      for (const d of data.docs) expect(data.highlights.map((h: any) => h.docId)).toContain(d.id);
      await importAll(new File([part], `part-${i}.json`));
    }
    expect((await listDocs()).map((d) => d.title).sort()).toEqual(["One", "Three", "Two"]);
    for (const id of ids) expect(await listHighlights(id)).toHaveLength(1);
    expect((await db().notes.get("note"))?.text).toBe("Loose");
  });
});

describe("a backup of many rows", () => {
  it("is made of a few pieces, not a Blob for every row, which stops the page in a large library", async () => {
    for (let i = 0; i < 300; i++) await putHighlight({ id: `h${i}`, docId: `d${i % 7}`, color: "pink", note: "é", start: 0, end: 3, text: "abc", prefix: "", suffix: "", created: 1, updatedAt: 0, deleted: false });
    // More than one piece holds, so that pieces have to be joined again.
    for (let i = 0; i < 3; i++) await saveNote({ id: `n${i}`, title: `n${i}`, text: "x".repeat(600_000), doc: { type: "doc" } });
    const Real = Blob;
    let made = 0;
    vi.stubGlobal("Blob", class extends Real { constructor(parts?: BlobPart[], options?: BlobPropertyBag) { super(parts, options); made++; } });
    const file = await exportAll();
    const copy = await exportCopy();
    vi.unstubAllGlobals();
    expect(made).toBeLessThan(10);
    for (const json of [await file.text(), copy.json]) {
      const data = JSON.parse(json);
      await checkBackup(data);
      expect([data.highlights.length, data.notes.length]).toEqual([300, 3]);
    }
    expect(copy.size).toBe(new Real([copy.json]).size);
  });
});

describe("fields of other versions", () => {
  it("keeps a field this version doesn't know through export and import", async () => {
    const a = await saveDoc(newDoc());
    await db().docs.update(a.id, { later: "field" } as never);
    await putHighlight({ id: "h1", docId: a.id, color: "pink", note: "", start: 0, end: 5, text: "Small", prefix: "", suffix: "", created: 11, updatedAt: 0, deleted: false, later: 2 } as never);
    const backup = await exportAll();
    setCurrentUser(`exp-later-${Date.now()}`);
    await importAll(new File([await backup.text()], "backup.json"));
    expect(await db().docs.get(a.id)).toMatchObject({ later: "field" });
    expect(await db().highlights.get("h1")).toMatchObject({ later: 2 });
  });

  it("leaves the lock and the tags when a newer row from an older version's backup says nothing of them", async () => {
    const a = await saveDoc(newDoc());
    await updateDoc(a.id, { noAi: true });
    await putHighlight({ id: "h1", docId: a.id, color: "pink", note: "", tags: ["exam"], start: 0, end: 5, text: "Small", prefix: "", suffix: "", created: 11, updatedAt: 0, deleted: false });
    const data = JSON.parse(await (await exportAll()).text());
    delete data.integrity;
    delete data.docs[0].noAi;
    delete data.highlights[0].tags;
    data.docs[0].updatedAt = Date.now();
    data.highlights[0].updatedAt = Date.now();
    await new Promise((r) => setTimeout(r, 2));
    await db().docs.update(a.id, { updatedAt: 1 });
    await db().highlights.update("h1", { updatedAt: 1 });
    await importAll(fileOf(data));
    expect((await db().docs.get(a.id))!.noAi).toBe(true);
    expect((await db().highlights.get("h1"))!.tags).toEqual(["exam"]);
  });
});
