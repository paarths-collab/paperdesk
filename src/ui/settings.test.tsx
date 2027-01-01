// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { act } from "react";
import * as deps from "./deps";
import { counted, Settings, SYNCED } from "./Settings";
import { SHARED } from "../lib/repo";
import { parseHash } from "./router";
import { KEYS } from "./prefs";
import { toggleColor } from "../lib/palette";
import { defaultPreferences } from "../lib/aiCatalog";
import { byText, cleanup, click, flush, makeDoc, render, SETTINGS, type as enter } from "./test-utils";
import { Toaster } from "./toast";
import { defaultLayouts } from "../reader/layouts";

beforeEach(() => {
  localStorage.clear();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks(); });

describe("Settings", () => {
  it("exports everything as a JSON download and remembers when", async () => {
    const clicks: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this); });
    const el = await render(<Settings route={parseHash("#/settings")} />);
    await click(byText(el, "button", "Export everything (JSON)"));
    expect(deps.exportFiles).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toMatch(/^paperdesk-backup-\d{4}-\d\d-\d\d\.json$/);
    expect(Number(localStorage.getItem(KEYS.lastExport))).toBeGreaterThan(0);
    expect(el.textContent).toContain("Last full backup: just now");

    await click(byText(el, "button", "Export notes (Markdown)"));
    expect(deps.exportNotesMarkdown).toHaveBeenCalledTimes(1);
    expect(clicks[1].download).toMatch(/^paperdesk-notes-.*\.md$/);
  });

  it("imports a backup, of this app or of the first prototype, with one button", async () => {
    const el = await render(<Settings route={parseHash("#/settings")} />);
    const inputs = el.querySelectorAll<HTMLInputElement>('input[type="file"]');
    expect(inputs).toHaveLength(1);
    const file = new File(["{}"], "b.json", { type: "application/json" });
    Object.defineProperty(inputs[0], "files", { value: [file], configurable: true });
    await act(async () => { inputs[0].dispatchEvent(new Event("change", { bubbles: true })); });
    expect(deps.importAll).toHaveBeenCalledWith(file); // which looks into the file for what it is (exporter.test.ts)
  });

  it("says which files aren’t in the backup, only when there are some", async () => {
    const el = await render(<Settings route={parseHash("#/settings?section=backup")} />);
    expect(el.textContent).not.toContain("Keep your own copies");
    cleanup();
    vi.mocked(deps.filesSize).mockResolvedValue({ files: 3, bytes: 12 * 1024 * 1024 });
    const full = await render(<Settings route={parseHash("#/settings?section=backup")} />);
    expect(full.textContent).toContain("3 original files (12 MB) aren’t in it. Keep your own copies: larger pictures come from them.");
  });

  it("offers the look from the backup when it differs from one chosen here", async () => {
    const look = { ...SETTINGS, size: 23 };
    vi.mocked(deps.importAll).mockResolvedValue({ docs: 1, highlights: 0, notes: 0, inTrash: 2, look });
    const el = await render(<><Settings route={parseHash("#/settings?section=backup")} /><Toaster /></>);
    const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["{}"], "b.json")], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    expect(el.textContent).toContain("2 items in the file are in Trash here: bring them back in Recovery.");
    await click(byText(el, "button", "Use the look from the backup"));
    expect(deps.takeLook).toHaveBeenCalledWith(look);
    expect(byText(el, "button", "Use the look from the backup")).toBeNull();
  });

  it("shows one group of sections at a time, and a section's link opens its group", async () => {
    const shown = (el: HTMLElement) => [...el.querySelectorAll(".set")].filter((s) => !s.closest("[hidden]")).map((s) => s.id);
    const el = await render(<Settings route={parseHash("#/settings")} />);
    expect(shown(el)).toEqual(["appearance", "colours"]);
    expect(el.querySelector('.tabs [aria-current="page"]')!.textContent).toBe("Appearance");
    cleanup();
    const voice = await render(<Settings route={parseHash("#/settings?section=voice")} />);
    expect(shown(voice)).toEqual(["ai", "privacy", "voice"]);
    expect(voice.querySelector('.tabs [aria-current="page"]')!.textContent).toBe("AI and privacy");
    cleanup();
    for (const a of voice.querySelectorAll(".tabs a")) {
      const one = await render(<Settings route={parseHash(a.getAttribute("href")!)} />);
      expect(shown(one).length).toBeGreaterThan(0);
      expect(one.querySelector('.tabs [aria-current="page"]')!.textContent).toBe(a.textContent);
      cleanup();
    }
  });

  it("lets the person decide how much of an article the AI may see", async () => {
    const el = await render(<Settings route={parseHash("#/settings?section=privacy")} />);
    const choices = el.querySelector('[role="group"][aria-label="What the AI may see"]')!;
    expect(choices.querySelector('[aria-pressed="true"]')!.textContent).toBe("The article");
    await click(byText(choices, "button", "My selection"));
    expect(deps.setSettings).toHaveBeenCalledWith({ ai: expect.objectContaining({ share: "passage", enabled: true }) });
  });

  it("says how much goes along with a question, also for the two smaller choices", async () => {
    const el = await render(<Settings route={parseHash("#/settings?section=privacy")} />);
    expect(el.querySelector("#privacy")!.textContent).not.toContain("Only words you select yourself are sent.");
    for (const [share, says] of [["part", "Questions send about two pages around the place you’re reading. A short text is sent whole."], ["passage", "Only words you select yourself are sent, with the heading or title above them."]] as const) {
      cleanup();
      vi.mocked(deps.getSettings).mockResolvedValue({ ...SETTINGS, ai: { ...SETTINGS.ai, share } });
      expect((await render(<Settings route={parseHash("#/settings?section=privacy")} />)).querySelector("#privacy")!.textContent).toContain(says);
    }
  });

  it("says truly when something goes to the AI, and lists what is kept away from it", async () => {
    const show = async (over: Partial<typeof SETTINGS.ai>) => {
      cleanup();
      vi.mocked(deps.getSettings).mockResolvedValue({ ...SETTINGS, ai: { ...SETTINGS.ai, ...over } });
      return (await render(<Settings route={parseHash("#/settings?section=privacy")} />)).querySelector("#privacy")!;
    };
    let el = await show({});
    expect(el.textContent).toContain("Nothing is sent to an AI until you ask");
    await click(el.querySelector('.switch[aria-label="Sort new articles with AI"]'));
    expect(deps.setSettings).toHaveBeenLastCalledWith({ ai: expect.objectContaining({ sort: true }) });
    el = await show({ sort: true });
    expect(el.querySelector(".lead-s")!.textContent).toContain("when you add an article, to sort it");
    el = await show({ sort: true, share: "passage" }); // then it never sorts
    expect(el.querySelector(".lead-s")!.textContent).toContain("Nothing is sent to an AI until you ask");
    expect(el.querySelector(".switch")).toBeNull();
    vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ id: "d1", title: "Diary", noAi: true }), makeDoc({ id: "d2", title: "Open" })]);
    el = await show({});
    expect([...el.querySelectorAll(".set-list a")].map((a) => a.textContent)).toEqual(["Diary"]);
    await click(byText(el, ".set-list button", "Let AI help again"));
    expect(deps.updateDoc).toHaveBeenCalledWith("d1", { noAi: undefined });
  });

  it("says counts in plain English", () => {
    expect(counted({ docs: 1, highlights: 0 })).toBe("1 item and 0 highlights");
    expect(counted({ docs: 2, highlights: 3, notes: 1 })).toBe("2 items, 3 highlights and 1 note");
  });

  it("changes mode, look and highlight colours", async () => {
    const el = await render(<Settings route={parseHash("#/settings")} />);
    await click(el.querySelector('[aria-label="Appearance"] button[title="Eye safe"]'));
    expect(deps.setSettings).toHaveBeenCalledWith({ mode: "eyesafe" });
    await click(byText(el, '[aria-label="Reading look"] button', "Studio"));
    expect(deps.setSettings).toHaveBeenCalledWith({ look: "studio" });
    await click(byText(el, ".pick", "Lavender 5")); // remove one of the five
    expect(deps.setSettings).toHaveBeenCalledWith({ colors: ["yellow", "mint", "blue", "pink"] });
    vi.mocked(deps.setSettings).mockClear();
    await click(byText(el, ".pick", "Coral")); // there is room for a sixth
    expect(deps.setSettings).toHaveBeenCalledWith({ colors: ["yellow", "mint", "blue", "pink", "purple", "coral"] });
  });

  it("shows the look in use here, and the one chosen here counts from then on", async () => {
    const layouts = defaultLayouts();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    vi.mocked(deps.getSettings).mockResolvedValue({ ...(await deps.getSettings()), look: "auto", layouts: { ...layouts, wide: { ...layouts.wide, look: "pocket" } } });
    const el = await render(<Settings route={parseHash("#/settings")} />);
    const chosen = () => el.querySelector('[aria-label="Reading look"] [aria-pressed="true"]')!.textContent;
    expect(chosen()).toBe("Pocket");
    await click(byText(el, '[aria-label="Reading look"] button', "Studio"));
    expect(deps.setSettings).toHaveBeenLastCalledWith({ look: "studio", layouts });
  });

  it("shows the bookmarklet and explains local-only access", async () => {
    const el = await render(<Settings route={parseHash("#/settings")} />);
    const link = el.querySelector<HTMLAnchorElement>("a.bookmarklet")!;
    expect(link.getAttribute("href")).toMatch(/^javascript:/);
    expect(link.getAttribute("draggable")).toBe("true");
    expect(el.textContent).toContain("A phone cannot open this computer’s localhost address");
  });

  it("offers optional sync and recovery without a local account", async () => {
    const el = await render(<Settings route={parseHash("#/settings")} />);
    expect(el.textContent).toContain("Local storage");
    expect(el.textContent).not.toContain("Connect this device");
    expect(el.textContent).toContain("Sync your library");
    expect(el.textContent).toContain("Turn on sync");
    expect(el.querySelector('input[type="password"]')).toBeNull();
    expect(el.textContent).not.toContain("Sign out");
    expect(el.querySelector('a[href="#/recovery"]')).toBeTruthy();
  });

  it("says truly what sync takes along: every shared setting is named", async () => {
    // A new shared setting fails here until the sentence names it.
    const named: Record<(typeof SHARED)[number], string> = { meanings: "colour names", goal: "Your goal", recall: "practice plan", needs: "what you find hard", setupAt: "", privacy: "how much the AI may see", daily: "passages to see again", questions: "saved questions", translateTo: "language you translate into", lookUp: "looking up words", paidVoice: "paid voice" };
    for (const key of SHARED) expect([key, SYNCED.includes(named[key] ?? "\0")]).toEqual([key, true]);
    const el = await render(<Settings route={parseHash("#/settings")} />);
    expect(el.textContent).toContain(SYNCED);
    expect(el.textContent).not.toContain("Backups, settings,");
  });

  it("warns when the browser hasn't promised persistent storage", async () => {
    Object.defineProperty(navigator, "storage", { value: { persisted: async () => false }, configurable: true });
    const el = await render(<Settings route={parseHash("#/settings")} />);
    expect(el.textContent).toContain("hasn’t promised to keep your library");
    cleanup();
    Object.defineProperty(navigator, "storage", { value: { persisted: async () => true }, configurable: true });
    const again = await render(<Settings route={parseHash("#/settings")} />);
    expect(again.textContent).not.toContain("hasn’t promised to keep your library");
  });

  it("has no backup reminder banner (backing up stays a button here)", async () => {
    const el = await render(<Settings route={parseHash("#/settings")} />);
    expect(el.textContent).not.toContain("Time for a backup");
    expect(byText(el, "button", "Export everything (JSON)")).toBeTruthy();
  });
});

describe("AI settings", () => {
  const account = (configured: boolean) => {
    const data = { limits: { quick: 80, deeper: 5, web: 4, voice: 20 }, preferences: defaultPreferences, configured, month: "2026-12", defaultVoice: "GPT-Transcribe",
      credit: null, spend: [{ model: "gpt-6-luna", calls: 2, nanos: 125000000, unpriced: 0 }] };
    const updates: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url !== "/api/ai/settings") return Response.json({});
      if (!init.body) return Response.json(data);
      const body = JSON.parse(String(init.body));
      updates.push(body);
      if ("limits" in body) {
        Object.assign(data.limits, body.limits);
        return Response.json(data);
      }
      if ("creditCents" in body) return Response.json({ ...data, credit: { nanos: body.creditCents * 1e7, updated: new Date().toISOString(), unpriced: 0 } });
      return Response.json({ ...data, preferences: body });
    });
    return updates;
  };
  it("edits the four daily limits independently of models and the monthly budget", async () => {
    const updates = account(true);
    const el = await render(<Settings route={parseHash("#/settings?section=ai")} />);
    const fields = el.querySelectorAll<HTMLInputElement>(".ai-limits input");
    expect([...fields].map(f => f.value)).toEqual(["80", "5", "4", "20"]);
    const save = byText(el, "button", "Save daily limits") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    for (const invalid of ["", "1.2", "-3", "1001"]) {
      await enter(fields[3], invalid);
      expect(save.disabled).toBe(true);
      expect(el.querySelector(".ai-limits [role=alert]")).toBeTruthy();
    }
    await enter(fields[3], "0");
    await enter(fields[0], "100");
    await click(save);
    expect(updates).toEqual([{ limits: { quick: 100, voice: 0 } }]);
    expect(el.textContent).toContain("Daily limits saved.");
    expect(save.disabled).toBe(true);
    cleanup();
    const again = await render(<Settings route={parseHash("#/settings?section=ai")} />);
    expect(again.querySelector<HTMLInputElement>('[aria-label="Voice daily limit"]')?.value).toBe("0");
  });

  it("saves model, budget and balance changes separately", async () => {
    const updates = account(true);
    const el = await render(<Settings route={parseHash("#/settings?section=ai")} />);
    expect(el.textContent).toContain("$0.125");
    const select = el.querySelector<HTMLSelectElement>(".ai-fields select")!;
    await act(async () => { select.value = "gpt-6.2-sol"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await enter(el.querySelector(".ai-fields input"), "5.50");
    await click(byText(el, "button", "Save models and budget"));
    expect(updates).toEqual([{ ...defaultPreferences, quick: "gpt-6.2-sol", budgetCents: 550 }]);
    expect(el.textContent).toContain("$5.375");
    await enter(el.querySelector(".ai-credit input"), "3.45");
    await click(byText(el, "button", "Update balance"));
    expect(updates[1]).toEqual({ creditCents: 345 });
    expect(el.textContent).toContain("$3.45");
  });

  it("switches AI off and on, picks the model and explains a missing key", async () => {
    account(false);
    const el = await render(<Settings route={parseHash("#/settings?section=ai")} />);
    const sec = el.querySelector<HTMLElement>("#ai")!;
    expect(sec.textContent).toContain("needs the OpenAI key");
    await click(byText(sec, '[aria-label="Default model"] button', "Deeper"));
    expect(deps.setSettings).toHaveBeenCalledWith({ ai: expect.objectContaining({ model: "deeper" }) });
    await click(sec.querySelector('button[aria-label="Use AI"]'));
    expect(deps.setSettings).toHaveBeenCalledWith({ ai: expect.objectContaining({ enabled: false }) });
  });

  it("shows today's use against the daily limits", async () => {
    account(true);
    vi.mocked(deps.useAiUsage).mockReturnValue({ quick: { used: 12, limit: 80 }, deeper: { used: 1, limit: 5 }, web: { used: 0, limit: 4 }, day: "2026-11-10" });
    const el = await render(<Settings route={parseHash("#/settings?section=ai")} />);
    const sec = el.querySelector<HTMLElement>("#ai")!;
    expect(sec.textContent).not.toContain("needs the OpenAI key");
    expect(sec.textContent).toContain("12 / 80");
    expect(sec.querySelector('[aria-label="Deeper used today"]')?.getAttribute("aria-valuenow")).toBe("1");
  });

  it("keeps the plain choices in sight, folds the technical ones away, and says when AI isn't set up", async () => {
    account(false);
    vi.mocked(deps.useAiUsage).mockReturnValue({ quick: { used: 0, limit: 80 }, deeper: { used: 0, limit: 5 }, web: { used: 0, limit: 4 }, day: "2026-11-10" });
    const el = await render(<Settings route={parseHash("#/settings?section=ai")} />);
    const more = byText(el, "summary", "Models, spending and limits")!.closest("details")!;
    expect(more.open).toBe(false);
    expect(more.contains(el.querySelector('[aria-label="Thinking effort"]'))).toBe(true);
    for (const plain of ['button[aria-label="Use AI"]', '[aria-label="Default model"]', '[aria-label="What the AI may see"]']) expect(el.querySelector(plain)!.closest("details")).toBeNull();
    expect(byText(el, "[role=status]", "AI isn’t set up on this server yet")!.closest("details")).toBeNull();
    // With a key there is nothing to say; with AI off neither.
    cleanup();
    vi.mocked(deps.useAiSettings).mockReturnValue({ ...SETTINGS.ai, available: true });
    expect((await render(<Settings route={parseHash("#/settings?section=ai")} />)).textContent).not.toContain("isn’t set up");
  });
});

describe("colour rules", () => {
  it("keeps between 1 and 6 highlight colours", () => {
    expect(toggleColor(["yellow"], "yellow")).toEqual({ error: "Keep at least one colour" });
    expect(toggleColor(["yellow", "mint", "blue", "pink", "purple", "coral"], "lime")).toHaveProperty("error");
    expect(toggleColor(["green"], "blue")).toEqual({ colors: ["mint", "blue"] });
  });
});
