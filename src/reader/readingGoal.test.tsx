// @vitest-environment jsdom
// Both editors share a live document. Use real IndexedDB subscriptions to catch
// a header edit masking a later edit in the overview during the same visit.
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { db } from "../lib/db";
import { saveHermesMemory } from "../lib/hermesMemory";
import { getDoc } from "../lib/repo";
import { ReaderScreen } from "./ReaderScreen";
import { installDomStubs, installHighlightAPI, removeHighlightAPI, settle } from "./test-env";
import { DOC, SETTINGS, selectWords, typeInto } from "./test-reader";

const ask = vi.hoisted(() => vi.fn());
vi.mock("../lib/ai", async (real) => ({
  ...(await real<typeof import("../lib/ai")>()),
  useAiSettings: () => ({ enabled: true, available: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all" }),
  useAiUsage: () => null, askAi: ask,
}));

const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(name));
async function step(run: () => void) {
  await act(async () => { run(); });
  await act(async () => { await settle(); });
}
async function seen(check: () => void | Promise<void>) {
  for (let i = 0; ; i++) {
    try { await check(); return; } catch (e) { if (i > 60) throw e; }
    await act(async () => { await settle(); });
  }
}

it("uses the newest goal in the reader, Hermes, goal questions and the finish card without reopening", async () => {
  installDomStubs();
  installHighlightAPI();
  vi.stubGlobal("innerWidth", 1280);
  const first = "Focus while coding", next = "Prepare for a psychology exam", text = "Attention works like a spotlight.";
  localStorage.setItem("reader:goal:d1", "Legacy goal");
  history.replaceState(null, "", "#/read/d1");
  await db().docs.put({ ...DOC, html: `<p>${text}</p>`, text });
  await db().settings.put({ ...SETTINGS, key: "me", look: "studio" });
  await saveHermesMemory({ enabled: true });
  ask.mockResolvedValue({ text: "Yes.", sources: [], engine: "openai", modelName: "Test" });
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  try {
    await step(() => root.render(<ReaderScreen docId={DOC.id} />));
    await seen(() => expect(get(".goaltext")?.textContent).toBe("Legacy goal"));
    await step(() => get(".goalcard summary").click());
    await step(() => {
      const header = get(".goaltext");
      header.focus(); header.textContent = first; header.blur();
    });
    await seen(async () => { expect((await getDoc(DOC.id))?.goal).toBe(first); });
    if (!button("What is this about?")) await step(() => get(".r-toc").click());
    await step(() => button("What is this about?")!.click());
    expect((get("#dg-aim") as HTMLInputElement).value).toBe(first);
    await step(() => typeInto(get("#dg-aim"), next));
    await step(() => get(".dg-foot button").click());
    await seen(() => expect(get(".goaltext").textContent).toBe(next));
    expect((await getDoc(DOC.id))?.goal).toBe(next);
    await step(() => selectWords(host, text));
    await step(() => get('.kit-toolbar [data-act="hermes"]').click());
    expect(get(".hc-goal").textContent).toContain(next);
    await step(() => get(".rx-x").click());
    await step(() => button("Am I on track?")!.click());
    await seen(() => expect(ask.mock.calls[0]?.[0].prompt).toContain(next));
    await step(() => get(".goalcard .chip:last-child").click());
    await seen(() => expect(get(".fin q")?.textContent).toBe(next));
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
    removeHighlightAPI();
    vi.unstubAllGlobals();
    localStorage.clear();
  }
});

it("keeps the laptop guide beside the text and gives the research panel its space", async () => {
  installDomStubs();
  installHighlightAPI();
  vi.stubGlobal("innerWidth", 1280);
  history.replaceState(null, "", "#/read/laptop");
  await db().docs.put({ ...DOC, id: "laptop", goal: "Learn about attention" });
  await db().settings.put({ ...SETTINGS, key: "me", look: "studio" });
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  try {
    await step(() => root.render(<ReaderScreen docId="laptop" />));
    await seen(() => expect(get("aside.lg-desk")).toBeTruthy());
    expect(get(".lg-desk .lg-aim").textContent).toContain("Learn about attention");
    expect(get(".lg-desk").closest('[aria-modal="true"]')).toBeNull();
    await step(() => get(".lg-close").click());
    expect(get(".lg-desk")).toBeNull();
    expect(document.activeElement).toBe(get(".studio-guide"));
    await step(() => get(".studio-guide").click());
    expect(get(".lg-desk")).toBeTruthy();
    await step(() => get('.strip [title^="Side panel"]').click());
    expect(get(".lg-desk")).toBeNull();
    expect(get(".rp-host.is-open")).toBeTruthy();
    await step(() => get(".studio-guide").click());
    expect(get(".rp-host.is-open")).toBeNull();
    expect(get(".lg-desk")).toBeTruthy();
  } finally {
    await act(async () => { root.unmount(); });
    host.remove();
    removeHighlightAPI();
    vi.unstubAllGlobals();
    localStorage.clear();
  }
});
