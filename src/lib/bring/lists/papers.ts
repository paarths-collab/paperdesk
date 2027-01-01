// References to papers: RIS, BibTeX, CSL JSON and Zotero's library CSV. Each becomes a light item with what the file
// says about it. Nothing is asked of zotero.org or anywhere else.
import { item, tagList, webLink, when } from "./fields";
import { emptyList, skip, type ListItem, type ListRead, type Paper } from "./types";

interface Ref { title: string; authors: string[]; year: string; journal: string; doi: string; url: string; abstract: string; tags: string[]; folders: string[]; notes: string[]; added: number; archive: string }
const blank = (): Ref => ({ title: "", authors: [], year: "", journal: "", doi: "", url: "", abstract: "", tags: [], folders: [], notes: [], added: 0, archive: "" });

const plain = (html: string) => (/[<&]/.test(html) ? new DOMParser().parseFromString(html.replace(/<\/(p|div|h\d|li)>|<br\s*\/?>/gi, "$&\n"), "text/html").body.textContent! : html).replace(/\n{3,}/g, "\n\n").trim();
/** "Doe, Jane" → "Jane Doe". */
const name = (s: string) => s.trim().replace(/^([^,]+),([^,]+)$/, (_, family: string, given: string) => `${given.trim()} ${family.trim()}`);
export const doiOf = (s: string) => /10\.\d{4,9}\/[^\s"<>{}]+/.exec(s)?.[0].slice(0, 300).replace(/[.,;)\]]+$/, "").toLowerCase() ?? "";
const arxivOf = (s: string) => /(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv:\s*|10\.48550\/arxiv\.)(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+\/\d{7})/i.exec(s)?.[1] ?? "";

function add(out: ListRead, r: Ref): void {
  const title = plain(r.title).replace(/\s+/g, " ");
  if (!title) { skip(out, "no title"); return; }
  const doi = doiOf(r.doi) || doiOf(r.url), arxiv = arxivOf(`${r.url} ${r.doi} ${r.archive}`);
  const paper: Paper = { doi, arxiv, year: /\d{4}/.exec(r.year)?.[0] ?? "", journal: plain(r.journal), abstract: plain(r.abstract).slice(0, 3000) };
  const url = webLink(r.url) || (arxiv ? `https://arxiv.org/abs/${arxiv}` : doi ? `https://doi.org/${doi}` : "");
  const made: ListItem = item(url, { title: title.slice(0, 300), author: r.authors.map(name).filter(Boolean).slice(0, 20).join(", "), folder: r.folders.slice(0, 1), tags: [...new Set(r.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 30), note: r.notes.map(plain).filter(Boolean).join("\n\n").slice(0, 20_000), added: r.added, paper });
  out.items.push(made);
}

export const isRis = (text: string) => /^\uFEFF?\s*TY {2}- /.test(text.slice(0, 500));
export function readRis(text: string): ListRead {
  const out = emptyList("papers");
  let r: Ref | null = null, last = "";
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9]) {1,2}- ?(.*)$/.exec(line);
    if (!m) { if (r && line.trim() && /^(AB|N2|N1)$/.test(last)) { if (last === "N1") r.notes[r.notes.length - 1] += `\n${line}`; else r.abstract += ` ${line.trim()}`; } continue; }
    const [, tag, raw] = m, v = raw.trim();
    last = tag;
    if (tag === "TY") r = blank();
    else if (!r) continue;
    else if (tag === "ER") { add(out, r); r = null; }
    else if (tag === "TI" || tag === "T1") r.title ||= v;
    else if (tag === "AU" || tag === "A1") r.authors.push(v);
    else if (tag === "PY" || tag === "Y1" || tag === "DA") r.year ||= v;
    else if (tag === "JO" || tag === "JF" || tag === "T2") r.journal ||= v;
    else if (tag === "DO") r.doi = v;
    else if (tag === "UR") r.url ||= v;
    else if (tag === "AB" || tag === "N2") r.abstract ||= v;
    else if (tag === "KW") r.tags.push(v);
    else if (tag === "N1") r.notes.push(v);
  }
  if (r) add(out, r);
  return out;
}

const ACCENTS: Record<string, string> = { '"': "\u0308", "'": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303", c: "\u0327", v: "\u030c", "=": "\u0304", ".": "\u0307" };
const LATEX: Record<string, string> = { ss: "ß", o: "ø", O: "Ø", ae: "æ", AE: "Æ", aa: "å", AA: "Å", l: "ł", L: "Ł", i: "i" };
const unTex = (s: string) => s
  .replace(/\\(["'`^~=.]|[cv](?=[\s{]))\s*\{?\\?([a-zA-Z])\}?/g, (_, a: string, l: string) => (l + ACCENTS[a]).normalize("NFC"))
  .replace(/\\(ss|ae|AE|aa|AA|o|O|l|L|i)\b\s*/g, (_, k: string) => LATEX[k])
  .replace(/\\(?:textit|textbf|emph|url)\s*/g, "").replace(/\\([&%_#$])/g, "$1").replace(/[{}]/g, "").replace(/--/g, "–").replace(/~/g, " ").replace(/\s+/g, " ").trim();

export const isBibtex = (text: string) => /^\s*@[a-z]+\s*[{(]/im.test(text.slice(0, 2000));
export function readBibtex(text: string): ListRead {
  const out = emptyList("papers"), n = text.length;
  const starts = /@([a-z]+)\s*[{(]/gi;
  for (let m; (m = starts.exec(text));) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue;
    let i = text.indexOf(",", starts.lastIndex);
    if (i < 0) break;
    const fields: Record<string, string> = {};
    const field = /\s*(?:,\s*)?([\w-]+)\s*=\s*/y;
    for (field.lastIndex = i; ;) {
      const f = field.exec(text);
      if (!f) break;
      i = field.lastIndex;
      let value = "";
      if (text[i] === "{" || text[i] === '"') {
        // A value ends where its braces close; a quoted one at the quote outside them.
        const quoted = text[i] === '"';
        let depth = quoted ? 0 : 1, from = ++i;
        for (; i < n; i++) {
          if (text[i] === "\\") i++;
          else if (text[i] === "{") depth++;
          else if (text[i] === "}") { if (!--depth && !quoted) break; }
          else if (text[i] === '"' && quoted && !depth) break;
        }
        value = text.slice(from, i++);
      } else {
        const bare = /[^,})\n]*/y;
        bare.lastIndex = i;
        value = bare.exec(text)![0].trim();
        i = bare.lastIndex;
      }
      fields[f[1].toLowerCase()] = value;
      field.lastIndex = i;
    }
    starts.lastIndex = Math.max(starts.lastIndex, i);
    const r = blank();
    r.title = unTex(fields.title ?? "");
    r.authors = (fields.author ?? "").replace(/\s+/g, " ").split(" and ").map(unTex).filter(Boolean);
    r.year = fields.year ?? fields.date ?? "";
    r.journal = unTex(fields.journal ?? fields.journaltitle ?? fields.booktitle ?? "");
    r.doi = fields.doi ?? "";
    r.url = (fields.url ?? "").replace(/\\([_%&#])/g, "$1");
    r.abstract = unTex(fields.abstract ?? "");
    r.tags = (fields.keywords ?? "").split(/[,;]/).map(unTex);
    r.notes = [unTex(fields.note ?? fields.annote ?? fields.annotation ?? "")];
    r.archive = /arxiv/i.test(fields.archiveprefix ?? fields.eprinttype ?? "") ? `arXiv:${fields.eprint ?? ""}` : "";
    add(out, r);
  }
  return out;
}

interface Csl { type?: unknown; title?: unknown; author?: { family?: string; given?: string; literal?: string }[]; issued?: { "date-parts"?: unknown[][] }; "container-title"?: unknown; DOI?: unknown; URL?: unknown; abstract?: unknown; keyword?: unknown; note?: unknown }
export const isCsl = (data: unknown): data is Csl[] => Array.isArray(data) && data.some((x) => !!x && typeof x === "object" && typeof (x as Csl).type === "string" && "title" in x);
export function readCsl(data: Csl[]): ListRead {
  const out = emptyList("papers"), s = (v: unknown) => (typeof v === "string" ? v : "");
  for (const c of data) {
    if (!c || typeof c !== "object") continue;
    add(out, { ...blank(), title: s(c.title), authors: (Array.isArray(c.author) ? c.author : []).map((a) => a.literal ?? [a.given, a.family].filter(Boolean).join(" ")), year: String(c.issued?.["date-parts"]?.[0]?.[0] ?? ""), journal: s(c["container-title"]), doi: s(c.DOI), url: s(c.URL), abstract: s(c.abstract), tags: s(c.keyword).split(/[,;]/), notes: [s(c.note)] });
  }
  return out;
}

export const isZoteroCsv = (head: string[]) => ["key", "item type", "title"].every((n) => head.includes(n));
/** Zotero's library export. It names collections only by a column some versions add. */
export function readZoteroCsv(rows: Record<string, string>[]): ListRead {
  const out = emptyList("papers");
  for (const r of rows) {
    if (/^(attachment|note|annotation)$/i.test(r["item type"] ?? "")) continue;
    add(out, {
      ...blank(), title: r.title ?? "", authors: (r.author ?? "").split(";"), year: r["publication year"] || r.date || "", journal: r["publication title"] ?? "", doi: r.doi ?? "", url: r.url ?? "",
      abstract: r["abstract note"] ?? "", tags: tagList(r["manual tags"], ";"), folders: tagList(r.collections ?? r.collection, ";"), notes: [r.notes ?? ""], added: when(r["date added"]), archive: r["archive id"] ?? r.extra ?? "",
    });
  }
  return out;
}
