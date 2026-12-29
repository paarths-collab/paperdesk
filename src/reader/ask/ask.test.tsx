// @vitest-environment jsdom
// The Ask tab: answers that show their passages, long books, spoilers, kept chats, one's own questions and privacy.
// The AI's server is a stand-in; what would be sent to it is read from the request's body.
import "fake-indexeddb/auto";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../lib/db";
import { listChats, MAX_CHATS, removeChat, restoreChat, saveChat, trimmed, type Turn } from "../../lib/chats";
import { keep, listKept } from "../../lib/study";
import { retrieve } from "../../lib/retrieve";
import { DEFAULT_SETTINGS, setSettings } from "../../lib/repo";
import type { Settings } from "../../lib/types";
import { AskTab, type Passage } from "../AskTab";
import { useReader } from "../reader";
import { showPart, typeInto, type Shown, type ShowOptions } from "../test-reader";
import { BOOK, FACTS, TITLES } from "./book.fixture";
import { linesOf, materialFor, placeInPage } from "./material";
import { added, moved } from "./questions";
import { spokenAnswer } from "./aloud";
import { forgetAsk } from "./talk";

const server = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], answer: "Yes.", hang: false }));
vi.mock("../../lib/workspace", async (orig) => ({
  ...(await orig<object>()),
  apiFetch: vi.fn(async (path: string, init: RequestInit = {}) => {
    if (path !== "/api/ai") return new Response("{}", { status: 404 });
    server.sent.push(JSON.parse(init.body as string));
    const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
    // An answer that has begun and doesn't end until it is stopped.
    if (server.hang) return new Response(new ReadableStream({ start(c) {
      c.enqueue(new TextEncoder().encode(line({ t: "Half an ans" })));
      init.signal!.addEventListener("abort", () => c.error(new DOMException("stop", "AbortError")));
    } }), { headers: { "content-type": "text/event-stream" } });
    return new Response(line({ t: server.answer }) + line({ done: true, sources: [], model: "Test" }), { headers: { "content-type": "text/event-stream" } });
  }),
}));

// The database and the real engine are slow when the machine is busy.
vi.setConfig({ testTimeout: 30_000 });
let s: Shown | null = null, jumps = 0, clipped: string[] = [];
/** `clears`: a passage goes out of the box once it has been asked about, as in the reader. */
function Tab({ passage: first = null, clears }: { passage?: Passage | null; clears?: boolean }) {
  const r = useReader(), [passage, setPassage] = useState(first);
  return <AskTab doc={r.doc} articleText={() => r.api?.text() ?? ""} place={() => 0} passage={passage} onClearPassage={() => { if (clears) setPassage(null); }} request={null}
    clip={async (md) => { clipped.push(md); }} toast={(m) => r.toast(m)} onJump={() => jumps++} clipText={(x) => `${x.question}\n\n${x.answer}`} />;
}
let nth = 0;
/** The tab for an item of its own, so that no chat of one test is there in the next. */
async function open(o: ShowOptions & { passage?: Passage; clears?: boolean; share?: Settings["ai"]["share"] } = {}) {
  const share = o.share ?? "all";
  await setSettings({ ai: { ...DEFAULT_SETTINGS.ai, share } });
  s = await showPart(<Tab passage={o.passage ?? null} clears={o.clears} />, { ...o, doc: { id: `doc${++nth}`, ...o.doc }, settings: { ai: { ...DEFAULT_SETTINGS.ai, share }, ...o.settings } });
  await s.act(() => new Promise((ok) => setTimeout(ok, 30)));
  return s;
}
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const until = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await s!.act(() => new Promise((ok) => setTimeout(ok, 20))); expect(f()).toBe(true); };
async function send(words: string) {
  const n = server.sent.length;
  await s!.act(() => typeInto(q("#rp-ask-input"), words));
  await s!.act(() => q<HTMLFormElement>(".rp-composer")!.requestSubmit());
  await until(() => server.sent.length > n && !q(".rp-turn.is-asking"));
}
const chips = () => [...document.querySelectorAll(".rp-chip")].map((c) => c.textContent);
const sentText = (i = server.sent.length - 1) => JSON.stringify(server.sent[i]);
const material = (i = server.sent.length - 1) => (server.sent[i].context as { label: string; text: string }[]);

beforeEach(() => { server.sent = []; server.answer = "Yes."; server.hang = false; jumps = 0; clipped = []; });
afterEach(async () => { await s?.close(); s = null; forgetAsk(`doc${nth}`); });

describe("answers that show where they come from", () => {
  it("sends the article as numbered passages and opens the one a mark points to", async () => {
    await open();
    server.answer = "Attention is like a spotlight [p1]. Memory holds little [p1][p9].";
    await send("What is attention?");
    expect(material()[0].label).toBe("Article");
    expect(material()[0].text).toMatch(/^\[p1\]/);
    expect(material()[0].text).toContain("Attention works like a spotlight");
    const marks = () => [...document.querySelectorAll<HTMLButtonElement>(".cite")];
    expect(marks().map((m) => m.textContent)).toEqual(["1", "1"]); // the mark for a passage that wasn't sent is left out
    expect(q(".rp-answer")!.textContent).not.toContain("p9");
    await s!.act(() => marks()[0].click());
    expect(q(".cite-from mark")!.textContent).toContain("spotlight");
    const reveal = vi.spyOn(s!.api, "revealRange");
    await s!.press("Go there");
    const [a, b] = reveal.mock.calls[0];
    expect(s!.api.text().slice(a, b)).toContain("spotlight");
    expect(jumps).toBe(1);
  });

  it("copies and reads aloud without the marks, and clips them as numbered notes with a way back", async () => {
    await open();
    server.answer = "Attention is like a spotlight [p1].";
    await send("What is attention?");
    await s!.press("Clip to note");
    expect(clipped[0]).toContain("spotlight [1].");
    expect(clipped[0]).toMatch(/> \[1\] “.+” \[Go there\]\(#\/read\/doc\d+\?at=\d+&x=/);
    expect(spokenAnswer("**Yes** [p1].\n- [a link](https://x.example) [p2]")).toEqual(["Yes .", "a link"]);
  });

  it("finds a sentence on the page although its spaces differ", async () => {
    await open({ html: "<p>One   two\n three. Four five.</p>" });
    const at = placeInPage(s!.api, [0, s!.api.text().length, "One"], "One two three. Four five.", [0, 14]);
    expect(s!.api.text().slice(...at).replace(/\s+/g, " ")).toBe("One two three.");
  });
});

describe("long books", () => {
  it("finds the passage for most of fifteen questions among the first five", async () => {
    await open({ html: BOOK, doc: { kind: "article" } });
    const lines = linesOf(s!.api), titles = s!.api.sections().map((x) => ({ at: lines.line(x.start), text: x.title }));
    expect(lines.text.length).toBeGreaterThan(100_000);
    let hits = 0;
    for (const [fact, question] of FACTS) {
      const found = await retrieve(lines.text, question, { titles, max: 5 });
      if (found.some((p) => lines.text.slice(p.start, p.end).includes(fact))) hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(13);
    // The places keep their meaning on the page.
    const from = lines.text.indexOf(FACTS[2][0]);
    expect(s!.api.text().slice(lines.page(from), lines.page(from) + 20)).toBe(FACTS[2][0].slice(0, 20));
    expect(lines.line(lines.page(from))).toBe(from);
  });

  it("sends only passages that have to do with the question, with the opening of the section being read", async () => {
    await open({ html: BOOK });
    await send("Where is the brass key hidden?");
    const text = material()[0].text;
    expect(material()[0].label).toBe("Part of the article (only parts of it)");
    expect(text).toContain("inside the barometer");
    expect(text).toContain(`(${TITLES[0]})`);
    expect(text.length).toBeLessThan(56_000);
    expect(q(".rp-partial")!.textContent).toContain("only parts of it");
  });

  it("spreads over the whole for a summary, and uses summaries kept earlier first", async () => {
    await open({ html: BOOK });
    const lines = linesOf(s!.api), sections = s!.api.sections();
    const ask = { api: s!.api, lines, share: "all" as const, title: "B", question: "Summarise it so far", at: 0, sections };
    const spread = await materialFor(ask);
    expect(spread.partial).toBe(true);
    for (const t of TITLES) expect(spread.context[0].text).toContain(`(${t})`);
    const kept = { id: "x", docId: "d", kind: "digest", key: `0-abc#${sections[1].end}~The letter`, data: { summary: "The lamp goes dark.", points: [], terms: [], questions: [], actions: [] }, by: "Test", created: 1, updatedAt: 1, deleted: false };
    const withDigest = await materialFor({ ...ask, digests: [kept] });
    expect(withDigest.context[0]).toMatchObject({ label: "Short summaries of earlier parts, written by AI" });
    expect(withDigest.context[0].text).toContain("The lamp goes dark.");
    // A summary that reaches past what was read stays behind.
    expect((await materialFor({ ...ask, digests: [kept], upTo: sections[1].start })).context.map((c) => c.text).join()).not.toContain("The lamp goes dark");
  });

  it("finds Hindi passages", async () => {
    const hindi = `<p>${"आज मौसम अच्छा है और सब लोग बाज़ार गए। ".repeat(30)}</p>`.repeat(60) + "<p>दीये का तेल महीनों से पानी मिलाकर पतला किया गया था।</p>" + `<p>${"रात को सब चुप बैठे रहे। ".repeat(40)}</p>`.repeat(20);
    await open({ html: hindi, doc: { lang: "hi" } });
    await send("तेल में क्या मिलाया गया था?");
    expect(material()[0].text).toContain("पानी मिलाकर");
    expect(material()[0].text.length).toBeLessThan(56_000);
  });
});

describe("no spoilers", () => {
  const story = { html: "<h2>One</h2><p>Mara lit the lamp.</p><p>The boat came in.</p><h2>Two</h2><p>Anders had put it out.</p>", doc: { kind: "book" as const } };

  it("sends nothing past what was read, also in follow-ups and titles, and the choice is remembered", async () => {
    await open(story);
    const id = s!.r.doc.id, all = () => q('[role="switch"]')!;
    expect(all().getAttribute("aria-checked")).toBe("true");
    await s!.act(() => vi.spyOn(s!.api, "openedAt").mockReturnValue(s!.api.text().indexOf("Mara")));
    server.answer = "Not yet known [p1].";
    await send("Who put out the lamp?");
    expect(sentText()).toContain("Mara lit the lamp");
    expect(sentText()).not.toMatch(/Anders|boat came|Two/);
    expect(material()[0].label).toMatch(/^What has been read so far/);
    // Switched off, everything may go.
    await s!.act(() => all().click());
    server.answer = "Anders did.";
    await send("And now?");
    expect(sentText()).toContain("Anders had put it out");
    expect((await listKept(id, "chat")).map((k) => k.key)).toContain("spoilers");
    // Switched on again, the answer that knew more stays behind.
    await s!.act(() => all().click());
    await send("And then?");
    expect(sentText()).not.toContain("Anders");
    expect((server.sent.at(-1)!.history as unknown[]).length).toBe(2);
  });

  it("an article has no switch", async () => {
    await open();
    expect(q('[role="switch"]')).toBeNull();
  });
});

describe("privacy", () => {
  it("with only the selected words, nothing else of the item goes", async () => {
    await open({ share: "passage", passage: { text: "spotlight" } });
    await send("What is this?");
    expect(material()).toEqual([expect.objectContaining({ label: "Selected passage", text: "spotlight" })]);
    expect(sentText()).not.toContain("Working memory");
    expect(q(".cite")).toBeNull();
  });

  it.each(["all", "part"] as const)("after a passage, a question about the whole book or a place read on to isn’t tied to it (%s)", async (share) => {
    await open({ share, html: BOOK });
    const at = s!.api.text().indexOf("brass key");
    await s!.close(); forgetAsk(`doc${nth}`);
    await open({ share, html: BOOK, passage: { text: "brass key", start: at }, clears: true });
    const sent = () => material().map((c) => c.text).join("\n"), facts = () => FACTS.filter(([f]) => sent().includes(f)).length;
    await send("What does this mean?");
    expect(sent()).toContain(FACTS[2][0]);
    await send("What are the main ideas of this book?");
    if (share === "all") expect(facts()).toBeGreaterThan(2);
    else expect(sent()).toContain(FACTS[0][0]); // the part being read, at the start
    await send("Why?");
    if (share === "part") expect(sent()).not.toContain(FACTS[2][0]);
  });

  it.each([
    ["a little further on", 2_000, true], ["past what is sent after it", 3_200, false],
    ["a little back", -3_000, true], ["back past what is sent before it", -4_500, false],
  ])("with the part around, an earlier passage goes on only while they read inside its part: %s", async (_where, away, kept) => {
    // Every sentence its own, so a part can be told from any other.
    const html = Array.from({ length: 90 }, (_, p) => `<p>${Array.from({ length: 5 }, (_, i) => `Entry ${p * 5 + i} records what the clerk saw that day.`).join(" ")}</p>`).join("");
    await open({ share: "part", html });
    const at = s!.api.text().indexOf("Entry 225 ");
    await s!.close(); forgetAsk(`doc${nth}`);
    await open({ share: "part", html, passage: { text: "Entry 225", start: at }, clears: true });
    const place = vi.spyOn(s!.api, "openedAt").mockReturnValue(at);
    await send("What does this mean?");
    const first = material().at(-1)!.text;
    expect(first).toContain("Entry 225 ");
    place.mockReturnValue(at + away);
    await send("Why?");
    const reading = s!.api.text().slice(at + away).match(/Entry \d+ /)![0];
    expect(material().at(-1)!.text).toContain(reading);
    if (kept) expect(material().at(-1)!.text).toBe(first);
    else expect(material().at(-1)!.text).not.toBe(first);
  });

  it("with the part around, no passages from far away", async () => {
    await open({ share: "part", html: BOOK });
    await send("Where is the brass key hidden?");
    expect(material()[0].text).not.toContain("barometer");
    expect(material()[0].text.length).toBeLessThan(8_000);
  });
});

describe("good questions and one’s own", () => {
  it("offers questions made from the text, and asks about the section", async () => {
    await open();
    expect(chips()).toEqual(expect.arrayContaining(["Summarise this section", "What should I remember?", "Do you agree with this?"]));
    expect(chips().some((c) => /^What does “.+” mean here\?$/.test(c!))).toBe(true);
    await s!.press("Summarise this section");
    await until(() => server.sent.length === 1);
    expect(server.sent[0].prompt).toMatch(/^Summarise the section “.+” in a few short paragraphs\.\n\nAnswer in the language of the material\.$/);
  });

  it("saves a question as a button, at most twelve", async () => {
    await open();
    await send("Explain it with a cricket example");
    await s!.press("Save this question");
    await s!.press("Save");
    expect(s!.saved.at(-1)!.questions).toEqual([expect.objectContaining({ name: "Explain it with a cricket example", ask: "Explain it with a cricket example" })]);
    expect(s!.button("Save this question")).toBeNull();
    await s!.press("Your questions");
    await s!.act(() => [...document.querySelectorAll<HTMLButtonElement>(".rp-entry .rp-chip")].find((b) => b.textContent === "Explain it with a cricket example")!.click());
    await until(() => server.sent.length === 2);
    expect(server.sent[1].prompt).toBe("Explain it with a cricket example");
    let list = added([], "one", "", false);
    for (let i = 0; i < 20; i++) list = added(list, `q${i}`, "", true);
    expect(list).toHaveLength(12);
    expect(moved(list, list[1].id, -1)[0]).toBe(list[1]);
  });
});

describe("kept chats", () => {
  const turn = (id: string, over: Partial<Turn> = {}): Turn => ({ id, at: Number(id) || 1, question: `q${id}`, task: "ask", options: { model: "quick", effort: "auto" }, web: false, state: "done", text: "a", ...over });

  it("stay after closing, start anew, and can be deleted and brought back", async () => {
    await open();
    server.answer = "Because it wanders [p1].";
    await send("Why?");
    const id = s!.r.doc.id;
    await until(() => true);
    await s!.close(); forgetAsk(id);
    s = await showPart(<Tab />, { doc: { id } });
    await until(() => !!q(".rp-turn"));
    expect(q(".rp-turn .rp-q")!.textContent).toContain("Why?");
    expect(q(".cite")).not.toBeNull();
    const stored = (await listKept(id, "chat"))[0];
    expect(JSON.stringify(stored.data)).not.toContain("Attention works like a spotlight");
    await s.press("New chat");
    expect(q(".rp-turn")).toBeNull();
    await s.press("Delete the chat “Why?”");
    await until(() => !document.querySelector(".rp-chats"));
    await s.act(() => s!.toasts.at(-1)!.action!.run());
    await until(() => !!q(".rp-turn"));
  });

  /** Asks and leaves the answer half written. */
  async function half(words: string) {
    server.hang = true;
    await s!.act(() => typeInto(q("#rp-ask-input"), words));
    await s!.act(() => q<HTMLFormElement>(".rp-composer")!.requestSubmit());
    await until(() => !!q(".rp-turn.is-asking")?.textContent?.includes("Half an ans"));
    server.hang = false;
  }

  it("brings a chat deleted while answering back as stopped, not locked", async () => {
    await open();
    await send("Why?");
    await half("And how?");
    await s!.press("Delete the chat “Why?”");
    await until(() => !q(".rp-turn"));
    await s!.act(() => s!.toasts.at(-1)!.action!.run());
    await until(() => document.querySelectorAll(".rp-turn").length === 2);
    expect(q(".rp-turn.is-asking")).toBeNull();
    expect(q(".rp-turn.is-stopped")!.textContent).toContain("Half an ans");
    const [chat] = await listChats(s!.r.doc.id);
    expect(chat.turns.map((t) => t.state)).toEqual(["done", "stopped"]);
    await send("Again?");
  });

  it("never keeps or reads back a question as still on its way", async () => {
    const chat = { id: "c", at: 1, turns: [turn("1"), turn("2", { state: "asking" })] };
    await restoreChat("locked", chat);
    expect((await listChats("locked"))[0].turns.map((t) => t.state)).toEqual(["done", "stopped"]);
    await removeChat("locked", "c");
    // A row that was kept like that before.
    await keep("locked", "chat", "old", { turns: chat.turns });
    expect((await listChats("locked"))[0].turns.map((t) => t.state)).toEqual(["done", "stopped"]);
  });

  it("keeps the half answer when a new chat is started over it", async () => {
    await open();
    await half("Why?");
    await s!.press("New chat");
    expect(q(".rp-turn")).toBeNull();
    let chats = await listChats(s!.r.doc.id);
    await until(() => true);
    chats = await listChats(s!.r.doc.id);
    expect(chats.map((c) => c.turns.map((t) => [t.question, t.state, t.text]))).toEqual([[["Why?", "stopped", "Half an ans"]]]);
  });

  it("sends no earlier answer made from more than may be sent now", async () => {
    await open();
    server.answer = "Secretly, attention wanders.";
    await send("Why?");
    const id = s!.r.doc.id;
    await s!.close(); forgetAsk(id);
    const stricter = { ...DEFAULT_SETTINGS.ai, share: "passage" as const };
    await setSettings({ ai: stricter });
    s = await showPart(<Tab />, { doc: { id }, settings: { ai: stricter } });
    await until(() => !!q(".rp-turn"));
    server.sent = [];
    await s.act(() => typeInto(q("#rp-ask-input"), "And why?"));
    await s.act(() => q<HTMLFormElement>(".rp-composer")!.requestSubmit());
    await until(() => !!q(".rp-composer [role=alert]"));
    expect(q(".rp-composer [role=alert]")!.textContent).toContain("Select some words first");
    expect(server.sent).toHaveLength(0);
    // With words picked, only they go: not the older question or its answer.
    await s.close(); forgetAsk(id);
    s = await showPart(<Tab passage={{ text: "a spotlight", start: 0 }} />, { doc: { id }, settings: { ai: stricter } });
    await until(() => !!q(".rp-turn"));
    await send("And why?");
    expect(server.sent[0].history ?? []).toEqual([]);
    expect(sentText()).not.toContain("Secretly");
  });

  it("keeps only finished answers, within limits", async () => {
    expect(trimmed([turn("1"), turn("2", { state: "error" }), turn("3", { state: "asking" })]).map((t) => t.id)).toEqual(["1"]);
    const long = trimmed(Array.from({ length: 40 }, (_, i) => turn(String(i + 1), { text: "x".repeat(30_000) })));
    expect(JSON.stringify(long).length).toBeLessThan(175_000);
    expect(long.at(-1)!.id).toBe("40");
    for (let i = 1; i <= MAX_CHATS + 3; i++) await saveChat("many", `c${i}`, [turn(String(i))]);
    const chats = await listChats("many");
    expect(chats).toHaveLength(MAX_CHATS);
    expect(chats[0].id).toBe(`c${MAX_CHATS + 3}`);
    // What another device added is not lost.
    await saveChat("many", chats[0].id, [turn("99")]);
    expect((await listChats("many"))[0].turns.map((t) => t.id)).toEqual([String(MAX_CHATS + 3), "99"]);
    expect(await db().outbox.count()).toBeGreaterThan(0);
  });
});
