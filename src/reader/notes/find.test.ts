// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { noteFor, noteHtml } from "./find";

const page = (html: string) => { document.body.innerHTML = `<article>${html}</article>`; return document.querySelector("article")!; };
const first = (root: Element) => noteFor(root.querySelector("a")!, root);

describe("finding footnotes", () => {
  it.each([
    ["Word", '<p>Said.<sup><a href="#n1" id="m1">1</a></sup></p><ol><li id="n1"><p>The note itself. <a href="#m1">↩</a></p></li></ol>'],
    ["Markdown", '<p>Said<sup><a href="#rd-fn-a">[1]</a></sup></p><section><ol><li id="rd-fn-a">The note itself. <a href="#x">↩</a></li></ol></section>'],
    ["EPUB", '<p>Said.<a href="#n1">*</a></p><aside id="n1"><p>The note itself.</p></aside>'],
    ["web", '<p>Said.<sup><a href="#cite1">[2]</a></sup></p><p>More.</p><p><a id="cite1">2.</a> The note itself.</p>'],
  ])("reads a %s note", (_, html) => {
    const found = first(page(html))!;
    const box = document.createElement("div");
    box.innerHTML = noteHtml(found);
    expect(box.textContent!.trim()).toBe("The note itself.");
  });

  it("leaves ordinary links and the way back alone", () => {
    expect(first(page('<p>See <a href="#c">chapter three</a>.</p><h2 id="c">Three</h2>'))).toBeNull();
    const root = page('<p id="m">Said.</p><ol><li><a href="#m">1</a> The note.</li></ol>');
    expect(first(root)).toBeNull();
  });
});
