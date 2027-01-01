// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
vi.mock("./download", () => ({ downloadBlob: vi.fn(), stamp: () => "2026-01-01" }));
import * as deps from "./deps";
import { BackupReminder, backupDue } from "./backup";
import { downloadBlob } from "./download";
import { KEYS } from "./prefs";
import { byText, cleanup, click, flush, render } from "./test-utils";

const DAY = 86_400_000;
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("backup reminder", () => {
  it("is due a week after the last backup, or after the first item when there is none", () => {
    const now = 100 * DAY;
    expect(backupDue(0, 0, 0, now)).toBe(false); // an empty library
    expect(backupDue(now - 30 * DAY, 0, 0, now)).toBe(false);
    expect(backupDue(0, now - 6 * DAY, 0, now)).toBe(false);
    expect(backupDue(0, now - 8 * DAY, 0, now)).toBe(true);
    expect(backupDue(now - 2 * DAY, now - 80 * DAY, 0, now)).toBe(false);
    expect(backupDue(now - 8 * DAY, now - 80 * DAY, 0, now)).toBe(true);
    expect(backupDue(now - 8 * DAY, now - 80 * DAY, now + DAY, now)).toBe(false); // Later
  });

  it("goes away after Export now, and after Later", async () => {
    vi.mocked(deps.exportFiles).mockResolvedValue([new Blob(["{}"])]);
    const el = await render(<BackupReminder oldest={Date.now() - 20 * DAY} />);
    expect(el.textContent).toContain("haven’t backed up");
    await click(byText(el, "button", "Export now"));
    await flush();
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    expect(Number(localStorage.getItem(KEYS.lastExport))).toBeGreaterThan(0);
    expect(el.textContent).toBe("");

    cleanup();
    localStorage.setItem(KEYS.lastExport, String(Date.now() - 9 * DAY));
    const again = await render(<BackupReminder oldest={Date.now() - 20 * DAY} />);
    expect(again.textContent).toContain("last backup was 9 days ago");
    await click(byText(again, "button", "Later"));
    await flush();
    expect(again.textContent).toBe("");
    expect(Number(localStorage.getItem(KEYS.backupLater))).toBeGreaterThan(Date.now());
  });
});
