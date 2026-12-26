// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { arxivId } from "./arxiv-id";
import { getPaper, licenceName, parsePaper, THANKS } from "./arxiv";
import type { FeedAnswer } from "./server";

const API = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2203.01250v3</id><title>Mass concentration</title><summary>We consider.</summary><published>2022-03-02T17:14:50Z</published><author><name>Antonin Monteil</name></author><author><name>Paul Pegon</name></author></entry></feed>`;
const PAGE = `<html><body><a id="license-tr">License: CC BY 4.0</a><article class="ltx_document"><h1 class="ltx_title ltx_title_document">Mass concentration</h1><div class="ltx_authors">x</div><section id="S1" class="ltx_section"><h2>1 Intro</h2><p class="ltx_p">Let <math alttext="u"><semantics><mi>u</mi><annotation encoding="application/x-tex">u</annotation></semantics></math> be negative<span class="ltx_note ltx_role_footnote"><sup class="ltx_note_mark">1</sup><span class="ltx_note_outer"><span class="ltx_note_content"><sup class="ltx_note_mark">1</sup><span class="ltx_tag ltx_tag_note">1</span>A side remark.</span></span></span>, see <a href="#bib.bib1">[1]</a>.</p><img src="2203.01250v3/fig.png" alt="f"></section><ul><li id="bib.bib1">A book.</li></ul></article></body></html>`;

it("knows an arXiv address or number", () => {
  for (const x of ["https://arxiv.org/abs/2203.01250v3", "arxiv.org/pdf/2203.01250", "arXiv:2203.01250", "2203.01250"]) expect(arxivId(x)).toMatch(/^2203\.01250/);
  expect(arxivId("https://arxiv.org/abs/hep-th/0101001")).toBe("hep-th/0101001");
  expect(arxivId("https://example.org/abs/2203.01250")).toBe("");
});

it("reads the API’s entry and its error", () => {
  expect(parsePaper(API)).toMatchObject({ id: "2203.01250v3", authors: ["Antonin Monteil", "Paul Pegon"] });
  expect(() => parsePaper('<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/api/errors#x</id><title>Error</title></entry></feed>')).toThrow(/no paper/);
});

describe("a paper", () => {
  const answer = (url: string, text: string): FeedAnswer => ({ status: 200, url, moved: false, etag: "", modified: "", maxAge: 0, retryAfter: 0, type: "", text });
  it("comes from the web version, with footnotes, references, licence and thanks", async () => {
    const get = vi.fn(async (url: string) => answer(url, url.includes("api/query") ? API : PAGE));
    const paper = await getPaper("2203.01250", { get });
    expect(paper).toMatchObject({ title: "Mass concentration", siteName: "arXiv", url: "https://arxiv.org/abs/2203.01250v3", extractor: "arxiv" });
    expect(paper.html).toContain('href="#rd-fn-1"');
    expect(paper.html).toContain("A side remark.");
    expect(paper.html).toContain('href="#rd-bib.bib1"');
    expect(paper.html).toContain('src="https://arxiv.org/html/2203.01250v3/fig.png"');
    expect(paper.html).toContain("<code>");
    expect(paper.text).toContain("CC BY 4.0");
    expect(paper.text).toContain(THANKS);
  });
  it("names licences from their addresses", () => {
    expect(licenceName("http://creativecommons.org/licenses/by-nc-sa/4.0/")).toBe("CC BY-NC-SA");
    expect(licenceName("http://arxiv.org/licenses/nonexclusive-distrib/1.0/")).toMatch(/not share/);
  });
});
