// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAiUsageCache } from "../../lib/ai";
import { setCurrentUser } from "../../lib/db";
import { getSettings, listDocs, listNotes, setSettings, updateDoc } from "../../lib/repo";
import { listKept } from "../../lib/study";
import Explore from "../explore/Explore";
import { HomeChat } from "../HomeChat";
import { useRoute } from "../router";
import { byText, cleanup, click, flush, render, type } from "../test-utils";
import { forgetShown } from "./AskScreen";
import { fill } from "./library.fixture";

let ids: Map<string, string>, sent: { task: string; prompt: string; context: { text: string }[] }[], answer: () => Response;
const says = (text: string) => () => new Response(`data: ${JSON.stringify({ t: text })}\n\ndata: ${JSON.stringify({ done: true, model: "Stand-in", sources: [] })}\n\n`, { headers: { "content-type": "text/event-stream" } });

beforeEach(async () => {
  setCurrentUser(`ask-screen-${crypto.randomUUID()}`);
  localStorage.clear(); forgetShown(); resetAiUsageCache();
  sent = []; answer = says("Sleep strengthens memory [p1].");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/usage")) return Response.json({ day: "2026-01-01", available: true });
    if (init!.signal?.aborted) throw new DOMException("Aborted", "AbortError"); // as fetch does: a stopped question doesn't go
    sent.push(JSON.parse(String(init!.body)));
    return answer();
  }));
  ids = await fill();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); setCurrentUser(null); });

function Screen() {
  const route = useRoute();
  return route.name === "explore" ? <Explore route={route} /> : <p>{location.hash}</p>;
}
const until = <T,>(look: () => T): Promise<T> => vi.waitFor(async () => { await flush(1); return look(); }, { timeout: 5000 });
const open = async (hash: string) => { history.replaceState(null, "", hash); const el = await render(<Screen />); await until(() => expect(el.querySelector("h1")).not.toBeNull()); return el; };
const seen = (el: HTMLElement, selector: string, words: string) => until(() => { const it = byText(el, selector, words); expect(it, `${selector} with “${words}”`).not.toBeNull(); return it!; });
const field = (el: HTMLElement) => el.querySelector("textarea")!;

describe("asking the library", () => {
  it("fills the words in from a link, and asks only when told to", async () => {
    const el = await open("#/explore?ask=How+does+sleep+help+memory%3F");
    expect(field(el).value).toBe("How does sleep help memory?");
    expect(el.textContent).toContain("not your whole library");
    expect(sent).toHaveLength(0);
    await click(await seen(el, ".ask-do button", "Ask"));
    await seen(el, ".ask-from", "From ");
    expect(sent.map((s) => s.task)).toEqual(["library"]);
    expect(el.querySelector(".ask-result")!.textContent).toMatch(/\d short passages? from \d items? went to OpenAI, not your whole library/);
    await click(el.querySelector(".cite")!);
    expect(el.querySelector(".cite-from .cite-title")!.textContent).toBe("The evening brain");
    expect(el.querySelector(".cite-go")!.getAttribute("href")).toContain(`#/read/${ids.get("The evening brain")}?at=`);
  });
  it("keeps the answer, shows it again, and removes it with a way back", async () => {
    const el = await open("#/explore?ask=sleep+and+memory");
    await click(await seen(el, ".ask-do button", "Ask"));
    await until(async () => expect(el.querySelector(".ask-past")).not.toBeNull());
    expect(await listKept("", "library-ask")).toHaveLength(1);
    cleanup(); forgetShown();
    const again = await open("#/explore?ask=");
    await click(await seen(again, ".ask-old", "sleep and memory"));
    expect(again.querySelector(".rp-answer")!.textContent).toContain("Sleep strengthens memory");
    expect(sent).toHaveLength(1);
    await click(again.querySelector('[aria-label="Remove “sleep and memory”"]')!);
    await until(() => expect(again.querySelector(".ask-past")).toBeNull());
  });
  it("saves it as a note with the passages as quotes", async () => {
    const el = await open("#/explore?ask=sleep+and+memory");
    await click(await seen(el, ".ask-do button", "Ask"));
    await click(await seen(el, "button", "Save as a note"));
    const [note] = await until(async () => { const n = await listNotes(); expect(n).toHaveLength(1); return n; });
    expect(note.title).toBe("sleep and memory");
    expect(note.text).toContain("Sleep strengthens memory [1].");
    expect(note.text).toContain("Sleep sorts the day");
    expect(note.text).toContain("Written by AI");
  });
  it("gives the passages without AI, and sends nothing", async () => {
    await setSettings({ ai: { ...(await getSettings()).ai, enabled: false } });
    await updateDoc(ids.get("The evening brain")!, { noAi: true });
    const el = await open("#/explore?ask=sleep");
    await click(await seen(el, ".ask-do button", "Find the passages"));
    await seen(el, "h2", "Where you read about it");
    expect(el.querySelector(".ask-items")!.textContent).toContain("The evening brain");
    expect(sent).toHaveLength(0);
  });
  it("leaves out what is kept away, and says how much", async () => {
    await updateDoc(ids.get("The evening brain")!, { noAi: true });
    const el = await open("#/explore?ask=sleep");
    await click(await seen(el, ".ask-do button", "Ask"));
    await seen(el, ".ask-small", "1 item is kept away from AI and wasn’t used.");
    await seen(el, ".ask-from", "From "); // the request has gone and been answered: only then is there something to look into
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain("Sleep sorts the day");
  });
  it("sends nothing when the library has nothing about it", async () => {
    const el = await open("#/explore?ask=medieval+falconry+gloves+stone");
    await click(await seen(el, ".ask-do button", "Ask"));
    await seen(el, ".ask-result b", "Nothing in your library answers this.");
    expect(sent).toHaveLength(0);
  });
  it("looks for other words too when Deeper is chosen, and says which", async () => {
    await setSettings({ ai: { ...(await getSettings()).ai, model: "deeper" } });
    answer = () => (sent.length === 1 ? says("dozing, napping")() : says("Sleep helps [p1].")());
    const el = await open("#/explore?ask=sleep");
    await click(await seen(el, ".ask-do button", "Ask"));
    await seen(el, ".ask-small", "Also looked for: dozing, napping.");
    await seen(el, ".ask-from", "From "); // the answer has been asked for and has come
    expect(sent.map((s) => s.prompt)).toEqual(["Other words to look for: sleep", "sleep"]);
  });
  it("says what went wrong and still shows the passages", async () => {
    answer = () => Response.json({ error: "The day’s allowance is used up.", code: "limit" }, { status: 429 });
    const el = await open("#/explore?ask=sleep");
    await click(await seen(el, ".ask-do button", "Ask"));
    await seen(el, ".ai-problem", "You’ve reached today’s limit");
    expect(el.querySelector(".ask-items")).not.toBeNull();
  });
  it("can be stopped while the answer is on its way", async () => {
    let let_go = () => {};
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => String(url).endsWith("/usage") ? Promise.resolve(Response.json({ day: "d", available: true }))
      : new Promise<Response>((_ok, no) => { let_go = () => no(new DOMException("Aborted", "AbortError")); init!.signal!.addEventListener("abort", () => let_go()); })));
    const el = await open("#/explore?ask=sleep");
    await click(await seen(el, ".ask-do button", "Ask"));
    await seen(el, ".ai-wait", "not your whole library");
    await click(await seen(el, ".ai-wait button", "Stop"));
    expect(el.querySelector(".ai-wait")).toBeNull();
    expect(el.querySelector(".ai-problem")).toBeNull();
    expect(el.querySelector(".ask-items")).not.toBeNull();
  });
  it("is offered first when a question is typed in the search field", async () => {
    history.replaceState(null, "", "#/explore?q=how+does+sleep+help");
    const el = await render(<Screen />);
    const row = await seen(el, ".xp-results > :first-child", "Ask your library: how does sleep help");
    expect(row.getAttribute("href")).toBe("#/explore?ask=how+does+sleep+help");
    await type(el.querySelector<HTMLInputElement>(".xp-field input")!, "sleep");
    await until(() => expect(el.querySelector(".xp-ask")).toBeNull());
  });
});

describe("two items side by side", () => {
  it("picks the second, then answers with marks", async () => {
    const a = ids.get("The evening brain")!, b = ids.get("Night shifts")!;
    const el = await open(`#/explore?compare=${a}`);
    const select = await until(() => { const s = el.querySelector("select"); expect(s?.options.length).toBeGreaterThan(30); return s!; });
    expect(select.value).toBe("");
    await act(async () => { location.hash = `#/explore?compare=${a},${b}`; });
    await click(await seen(el, ".ask-do button", "Where do they agree and differ?"));
    await seen(el, ".ask-from", "From 2 items");
    expect(sent[0].prompt).toMatch(/^Compare the two items/);
    expect(sent[0].context[0].text).toContain("Night shifts");
    expect(sent[0].context[0].text).toContain("The evening brain");
  });
  it("sends nothing when one is kept away", async () => {
    const a = ids.get("The evening brain")!, b = ids.get("Night shifts")!;
    await updateDoc(b, { noAi: true });
    const el = await open(`#/explore?compare=${a},${b}`);
    await click(await seen(el, ".ask-do button", "See what they share"));
    await seen(el, ".ask-result", "Both use these words a lot");
    expect(sent).toHaveLength(0);
  });
});

describe("Home’s chat", () => {
  it("asks everything you’ve read, and shows where the answer is from", async () => {
    const el = await render(<HomeChat docs={await listDocs()} notes={[]} />);
    await click(el.querySelector(".hc-launch")!);
    await click(await seen(el, ".hc-intro button", "What have I read about…?"));
    expect(el.querySelector<HTMLSelectElement>(".hc-context select")!.value).toBe("library");
    expect(el.textContent).toContain("not your whole library");
    await type(el.querySelector<HTMLTextAreaElement>(".hc-compose textarea")!, "What have I read about sleep and memory?");
    await act(async () => { el.querySelector<HTMLFormElement>(".hc-compose")!.requestSubmit(); });
    await seen(el, ".hc-answer .ask-from", "From ");
    expect(el.querySelector(".hc-answer .rp-answer")!.textContent).toContain("Sleep strengthens memory");
    expect(sent.map((s) => s.task)).toEqual(["library"]);
  });
});
