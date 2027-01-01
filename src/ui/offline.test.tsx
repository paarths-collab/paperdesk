// @vitest-environment jsdom
// Without a connection the app says so once, quietly, where it matters, and stops when the connection is back.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
vi.mock("../lib/syncEngine", () => ({ synchronize: vi.fn(async () => { throw new TypeError("Failed to fetch"); }) }));
vi.mock("../reader/reader", () => ({ useReader: () => ({ doc: { title: "A title", text: "Hello" }, api: null, settings: { ai: { enabled: true, share: "all" } } }) }));
import { OFFLINE_MESSAGE, resetAiUsageCache } from "../lib/ai";
import { setAutoSync, startAutoSync, syncNow } from "../lib/autoSync";
import { useAiHelp } from "../reader/aiHelp";
import { Add } from "./Add";
import { explainProblem } from "./AiTask";
import { HomeChat } from "./HomeChat";
import { parseHash } from "./router";
import { Settings } from "./Settings";
import { byText, cleanup, click, flush, render } from "./test-utils";
import { WorkspaceStatus } from "./WorkspaceStatus";

let online = true;
async function connect(on: boolean) {
  online = on;
  await act(async () => { window.dispatchEvent(new Event(on ? "online" : "offline")); });
  await flush();
}
beforeEach(() => { online = true; localStorage.clear(); vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online); });
afterEach(() => { cleanup(); setAutoSync(false); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("without a connection", () => {
  it("the library says that it is all here", async () => {
    const el = await render(<WorkspaceStatus />);
    expect(el.textContent).toBe("Saved in this browser · Set up sync");
    await connect(false);
    expect(el.textContent).toBe("Offline · Saved in this browser");
    await connect(true);
    expect(el.textContent).toBe("Saved in this browser · Set up sync");
  });

  it("sync waits and calls nothing wrong, and says so when it fails with one", async () => {
    startAutoSync();
    setAutoSync(true);
    const el = await render(<><Settings route={parseHash("#/settings?section=devices")} /><footer><WorkspaceStatus /></footer></>);
    const sync = () => el.querySelector('#devices [role="status"]')!.textContent, foot = () => el.querySelector("footer")!.textContent;
    await connect(false);
    await act(syncNow);
    expect([sync(), foot()]).toEqual(["Offline · Syncs when you’re connected", "Offline · Saved in this browser"]);
    expect(el.querySelector('#devices [role="alert"], #devices .err')).toBeNull();
    await connect(true);
    await act(syncNow);
    expect([sync(), foot()]).toEqual(["Waiting to retry", "Sync needs attention"]);
  });

  it("adding by link says what works now", async () => {
    const el = await render(<Add route={parseHash("#/add")} />);
    expect(el.textContent).not.toContain("offline");
    await connect(false);
    expect(el.textContent).toContain("You’re offline. A link can be opened when you’re connected; pasting and files work now.");
  });

  it("the chat says when AI works again", async () => {
    const el = await render(<HomeChat docs={[]} notes={[]} />);
    await click(el.querySelector("button"));
    expect(document.body.textContent).not.toContain(OFFLINE_MESSAGE);
    await connect(false);
    expect(document.body.textContent).toContain(OFFLINE_MESSAGE);
  });

  it("AI in the reader rests, and is ready as soon as there is a connection", async () => {
    resetAiUsageCache();
    const count = { used: 0, limit: 9 }, ask = vi.fn(async () => new Response(JSON.stringify({ day: "2026-12-25", available: true, quick: count, deeper: count, web: count })));
    vi.stubGlobal("fetch", ask);
    function Help() { const { ready, why } = useAiHelp(); return <p>{ready ? "ready" : why}</p>; }
    online = false;
    const el = await render(<Help />);
    expect(el.textContent).toBe(OFFLINE_MESSAGE);
    expect(ask).not.toHaveBeenCalled();
    await connect(true);
    expect(el.textContent).toBe("ready");
    await connect(false);
    expect(el.textContent).toBe(OFFLINE_MESSAGE);
  });

  it("an answer that didn't come is explained, not reported as a fault", async () => {
    const problem = { code: "network" as const, message: "Couldn't reach Paperdesk's server for AI." };
    expect(explainProblem(problem).title).not.toContain("offline");
    expect(explainProblem({ ...problem, message: `${problem.message} Check your internet connection and try again.` })).toMatchObject({ title: "Couldn’t reach Paperdesk’s server", detail: "Check your internet connection and try again." }); // not the same words twice
    expect(explainProblem({ code: "server", message: "The AI is busy." }).detail).toBe("The AI is busy.");
    online = false;
    expect(explainProblem(problem)).toEqual({ title: "You’re offline", detail: "AI works again when you’re connected.", retry: true });
    expect(explainProblem({ code: "limit", message: "" }).title).not.toContain("offline");
  });
});
