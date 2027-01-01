import { describe, expect, it } from "vitest";
import { ReaderError } from "../lib/types";
import { ERROR_MESSAGES, messageFor } from "./errors";

describe("messageFor", () => {
  it("shows the specific reason for a PDF instead of the generic article message", () => {
    const locked = new ReaderError("no-article", "This PDF is password-protected. Open it, save an unprotected copy, and add that.");
    expect(messageFor(locked)).toContain("password-protected");
    const scanned = new ReaderError("no-article", "This PDF has no selectable text. It’s probably scanned pages, which need text recognition (OCR).");
    expect(messageFor(scanned)).toContain("scanned");
  });

  it("shows the server's sentence for a failed link", () => {
    expect(messageFor(new ReaderError("network", "That page wasn’t found (error 404). Check the link."))).toContain("404");
    expect(messageFor(new ReaderError("too-big", "That page is over 6 MB, which is more than Paperdesk downloads."))).toContain("6 MB");
  });

  it("falls back to plain English for raw or technical text", () => {
    expect(messageFor(new ReaderError("blocked", "403"))).toBe(ERROR_MESSAGES.blocked);
    expect(messageFor(new ReaderError("network", "TypeError: fetch failed at undici:12"))).toBe(ERROR_MESSAGES.network);
    expect(messageFor(new ReaderError("no-article", ""))).toBe(ERROR_MESSAGES["no-article"]);
    expect(messageFor(new ReaderError("network", "Cannot read properties of undefined."))).toBe(ERROR_MESSAGES.network);
  });

  it("says plainly that a part of the app didn't come", () => {
    for (const m of ["Failed to fetch dynamically imported module: https://x.test/assets/article-1.js", "error loading dynamically imported module: https://x.test/a.js", "Importing a module script failed."])
      expect(messageFor(new TypeError(m)), m).toMatch(/^A part of Paperdesk couldn’t be loaded\. /);
    expect(messageFor(new TypeError("Failed to fetch"))).toBe("Failed to fetch"); // another kind of trouble
  });
});
