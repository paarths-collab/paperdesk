// @vitest-environment jsdom
// What of an item kept away from AI could still reach it through things written about it: a saved answer, a link in a
// highlight's note. The AI's server is a stand-in; what would be sent to it is read from the request's body.
import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAiUsageCache } from "../../lib/ai";
import { rememberLink } from "../../lib/conceptStore";
import { setCurrentUser } from "../../lib/db";
import { getNote, listDocs, putHighlight, saveDoc, saveNote, updateDoc } from "../../lib/repo";
import { docToMarkdown, docToText, markdownToDoc, type PMNode } from "../../lib/notesMarkdown";
import { HomeChat } from "../HomeChat";
import { aboutNote } from "../NotesAiUi";
import { sendableNote } from "../notesAi";
import { byText, cleanup, click, flush, render, type } from "../test-utils";
import { newDoc } from "./library.fixture";
import { runAsk, type Asked } from "./run";
import { saveAsNote } from "./save";

const TITLE = "My diagnosis letter", SECRET = "Sleep apnoea was found in the patient after the test.";
let sent: string[], answer: () => Response;
const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const stream = (body: BodyInit) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const says = (text: string) => () => stream(line({ t: text }) + line({ done: true, model: "Stand-in", sources: [] }));

beforeEach(() => {
  setCurrentUser(`ask-privacy-${crypto.randomUUID()}`);
  localStorage.clear(); resetAiUsageCache();
  sent = []; answer = says("Sleep matters [p1].");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/usage")) return Response.json({ day: "2026-01-01", available: true });
    sent.push(String(init!.body));
    return answer();
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); setCurrentUser(null); });

const ask = (q: string, send: boolean) => runAsk({ q, send, signal: new AbortController().signal });
const open = () => saveDoc(newDoc("Sleeping well", ["Sleep sorts the day and strengthens memory."]));
const letter = (title = TITLE, more = {}) => saveDoc(newDoc(title, [SECRET], more));
/** Saves what was found as a note, then asks about that note and asks the library: everything that was sent. */
async function sentAbout(asked: Asked, before?: () => Promise<unknown>) {
  const id = await saveAsNote(asked);
  await before?.();
  const note = (await getNote(id))!;
  sent = [];
  const about = await aboutNote("", note.title, note.doc);
  await ask("What have I read about sleep?", true);
  return { note, about, body: JSON.stringify(about.context) + sent.join("") };
}

describe("a saved answer and an item kept away from AI", () => {
  it("sends neither the name nor the words of passages found without AI", async () => {
    await open(); await letter(TITLE, { noAi: true });
    const asked = await ask("sleep apnoea", false);
    expect(asked.finding.passages.some((p) => p.item === TITLE)).toBe(true);
    const { note, about, body } = await sentAbout(asked);
    expect(docToText(note.doc)).toContain(TITLE); // the person's own note still has it all
    expect(about.left).toBe(true);
    expect(body).not.toContain(TITLE);
    expect(body).not.toContain("apnoea+was");
    expect(body).not.toContain("apnoea was found");
    expect(body).toContain("Sleep sorts the day");
  });

  it("sends nothing of an item kept away after the answer was saved, however short its name", async () => {
    await open(); const d = await letter("Scan");
    answer = says("Sleep matters [p1][p2].");
    const asked = await ask("sleep apnoea", true);
    const { note, body } = await sentAbout(asked, () => updateDoc(d.id, { noAi: true }));
    expect(docToMarkdown(note.doc)).toContain("Scan");
    expect(body).not.toMatch(/Scan\b/);
    expect(body).not.toContain("apnoea+was");
    expect(body).not.toContain("apnoea was found");
  });

  it("keeps the number and name of each quote, also after the note was through Markdown", async () => {
    await open(); const d = await letter();
    const note = (await getNote(await saveAsNote(await ask("sleep apnoea", false))))!;
    const md = docToMarkdown(note.doc);
    expect(md).toContain(`[1\\] ${TITLE}`.replace("[1\\]", md.includes("\\[1\\]") ? "\\[1\\]" : "[1]"));
    await updateDoc(d.id, { noAi: true });
    const clean = sendableNote(markdownToDoc(md), note.title, { has: (id) => id === d.id, titles: [TITLE] });
    expect(docToMarkdown(clean.doc as PMNode)).not.toContain(TITLE);
    expect(docToMarkdown(clean.doc as PMNode)).not.toContain("apnoea+was");
  });

  it("leaves out a note's copy of a kept-away item's words that names it", async () => {
    await open(); const d = await letter();
    const card = { type: "quoteCard", attrs: { docId: "", highlightId: "", color: "yellow", text: `“Apnoea and sleep”\n— ${TITLE}`, note: "", title: "[1] Old note" } };
    const clean = sendableNote({ type: "doc", content: [card] }, "Copy", { has: (id) => id === d.id, titles: [TITLE] });
    expect(JSON.stringify(clean.doc)).not.toContain("Apnoea");
  });
});

/** A note of the person's own that quotes an item. */
const quoting = (docId: string, title: string) => {
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Thinking about sleep apnoea this week." }] }, { type: "quoteCard", attrs: { docId, highlightId: "", color: "yellow", text: SECRET, note: "", title } }] };
  return saveNote({ id: "own", title: "Jottings", doc, text: docToText(doc), docId: "", quotes: [] });
};
/** What goes along with a question about a note. */
const body = async (md: string) => JSON.stringify((await aboutNote("", "x", markdownToDoc(md))).context);

describe("a note and an item kept away from AI", () => {
  it.each(["kept away before", "kept away after"])("keeps the words quoted in the person's own note apart in a saved answer (%s)", async (when) => {
    const away = when === "kept away before";
    await open(); const d = await letter("Scan", away ? { noAi: true } : {});
    await quoting(d.id, "Scan");
    const asked = await ask("sleep apnoea", false);
    const { note, about, body: all } = await sentAbout(asked, async () => { if (!away) await updateDoc(d.id, { noAi: true }); });
    expect(docToText(note.doc)).toContain("apnoea was found"); // the saved note still has it all
    expect(JSON.stringify(about.context)).toContain("Thinking about sleep apnoea this week.");
    expect(all).not.toContain("apnoea was found");
  });

  it("does not send a quote card's source when it names a kept-away item", async () => {
    await open(); await letter(TITLE, { noAi: true });
    await saveNote({ id: "n2", title: `Notes on ${TITLE}`, doc: markdownToDoc("I worry about sleep apnoea now."), text: "I worry about sleep apnoea now.", docId: "", quotes: [] });
    const { about, body: all } = await sentAbout(await ask("sleep apnoea", false));
    expect(JSON.stringify(about.context)).toContain("I worry about sleep apnoea now.");
    expect(all).not.toContain(TITLE);
  });

  it("knows the old name of a renamed item from a card that names its section too", async () => {
    const a = await open();
    const d = await saveDoc({ ...newDoc("Letter, from the ward", [SECRET]), html: `<h2>Results</h2><p>${SECRET}</p>`, text: `Results\n${SECRET}` });
    answer = says("Both are about sleep [p1][p2]. Letter, from the ward speaks of a test.");
    const asked = await runAsk({ q: "", ids: [a.id, d.id], send: true, signal: new AbortController().signal });
    const note = (await getNote(await saveAsNote(asked)))!;
    expect(docToMarkdown(note.doc)).toContain("Letter, from the ward, Results");
    await updateDoc(d.id, { title: "Other", noAi: true });
    const about = await aboutNote("", note.title, note.doc);
    expect(JSON.stringify(about.context)).not.toContain("from the ward");
  });

  it("leaves out a line of a highlight's note that names a kept-away item in plain words", async () => {
    const a = await open(); await letter(TITLE, { noAi: true });
    await putHighlight({ id: "h1", created: 1, updatedAt: 1, deleted: false, docId: a.id, color: "yellow", start: 0, end: 25, text: "Sleep sorts the day", prefix: "", suffix: "", note: `Sleep: like “${TITLE}” says\nSleep early` });
    await ask("What have I read about sleep?", true);
    expect(sent.join("")).toContain("Sleep early");
    expect(sent.join("")).not.toContain(TITLE);
  });

  it.each([
    ["a block of code", `\`\`\`\nsee ${TITLE}\n\`\`\``],
    ["a fold's title", `<details>\n<summary>${TITLE}</summary>\n\nInside\n\n</details>`],
    ["a table and a check list", `| a | b |\n|---|---|\n| ${TITLE} | x |\n\n- [ ] read ${TITLE}`],
  ])("sends nothing of the name from %s", async (_what, md) => {
    await letter(TITLE, { noAi: true });
    expect(await body(`Kept line.\n\n${md}`)).toContain("Kept line.");
    expect(await body(md)).not.toContain(TITLE);
  });

  it("sends nothing of the name from the language a block of code says it is in", async () => {
    await letter(TITLE, { noAi: true });
    const block = { type: "codeBlock", attrs: { language: TITLE }, content: [{ type: "text", text: "x = 1" }] };
    const about = JSON.stringify((await aboutNote("", "x", { type: "doc", content: [block] })).context);
    expect(about).toContain("x = 1");
    expect(about).not.toContain(TITLE);
  });
});

describe("[[links]] written in highlight notes", () => {
  const mark = async (docId: string, note: string) => putHighlight({ id: "h1", created: 1, updatedAt: 1, deleted: false, docId, color: "yellow", start: 0, end: 25, text: "Sleep sorts the day", prefix: "", suffix: "", note });

  it("sends a link to a kept-away item without its name", async () => {
    const a = await open(); await letter(TITLE, { noAi: true });
    await mark(a.id, `Sleep: compare with [[${TITLE}]]`);
    await ask("What have I read about sleep?", true);
    expect(sent.join("")).toContain("compare with (a link)");
    expect(sent.join("")).not.toContain(TITLE);
  });

  it("also by the name it had when it was picked, and a link to its notepad", async () => {
    const a = await open(), d = await letter();
    await rememberLink({ kind: "item", id: d.id, name: TITLE }, "h1");
    const pad = await saveNote({ id: "pad1", title: "Ward jottings", doc: markdownToDoc("x"), text: "x", docId: d.id, quotes: [] });
    await mark(a.id, `Sleep: see [[${TITLE}]] and [[Ward jottings]]`);
    await updateDoc(d.id, { title: "Letter", noAi: true });
    expect(pad).toBeTruthy();
    await ask("What have I read about sleep?", true);
    expect(sent.join("")).toContain("see (a link) and (a link)");
  });

  it("and when the same name was picked for something else in another note", async () => {
    const a = await open(), d = await letter(), other = await saveDoc(newDoc("Bread", ["Flour and water."]));
    await rememberLink({ kind: "item", id: d.id, name: "Old name" }, "h1");
    await rememberLink({ kind: "item", id: other.id, name: "Old name" }, "h2");
    await mark(a.id, "Sleep: see [[Old name]]");
    await updateDoc(d.id, { noAi: true });
    await ask("What have I read about sleep?", true);
    expect(sent.join("")).toContain("see (a link)");
    expect(sent.join("")).not.toContain("Old name");
  });
});

const until = <T,>(look: () => T): Promise<T> => vi.waitFor(async () => { await flush(1); return look(); }, { timeout: 5000 });
async function inHome(question: string) {
  const el = await render(<HomeChat docs={await listDocs()} notes={[]} />);
  await click(el.querySelector(".hc-launch")!);
  await act(async () => { const s = el.querySelector<HTMLSelectElement>(".hc-context select")!; s.value = "library"; s.dispatchEvent(new Event("change", { bubbles: true })); });
  await type(el.querySelector<HTMLTextAreaElement>(".hc-compose textarea")!, question);
  await act(async () => { el.querySelector<HTMLFormElement>(".hc-compose")!.requestSubmit(); });
  return el;
}

describe("the library in Home’s chat", () => {
  /** An answer that has begun and never ends by itself. */
  const half = (fail?: (end: () => void) => void) => () => stream(new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(line({ t: "It makes a small area bright" })));
      fail?.(() => c.error(new Error("gone")));
    },
  }));
  for (const how of ["Stop", "failure"]) {
    it(`shows the passages and no half answer after ${how}`, async () => {
      await open();
      let end = () => {};
      let abort = () => {};
      answer = half((f) => { end = f; abort = f; });
      vi.mocked(fetch).mockImplementation(async (url, init) => {
        if (String(url).endsWith("/usage")) return Response.json({ day: "d", available: true });
        init!.signal!.addEventListener("abort", () => abort());
        return answer();
      });
      const el = await inHome("What have I read about sleep?");
      await until(() => expect(el.querySelector(".hc-answer .rp-answer")?.textContent).toContain("small area"));
      await act(async () => { if (how === "Stop") el.querySelector<HTMLButtonElement>('.hc-compose [aria-label^="Stop"]')!.click(); else end(); });
      await until(() => expect(el.querySelector(".hc-answer [role=status]")).not.toBeNull());
      expect(el.querySelector(".hc-answer")!.textContent).not.toContain("small area");
      expect(el.querySelector(".hc-answer")!.textContent).not.toContain("Written by AI");
      expect(el.querySelector(".hc-answer .ask-items")).not.toBeNull();
      expect(byText(el, ".hc-answer button", "Save as a note")).not.toBeNull();
    });
  }

  it("names the service the passages go to", async () => {
    const { forgetService } = await import("../../lib/service");
    vi.mocked(fetch).mockImplementation(async (url) => (String(url).endsWith("/usage") ? Response.json({ day: "d", available: true, service: { name: "Otherco", openAi: false } }) : says("x")()));
    await open();
    const el = await inHome("sleep");
    await until(() => expect(el.querySelector(".hc-compose small")!.textContent).toContain("sent to Otherco"));
    expect(el.querySelector(".hc-compose small")!.textContent).not.toContain("OpenAI");
    await until(() => expect(el.querySelector(".hc-answer .rp-answer")?.textContent).toContain("x")); // or the question would go out during the next test
    forgetService();
  });

  it("says a question names nothing to look for, not that the library has nothing", async () => {
    await open();
    const el = await inHome("What have I read?");
    await until(() => expect(el.querySelector(".hc-answer")!.textContent).toContain("Say what it should be about"));
    expect(el.textContent).not.toContain("Nothing in your library mentions this");
    expect(el.querySelector('.hc-answer a[href="#/map"]')).not.toBeNull();
    expect(sent).toHaveLength(0);
  });
});
