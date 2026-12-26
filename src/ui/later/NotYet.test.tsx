// @vitest-environment jsdom
// A saved link whose text couldn't be got: one thing to do first, the others beside it.
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { setCurrentUser } from "../../lib/db";
import { saveDoc } from "../../lib/repo";
import { cleanup, render } from "../test-utils";
import { NotYet } from "./NotYet";

vi.mock("../../lib/later", () => ({ getText: async () => { throw new Error("no"); }, fillIn: async () => {} }));

describe("a link without its text", () => {
  it("has one main button, in the app’s own look", async () => {
    setCurrentUser("not-yet");
    const doc = await saveDoc({ kind: "article", title: "Tides", author: "", siteName: "", url: "https://example.org/tides", sourceKey: "t", html: "", text: "", words: 0, leadImage: "", published: "", summary: "", genre: "General", tags: [], userSet: {}, previewOnly: false, extractor: "later" });
    const el = await render(<NotYet doc={doc} />);
    await vi.waitFor(() => expect(el.textContent).toContain("Try again"));
    expect(el.querySelector(".ui.later-page")).toBeTruthy();
    expect(el.querySelectorAll(".btn.primary")).toHaveLength(1);
    cleanup();
  });
});
