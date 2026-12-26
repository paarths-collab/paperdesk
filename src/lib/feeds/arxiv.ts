// arXiv papers. Details come from its API, the text from its HTML version when there is one, else from the PDF.
// The licence, the abstract page and arXiv's thank-you line stay with the paper.
import { sanitizeArticle } from "../extract/sanitize";
import { countWords, esc, textOfHtml } from "../extract/text";
import { downloadFile } from "../opds/download";
import type { ExtractResult } from "../types";
import { getFeed, type GetFeed } from "./server";
import { kid, kids, NS, parseXml, plain, textOf } from "./xml";

export const THANKS = "Thank you to arXiv for use of its open access interoperability. This product was not reviewed or approved by, nor does it necessarily express or reflect the policies or opinions of, arXiv.";

export interface Paper { id: string; title: string; authors: string[]; published: string; summary: string }

export function parsePaper(xml: string): Paper {
  const root = parseXml(xml)?.documentElement;
  const entry = root && kid(root, "entry", NS.atom);
  const address = textOf(entry && kid(entry, "id", NS.atom));
  if (!entry || address.includes("/api/errors")) throw new Error("arXiv has no paper with that number.");
  return {
    id: address.replace(/^.*\/abs\//, ""), title: plain(textOf(kid(entry, "title", NS.atom))),
    authors: kids(entry, "author", NS.atom).map((a) => textOf(kid(a, "name", NS.atom))),
    published: textOf(kid(entry, "published", NS.atom)), summary: plain(textOf(kid(entry, "summary", NS.atom))),
  };
}

const LICENCES: [RegExp, string][] = [
  [/licenses\/by-nc-nd\//, "CC BY-NC-ND"], [/licenses\/by-nc-sa\//, "CC BY-NC-SA"], [/licenses\/by-nc\//, "CC BY-NC"], [/licenses\/by-nd\//, "CC BY-ND"],
  [/licenses\/by-sa\//, "CC BY-SA"], [/licenses\/by\//, "CC BY"], [/publicdomain\/zero/, "CC0"], [/nonexclusive-distrib/, "arXiv’s own licence: you may read it and keep a copy, not share it"],
];
export const licenceName = (address: string) => LICENCES.find(([r]) => r.test(address))?.[1] ?? "";

/** The paper's own text out of arXiv's HTML page, cleaned, or "" when the page isn't one. */
export function paperHtml(page: string, pageUrl: string): { html: string; licence: string } {
  const doc = new DOMParser().parseFromString(page, "text/html");
  const article = doc.querySelector("article.ltx_document");
  if (!article) return { html: "", licence: "" };
  const licence = doc.querySelector("#license-tr")?.textContent?.replace(/^\s*License:/i, "").trim() ?? "";
  article.querySelectorAll("h1.ltx_title_document, .ltx_authors, nav, .ltx_pagination, .ltx_dates, .ltx_ERROR").forEach((n) => n.remove());
  // Footnotes sit inside the sentence on arXiv's page: they become numbered links to a list at the end.
  const notes = doc.createElement("ol");
  article.querySelectorAll(".ltx_note.ltx_role_footnote").forEach((note, i) => {
    const content = note.querySelector(".ltx_note_content");
    content?.querySelectorAll(".ltx_note_mark, .ltx_tag_note").forEach((n) => n.remove());
    const li = doc.createElement("li");
    li.id = `fn-${i + 1}`;
    li.append(...Array.from(content?.childNodes ?? []));
    const back = doc.createElement("a");
    back.href = `#fnref-${i + 1}`;
    back.textContent = "↩";
    li.append(" ", back);
    notes.append(li);
    const mark = doc.createElement("sup"), a = doc.createElement("a");
    a.href = `#fn-${i + 1}`;
    a.id = `fnref-${i + 1}`;
    a.textContent = String(i + 1);
    mark.append(a);
    note.replaceWith(mark);
  });
  // Displayed formulas are laid out as tables there; here each is a line of its own.
  article.querySelectorAll("table.ltx_equation, table.ltx_equationgroup, table.ltx_eqn_table").forEach((table) => {
    if (!table.isConnected) return;
    const lines = Array.from(table.querySelectorAll("tr")).flatMap((row) => {
      const p = doc.createElement("p");
      row.querySelectorAll("math, .ltx_tag_equation").forEach((m) => p.append(m, " "));
      return p.childNodes.length ? [p] : [];
    });
    table.replaceWith(...lines);
  });
  if (notes.childElementCount) {
    const head = doc.createElement("h2");
    head.textContent = "Footnotes";
    article.append(head, notes);
  }
  return { html: sanitizeArticle(article.innerHTML, pageUrl), licence };
}

function about(id: string, licence: string): string {
  const abs = `https://arxiv.org/abs/${id}`;
  return `<hr><h2>About this paper</h2><p>Licence: ${esc(licence || "see the abstract page")}.</p><p>Abstract page: <a href="${abs}">${abs}</a></p><p>${esc(THANKS)}</p>`;
}

export interface PaperOptions { get?: GetFeed; signal?: AbortSignal; onStep?: (text: string) => void }

/** A paper as something to read. */
export async function getPaper(id: string, { get = getFeed, signal, onStep }: PaperOptions = {}): Promise<ExtractResult> {
  onStep?.("Asking arXiv about the paper. It takes one request at a time, so this can be slow.");
  const api = await get(`https://export.arxiv.org/api/query?id_list=${id}&max_results=1`, {}, signal);
  if (api.status !== 200) throw new Error("arXiv didn’t answer. Try again later.");
  const paper = parsePaper(api.text);
  const version = paper.id || id;
  onStep?.("Fetching the text");
  const pageUrl = `https://arxiv.org/html/${version}`;
  const page = await get(pageUrl, {}, signal);
  let { html, licence } = page.status === 200 ? paperHtml(page.text, pageUrl) : { html: "", licence: "" };
  if (!licence) {
    const abs = await get(`https://arxiv.org/abs/${version}`, {}, signal).catch(() => null);
    const link = abs && new DOMParser().parseFromString(abs.text, "text/html").querySelector(".abs-license a")?.getAttribute("href");
    licence = licenceName(link ?? "");
  }
  const notes: string[] = [];
  if (!html) {
    onStep?.("There is no web version, so this is the PDF");
    const { bytes } = await downloadFile(`https://arxiv.org/pdf/${version}`, { signal });
    const { pdfToResult } = await import("../extract/pdf");
    html = (await pdfToResult(new File([bytes], `${version.replace("/", "-")}.pdf`, { type: "application/pdf" }))).html;
    notes.push("arXiv has no web version of this paper, so the text was taken from its PDF.");
  } else if (/<code>/.test(html)) notes.push("Formulas are shown as they were typed (in TeX).");
  html += about(version, licence);
  const text = textOfHtml(html);
  return {
    title: paper.title, author: paper.authors.join(", "), siteName: "arXiv", published: paper.published.slice(0, 10),
    url: `https://arxiv.org/abs/${version}`, html, text, words: countWords(text), leadImage: "", previewOnly: false, extractor: "arxiv", lang: "en", notes,
  };
}
