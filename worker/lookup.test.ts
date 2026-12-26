import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest, type Env } from "./index";
import { baseForms, plain, resetLookup, sensesOf, userAgent } from "./lookup";

// The shapes of Wikimedia's REST answers, written from their documentation (not recorded from the sites).
const RUN = { en: [{ partOfSpeech: "Verb", language: "English", definitions: [{ definition: "To move <a href=\"/wiki/quickly\">quickly</a> on foot.", parsedExamples: [{ example: "I <b>run</b> daily." }] }] }, { partOfSpeech: "Noun", language: "English", definitions: [{ definition: "An act of running &amp; so on.", examples: ["a morning run"] }] }] };
const RUNNING = { en: [{ partOfSpeech: "Verb", language: "English", definitions: [{ definition: "<span>present participle</span> and gerund of <a>run</a>" }] }] };
const PANI = { hi: [{ partOfSpeech: "Noun", language: "Hindi", definitions: [{ definition: "water" }] }] };
const ADA = { type: "standard", title: "Ada Lovelace", extract: "Ada Lovelace was an English mathematician.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Ada_Lovelace" } } };

let pages: Record<string, unknown>, calls: { url: string; headers: Record<string, string> }[];
beforeEach(() => {
  resetLookup();
  pages = {}; calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    const page = pages[decodeURIComponent(url.split("/").pop()!)];
    if (page instanceof Response) return page.clone();
    return page ? Response.json(page) : new Response("", { status: 404 });
  }));
});
afterEach(() => vi.unstubAllGlobals());
const ask = async (query: string, env: Env = {}) => {
  const res = await handleRequest(new Request(`http://localhost/api/lookup?${query}`), env);
  return { status: res.status, body: await res.json() as Record<string, any> };
};

describe("/api/lookup", () => {
  it("gives the senses as plain text, with where they are from", async () => {
    pages.run = RUN;
    const { body } = await ask("word=run&lang=en-GB");
    expect(body).toMatchObject({ found: true, source: "wiktionary", word: "run", url: "https://en.wiktionary.org/wiki/run" });
    expect(body.senses).toEqual([{ pos: "Verb", meaning: "To move quickly on foot.", example: "I run daily." }, { pos: "Noun", meaning: "An act of running & so on.", example: "a morning run" }]);
    expect(calls.map((c) => new URL(c.url).host)).toEqual(["en.wiktionary.org"]);
  });
  it("goes on to the base form, and to small letters", async () => {
    pages.running = RUNNING; pages.run = RUN;
    expect((await ask("word=Running")).body).toMatchObject({ word: "run", form: "“running” is the present participle and gerund of run" });
    resetLookup(); delete pages.running;
    expect((await ask("word=runs")).body).toMatchObject({ found: true, word: "run" });
  });
  it("falls back to the capital for a word asked in small letters", async () => {
    pages.Monday = { en: [{ partOfSpeech: "Proper noun", definitions: [{ definition: "The day after Sunday." }] }] };
    expect((await ask("word=monday")).body).toMatchObject({ found: true, word: "Monday" });
  });
  it("finds a Hindi word among the languages of its page", async () => {
    pages["पानी"] = PANI;
    expect((await ask(`word=${encodeURIComponent("पानी")}&lang=hi`)).body.senses).toEqual([{ pos: "Noun", meaning: "water" }]);
  });
  it("gives Wikipedia’s first sentences for a topic, but not a list of meanings", async () => {
    pages.Ada_Lovelace = ADA;
    expect((await ask("word=Ada%20Lovelace&what=topic")).body).toMatchObject({ source: "wikipedia", text: "Ada Lovelace was an English mathematician." });
    pages.Mercury = { ...ADA, type: "disambiguation" };
    expect((await ask("word=Mercury&what=topic")).body).toEqual({ found: false });
  });
  it("keeps an answer, asks only so often, and names itself", async () => {
    pages.run = RUN;
    await ask("word=run", { LOOKUP_CONTACT: "https://example.org/paperdesk\r\nx: y" });
    await ask("word=run");
    expect(calls).toHaveLength(1);
    expect(calls[0].headers["user-agent"]).toBe("Paperdesk/0.1 (reading app, word look-up; https://example.org/paperdeskx: y)");
    expect(userAgent({})).toBe("Paperdesk/0.1 (reading app, word look-up)");
    let last = 200;
    for (let i = 0; i < 30; i++) last = (await ask(`word=word${"a".repeat(i)}`)).status;
    expect(last).toBe(429);
  });
  it("refuses what isn’t a word, and never leaves the two sites", async () => {
    for (const q of ["", "word=", "word=123", "word=a%2F..%2Fb", `word=${"a".repeat(81)}`, "word=one+two+three+four+five+six+seven", "word=run&lang=en.evil.com", "word=run&what=page"]) expect((await ask(q)).status, q).toBe(400);
    expect(calls).toHaveLength(0);
    pages.run = new Response(null, { status: 302, headers: { location: "https://evil.example/run" } });
    expect((await ask("word=run")).status).toBe(502);
    expect(calls).toHaveLength(1);
  });
  it("says so when the sites don’t answer, and when there is no such word", async () => {
    pages.broken = new Response("no", { status: 500 });
    expect((await ask("word=broken")).status).toBe(502);
    expect((await ask("word=zzzz")).body).toEqual({ found: false });
  });
  it("is for signed-in people", async () => {
    expect((await ask("word=run", { READER_ACCESS_KEY: "k".repeat(43), REQUIRE_AUTH: "true" })).status).toBe(401);
  });
});

describe("the small helpers", () => {
  it("guesses base forms", () => {
    expect(baseForms("studies")).toContain("study");
    expect(baseForms("running")).toContain("run");
    expect(baseForms("stopped")).toContain("stop");
    expect(baseForms("making")).toContain("make");
    expect(baseForms("is")).toEqual([]);
  });
  it("turns HTML into words", () => {
    expect(plain("<style>x{}</style>a &lt;b&gt; &#2346; &bogus;")).toBe("a <b> प &bogus;");
    expect(sensesOf(null, "en")).toEqual([]);
    expect(sensesOf({ usages: [{ partOfSpeech: "Noun", definitions: [{ definition: "x" }] }] }, "en")).toHaveLength(1);
  });
});
