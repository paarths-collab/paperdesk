// @vitest-environment jsdom
// A link saved from a reading list has no words yet: beside, it says so instead of showing an empty page.
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { saveDoc } from "../../lib/repo";
import { Pane } from "./Pane";

describe("beside something that isn't here yet", () => {
  it("says the text isn't here", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const fields = { kind: "article" as const, author: "", siteName: "", url: "", html: "", text: "", words: 0, leadImage: "", published: "", summary: "", genre: "General", tags: [], userSet: {}, previewOnly: false };
    const main = await saveDoc({ ...fields, title: "Main", sourceKey: "a", extractor: "test" });
    const other = await saveDoc({ ...fields, title: "Waiting", sourceKey: "b", extractor: "later" });
    const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
    await act(async () => root.render(<Pane doc={main} engine={null} target={{ kind: "item", id: other.id }} />));
    await vi.waitFor(() => expect(host.textContent).toContain("isn’t here yet"));
    await act(async () => root.unmount());
  });
});
