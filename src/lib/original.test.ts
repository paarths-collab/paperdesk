// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { openOriginal } from "./original";

afterEach(() => vi.restoreAllMocks());

/** What the browser is handed: the type of the file, and the link that was followed. */
function opened(pdf: boolean) {
  let type = "", link: HTMLAnchorElement | null = null;
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { type = (b as Blob).type; return "blob:x"; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { link = this; });
  // The stored type came from outside and says it is a web page.
  openOriginal({ blob: new Blob(["<script>"], { type: "text/html" }), name: "a.pdf" }, pdf);
  return { type, link: link! as HTMLAnchorElement };
}

it("opens a PDF in a new tab, as a PDF whatever the file said it was", () => {
  const { type, link } = opened(true);
  expect([type, link.target, link.rel, link.download]).toEqual(["application/pdf", "_blank", "noopener", ""]);
});

it("saves anything else, so that it never runs as a page of the app", () => {
  const { type, link } = opened(false);
  expect([type, link.target, link.download]).toEqual(["application/octet-stream", "", "a.pdf"]);
});
