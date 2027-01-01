// Notes are stored as the editor's JSON document (Tiptap / ProseMirror). This file turns that JSON into
// Markdown (GitHub flavoured: tables and check lists included) and into plain text, without the editor
// and without a DOM, so the exporter, search and tests can use it anywhere.

export interface PMMark { type: string; attrs?: Record<string, any> }
export interface PMNode { type?: string; text?: string; attrs?: Record<string, any>; marks?: PMMark[]; content?: PMNode[] }

/** A link to an item, a note or an idea: `[[Name]]` in Markdown. It holds the id; the name is only what is shown. */
export interface WikiRef { kind: "item" | "note" | "idea"; id: string; name: string }
const wikiName = (n: PMNode) => String(n.attrs?.name || "").replace(/[[\]\n]/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
/** The note with each link under the name its thing has now ("kind:id" → name). */
export function withNames(doc: unknown, names: ReadonlyMap<string, string>): PMNode {
  const n = asNode(doc), now = n.type === "wikiLink" ? names.get(`${n.attrs?.kind}:${n.attrs?.id}`) : undefined;
  if (now) return { ...n, attrs: { ...n.attrs, name: now } };
  return Array.isArray(n.content) ? { ...n, content: kids(n).map((c) => withNames(c, names)) } : n;
}
/** The links of a note, in order. */
export function linksInDoc(doc: unknown): WikiRef[] {
  const out: WikiRef[] = [];
  const walk = (n: PMNode) => {
    if (n.type === "wikiLink") out.push({ kind: n.attrs?.kind, id: String(n.attrs?.id || ""), name: wikiName(n) });
    else kids(n).forEach(walk);
  };
  walk(asNode(doc));
  return out;
}

const kids = (n: PMNode | undefined): PMNode[] => (n && Array.isArray(n.content) ? n.content.filter((c) => c && typeof c === "object") : []);
const asNode = (doc: unknown): PMNode => (doc && typeof doc === "object" ? (doc as PMNode) : {});

// ── Inline text ──
/** Marks from the outside in. Code is innermost: nothing inside it is escaped. */
const MARK_ORDER = ["link", "bold", "italic", "strike", "underline", "highlight", "code"];

const escapeText = (s: string) => s.replace(/([\\`*_[\]<~])/g, "\\$1");
/** Characters that would turn the start of a paragraph into a heading, list, quote or rule. */
const escapeBlockStart = (s: string) => s.replace(/^(\s*)(#{1,6}\s|>|[-+]\s|\d+[.)]\s|(?:-\s*){3,}$|={3,}\s*$)/, (_m, sp: string, t: string) => `${sp}\\${t}`);

function markOf(n: PMNode, type: string): PMMark | undefined {
  return Array.isArray(n.marks) ? n.marks.find((m) => m?.type === type) : undefined;
}
const sameMark = (a: PMMark | undefined, b: PMMark | undefined) => !!a === !!b && (a?.attrs?.href || "") === (b?.attrs?.href || "");

function wrapMark(type: string, mark: PMMark, inner: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
  const [, before, core, after] = m;
  if (!core) return inner;
  let out = core;
  if (type === "bold") out = `**${core}**`;
  else if (type === "italic") out = `*${core}*`;
  else if (type === "strike") out = `~~${core}~~`;
  else if (type === "underline") out = `<u>${core}</u>`;
  else if (type === "highlight") out = `<mark>${core}</mark>`;
  else if (type === "link") {
    const href = String(mark.attrs?.href || "").replace(/[\s<>]/g, encodeURIComponent).replace(/\(/g, "%28").replace(/\)/g, "%29");
    out = href ? `[${core}](${href})` : core;
  } else if (type === "code") {
    const ticks = core.match(/`+/g);
    const fence = "`".repeat(ticks ? Math.max(...ticks.map((r) => r.length)) + 1 : 1);
    out = ticks ? `${fence} ${core} ${fence}` : `\`${core}\``;
  }
  return before + out + after;
}

function inline(nodes: PMNode[], br: string, depth = 0): string {
  if (depth >= MARK_ORDER.length) {
    return nodes.map((n) => (n.type === "hardBreak" ? br : n.type === "wikiLink" ? `[[${wikiName(n)}]]` : n.type === "text" ? (markOf(n, "code") ? n.text || "" : escapeText(n.text || "")) : inline(kids(n), br))).join("");
  }
  const type = MARK_ORDER[depth];
  let out = "";
  for (let i = 0; i < nodes.length; ) {
    const mark = markOf(nodes[i], type);
    let j = i + 1;
    while (j < nodes.length && sameMark(markOf(nodes[j], type), mark)) j++;
    const inner = inline(nodes.slice(i, j), br, depth + 1);
    out += mark ? wrapMark(type, mark, inner) : inner;
    i = j;
  }
  return out;
}

// ── Blocks ──
const indent = (s: string, by: string) => s.split("\n").map((l, i) => (i === 0 || !l ? l : by + l)).join("\n");
const isList = (n: PMNode) => n.type === "bulletList" || n.type === "orderedList" || n.type === "taskList";

function listItem(item: PMNode, marker: string): string {
  const parts = kids(item);
  let body = "";
  parts.forEach((p, i) => {
    const text = block(p);
    if (i > 0) body += isList(p) && !isList(parts[i - 1]) ? "\n" : "\n\n";
    body += text;
  });
  // Continuation lines line up under the item's text ("- " and check boxes: 2 spaces; "10. ": 4).
  return marker + indent(body, " ".repeat(marker.startsWith("- ") ? 2 : marker.length));
}

/** One table cell as a single line: line breaks become <br>, pipes are escaped. */
function cellText(cell: PMNode): string {
  return kids(cell)
    .map((b) => (b.type === "paragraph" || b.type === "heading" ? inline(kids(b), "<br>") : block(b).replace(/\n+/g, "<br>")))
    .filter(Boolean)
    .join("<br>")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ")
    .trim();
}

function table(node: PMNode): string {
  const rows = kids(node).filter((r) => r.type === "tableRow").map((r) => kids(r));
  if (!rows.length) return "";
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const line = (cells: string[]) => `| ${Array.from({ length: cols }, (_, i) => cells[i] || " ").join(" | ")} |`;
  const hasHeader = rows[0].length > 0 && rows[0].every((c) => c.type === "tableHeader");
  const out: string[] = [];
  // Markdown tables always have a header line; a table without one gets an empty header.
  out.push(line(hasHeader ? rows[0].map(cellText) : []));
  out.push(line(Array.from({ length: cols }, () => "---")));
  for (const r of hasHeader ? rows.slice(1) : rows) out.push(line(r.map(cellText)));
  return out.join("\n");
}

function block(node: PMNode): string {
  switch (node.type) {
    case "paragraph":
      return escapeBlockStart(inline(kids(node), "  \n"));
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1) + headingShift);
      return `${"#".repeat(level)} ${inline(kids(node), " ").replace(/\s*\n\s*/g, " ").trim()}`;
    }
    case "bulletList":
      return kids(node).map((li) => listItem(li, "- ")).join("\n");
    case "orderedList": {
      const start = Number(node.attrs?.start) || 1;
      return kids(node).map((li, i) => listItem(li, `${start + i}. `)).join("\n");
    }
    case "taskList":
      return kids(node).map((li) => listItem(li, li.attrs?.checked ? "- [x] " : "- [ ] ")).join("\n");
    case "blockquote":
      return blocks(kids(node)).split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
    case "codeBlock": {
      const code = kids(node).map((t) => t.text || "").join("");
      const fence = "`".repeat(Math.max(3, ...(code.match(/`+/g) || []).map((r) => r.length + 1)));
      // Each line carries an end mark until docToMarkdown is done, so its blank lines and trailing spaces are kept.
      const body = code.replaceAll(LINE_END, "").split("\n").map((l) => l + LINE_END).join("\n");
      return `${fence}${String(node.attrs?.language || "").replace(/[^\w+#.-]/g, "")}\n${body}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table":
      return table(node);
    case "quoteCard":
      return quoteCardMd(node);
    case "collapsible": {
      const [sum, body] = kids(node);
      const title = inline(kids(sum), " ").replace(/\s*\n\s*/g, " ").trim();
      const inner = body ? blocks(kids(body)) : "";
      return `<details${node.attrs?.open === false ? "" : " open"}>\n<summary>${title}</summary>\n\n${inner ? inner + "\n\n" : ""}</details>`;
    }
    case "text":
    case "hardBreak":
    case "wikiLink":
      return inline([node], "  \n");
    default:
      return blocks(kids(node));
  }
}

function blocks(nodes: PMNode[]): string {
  return nodes.map(block).join("\n\n").replace(/\n{3,}/g, "\n\n");
}

/** Marks the end of a code line while a document is being written. Never in the result. */
const LINE_END = "\u0002";
let headingShift = 0;

/** A note's document as Markdown (GFM). Ends with one newline; empty for an empty note. `shiftHeadings` puts its headings that many levels lower. */
export function docToMarkdown(doc: unknown, { shiftHeadings = 0 } = {}): string {
  headingShift = shiftHeadings;
  try {
    const out = blocks(kids(asNode(doc))).replace(/[ \t]+$/gm, (m) => (m === "  " ? m : "")).trim().replaceAll(LINE_END, "");
    return out ? out + "\n" : "";
  } finally { headingShift = 0; }
}

// ── Quote cards ──
/** The ↗ link of a quote card: opens the article at the highlight. */
export function quoteHref(docId: string, highlightId: string): string {
  return docId ? `#/read/${encodeURIComponent(docId)}${highlightId ? `?h=${encodeURIComponent(highlightId)}` : ""}` : "";
}

/**
 * A quote card as a Markdown quote: the words, the highlight's note, then "— Source [↗](#/read/…?h=… "colour")".
 * markdownToDoc turns exactly this shape back into a quote card.
 */
function quoteCardMd(node: PMNode): string {
  const a = node.attrs || {};
  const lines = String(a.text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => escapeBlockStart(escapeText(l)));
  if (!lines.length) lines.push("…");
  const note = String(a.note || "").replace(/\s+/g, " ").trim();
  if (note) lines.push("", `*Note:* ${escapeText(note)}`);
  const href = quoteHref(String(a.docId || ""), String(a.highlightId || ""));
  const color = String(a.color || "").replace(/[^\w-]/g, "");
  const source = escapeText(String(a.title || "").replace(/\s+/g, " ").trim() || "Source");
  lines.push("", `— ${source}${href ? ` [↗](${href}${color ? ` "${color}"` : ""})` : ""}`);
  return lines.map((l) => (l ? `> ${l}` : ">")).join("\n");
}

/** The note's document with blocks added at its end. An empty line there makes room for them. */
export function addBlocks(doc: unknown, nodes: PMNode[]): PMNode {
  const d = asNode(doc), content = kids(d), last = content.at(-1);
  return { ...d, type: "doc", content: [...(last?.type === "paragraph" && !last.content?.length ? content.slice(0, -1) : content), ...nodes] };
}

/** The highlight ids of the quote cards in a document, in order, without repeats. */
export function quotesInDoc(doc: unknown): string[] {
  const out: string[] = [];
  const walk = (n: PMNode) => {
    if (n.type === "quoteCard") { const id = String(n.attrs?.highlightId || ""); if (id && !out.includes(id)) out.push(id); return; }
    kids(n).forEach(walk);
  };
  walk(asNode(doc));
  return out;
}

// ── Plain text, title, counts ──
const BLOCKS = new Set(["paragraph", "heading", "codeBlock", "listItem", "taskItem", "blockquote", "tableRow", "horizontalRule", "bulletList", "orderedList", "taskList", "table", "collapsible", "collapsibleSummary", "collapsibleContent"]);

/** The note's plain text: one line per block, table cells separated by a tab. */
export function docToText(doc: unknown): string {
  const lines: string[] = [];
  let cur = "";
  const flush = () => { if (cur.trim()) lines.push(cur.replace(/[ \t]+$/, "")); cur = ""; };
  const walk = (n: PMNode) => {
    if (n.type === "text") { cur += n.text || ""; return; }
    if (n.type === "hardBreak") { flush(); return; }
    if (n.type === "wikiLink") { cur += wikiName(n); return; }
    if (n.type === "quoteCard") {
      flush();
      const a = n.attrs || {};
      const words = String(a.text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
      if (words.length) { words[0] = "“" + words[0]; words[words.length - 1] += "”"; lines.push(...words); }
      const note = String(a.note || "").replace(/\s+/g, " ").trim();
      if (note) lines.push(`Note: ${note}`);
      const title = String(a.title || "").replace(/\s+/g, " ").trim();
      if (title) lines.push(`— ${title}`);
      return;
    }
    const cell = n.type === "tableCell" || n.type === "tableHeader";
    if (cell) {
      if (cur) cur += "\t";
      // A cell's own paragraphs stay on the row's line.
      const inner = (c: PMNode) => { if (c.type === "text") cur += c.text || ""; else if (c.type === "hardBreak") cur += " "; else if (c.type === "wikiLink") cur += wikiName(c); else { kids(c).forEach(inner); if (BLOCKS.has(c.type || "")) cur += " "; } };
      kids(n).forEach(inner);
      cur = cur.replace(/ +$/, "");
      return;
    }
    const isBlock = BLOCKS.has(n.type || "");
    if (isBlock) flush();
    kids(n).forEach(walk);
    if (isBlock) flush();
  };
  walk(asNode(doc));
  flush();
  return lines.join("\n");
}

/** The first line with something on it, as the note's title ("" for an empty note). */
export function titleFromText(text: string, max = 120): string {
  const line = (text.split("\n").find((l) => l.trim()) || "").replace(/\s+/g, " ").trim();
  return line.length > max ? line.slice(0, max - 1).trimEnd() + "…" : line;
}

/** The second line onwards, flattened: the preview under the title in the list. */
export function previewFromText(text: string, max = 140): string {
  const lines = text.split("\n").filter((l) => l.trim());
  const rest = lines.slice(1).join(" ").replace(/\s+/g, " ").trim();
  return rest.length > max ? rest.slice(0, max - 1).trimEnd() + "…" : rest;
}

export function countWords(text: string): number {
  return (text.trim().match(/\S+/g) || []).length;
}

/** Nothing typed and nothing inserted (a table or a divider counts as something). */
export function isEmptyDoc(doc: unknown): boolean {
  let solid = false;
  const walk = (n: PMNode) => {
    if (solid) return;
    if ((n.type === "text" && (n.text || "").trim()) || n.type === "table" || n.type === "horizontalRule" || n.type === "quoteCard" || n.type === "collapsible" || n.type === "wikiLink") { solid = true; return; }
    kids(n).forEach(walk);
  };
  walk(asNode(doc));
  return !solid;
}

/** A safe file name (without the extension) from a note's title. */
export function fileNameFor(title: string): string {
  const base = title.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60).replace(/-+$/, "");
  return base || "note";
}

/** "example.com" → "https://example.com"; anything that isn't a web or mail link → "". */
export function cleanHref(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (/^(https?:\/\/|mailto:)/i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) return ""; // javascript:, file:, …
  return (/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(s) ? "mailto:" : "https://") + s;
}

// ── Markdown → the editor's JSON ──
// For accepted AI results and pasted Markdown: headings, lists, check lists, quotes (and quote cards),
// code, dividers, tables, collapsible sections (<details>), bold / italic / strike / code / links.
// Never throws; anything it doesn't understand stays as plain text. Links keep only web, mail and
// in-app (#/…) addresses.

const HARD = "\u0000";
const LIST_RE = /^( *)([-*+]|\d{1,9}[.)])(?: +|$)(.*)$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TABLE_SEP_RE = /^ *\|? *:?-{1,}:? *(\| *:?-{1,}:? *)*\|? *$/;
const DETAILS_RE = /^ *<details(\s+open(?:=["']?[^"'>]*["']?)?)?\s*>/i;

const expandTabs = (l: string) => l.replace(/\t/g, "    ");
/** Stands for a tab inside a code block while the lines are being read (tabs elsewhere count as four spaces). */
const TAB = "\u0001";
const FENCE_OPEN_RE = /^([\s>]*(?:(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)*)(`{3,}|~{3,})[^`]*$/;

/** Follows fenced code through a document, line by line: the returned function says whether a line is inside a code block. */
function codeLines(): (line: string) => { code: boolean; indent: number } {
  let fence = "", indent = 0;
  return (line) => {
    if (fence) {
      if (new RegExp(`^[\\s>]*${fence[0]}{${fence.length},}\\s*$`).test(line)) { fence = ""; return { code: false, indent: 0 }; }
      return { code: true, indent };
    }
    const m = FENCE_OPEN_RE.exec(line);
    if (m) { fence = m[2]; indent = expandTabs(m[1]).length; }
    return { code: false, indent: 0 };
  };
}

/** Tabs become spaces, except in code, where only the ones that indent the whole block do. */
function readTabs(lines: string[]): string[] {
  const at = codeLines();
  return lines.map((line) => {
    const { code, indent } = at(line);
    if (!code) return expandTabs(line);
    let i = 0, col = 0;
    while (i < line.length && col < indent && /[\s>]/.test(line[i])) { col += line[i] === "\t" ? 4 : 1; i++; }
    return expandTabs(line.slice(0, i)) + line.slice(i).replace(/\t/g, TAB);
  });
}

/** The text with escaped characters and inline code blanked out (same length), for finding real HTML tags. */
const withoutCode = (s: string) => s.replace(/\\[!-/:-@[-`{-~]|(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, (m) => " ".repeat(m.length));
const indentOf = (l: string) => /^ */.exec(l)![0].length;
const isBlank = (l: string | undefined) => l === undefined || !l.trim();

function isTableStart(lines: string[], i: number): boolean {
  return lines[i].includes("|") && i + 1 < lines.length && lines[i + 1].includes("-") && TABLE_SEP_RE.test(lines[i + 1]) && splitRow(lines[i]).length === splitRow(lines[i + 1]).length;
}

function startsBlock(lines: string[], i: number): boolean {
  const l = lines[i];
  return FENCE_RE.test(l) || HEADING_RE.test(l) || HR_RE.test(l) || /^ {0,3}>/.test(l) || DETAILS_RE.test(l) || (LIST_RE.test(l) && !!LIST_RE.exec(l)![3].trim()) || isTableStart(lines, i);
}

/** Cells of a table row, splitting on pipes that aren't escaped. */
function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
    if (s[i] === "|") { cells.push(cur.trim()); cur = ""; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

const para = (content: PMNode[]): PMNode => (content.length ? { type: "paragraph", content } : { type: "paragraph" });

function parseBlocks(lines: string[]): PMNode[] {
  const out: PMNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }

    // Fenced code
    let m = FENCE_RE.exec(line);
    if (m) {
      const fence = m[1];
      const lang = m[2].replace(/[^\w+#.-]/g, "");
      const ind = indentOf(line);
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`).test(lines[i])) {
        body.push(lines[i].replace(new RegExp(`^ {0,${ind}}`), ""));
        i++;
      }
      i++; // the closing fence (or the end)
      const code = body.join("\n").replaceAll(TAB, "\t");
      out.push({ type: "codeBlock", attrs: { language: lang || null }, ...(code ? { content: [{ type: "text", text: code }] } : {}) });
      continue;
    }

    // Heading (the editor has three levels)
    m = HEADING_RE.exec(line);
    if (m) {
      out.push({ type: "heading", attrs: { level: Math.min(3, m[1].length) }, content: parseInline(m[2] || "") });
      i++;
      continue;
    }

    if (HR_RE.test(line)) { out.push({ type: "horizontalRule" }); i++; continue; }

    // Collapsible section
    m = DETAILS_RE.exec(line);
    if (m) {
      const open = !!m[1];
      let rest = line.slice(m[0].length);
      const inner: string[] = [];
      let depth = 1;
      const inCode = codeLines();
      const take = (s: string) => {
        // Count nested <details> so the right </details> ends this one. Tags written inside code are only text.
        if (inCode(s).code) { inner.push(s); return; }
        const tags = withoutCode(s);
        const opens = (tags.match(/<details\b/gi) || []).length;
        const closes = (tags.match(/<\/details\s*>/gi) || []).length;
        if (depth + opens - closes <= 0) {
          const at = tags.search(/<\/details\s*>(?![\s\S]*<\/details\s*>)/i);
          if (at >= 0 && s.slice(0, at).trim()) inner.push(s.slice(0, at));
          depth = 0;
          return;
        }
        depth += opens - closes;
        inner.push(s);
      };
      if (rest.trim()) take(rest);
      i++;
      while (depth > 0 && i < lines.length) { take(lines[i]); i++; }
      let text = inner.join("\n");
      let summary = "";
      const sm = /^(\s*<summary>)([\s\S]*?)<\/summary>/i.exec(withoutCode(text));
      if (sm) { summary = text.slice(sm[1].length, sm[1].length + sm[2].length).replace(/\s+/g, " ").trim(); text = text.slice(sm[0].length); }
      const body = parseBlocks(text.split("\n"));
      out.push({ type: "collapsible", attrs: { open }, content: [
        summary ? { type: "collapsibleSummary", content: parseInline(summary) } : { type: "collapsibleSummary" },
        { type: "collapsibleContent", content: body.length ? body : [para([])] },
      ] });
      rest = "";
      continue;
    }

    // Quote (or a quote card)
    if (/^ {0,3}>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) { inner.push(lines[i].replace(/^ {0,3}> ?/, "")); i++; }
      out.push(quoteCardFrom(inner) || { type: "blockquote", content: nonEmpty(parseBlocks(inner)) });
      continue;
    }

    // Table
    if (isTableStart(lines, i)) {
      const head = splitRow(lines[i]);
      const cols = head.length;
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes("|")) { rows.push(splitRow(lines[i])); i++; }
      const cell = (type: string, t: string): PMNode => ({ type, content: [para(parseInline(t.replace(/<br\s*\/?>/gi, HARD)))] });
      const fill = (r: string[]) => Array.from({ length: cols }, (_, k) => r[k] || "");
      const headerEmpty = head.every((h) => !h);
      const tableRows: PMNode[] = [];
      if (!headerEmpty || !rows.length) tableRows.push({ type: "tableRow", content: fill(head).map((t) => cell("tableHeader", t)) });
      for (const r of rows) tableRows.push({ type: "tableRow", content: fill(r).map((t) => cell("tableCell", t)) });
      out.push({ type: "table", content: tableRows });
      continue;
    }

    // Lists
    m = LIST_RE.exec(line);
    if (m && m[3].trim()) {
      const [list, next] = parseList(lines, i);
      out.push(list);
      i = next;
      continue;
    }

    // Paragraph
    const buf: string[] = [];
    while (i < lines.length && !isBlank(lines[i]) && (buf.length === 0 || !startsBlock(lines, i))) {
      buf.push(lines[i]);
      i++;
    }
    const text = buf.map((l, k) => {
      const t = k === 0 ? l.replace(/^ +/, "") : l.trim();
      if (k === buf.length - 1) return t.replace(/ +$/, "");
      return / {2,}$/.test(l) ? t.replace(/ +$/, "") + HARD : /\\$/.test(t) ? t.slice(0, -1) + HARD : t + "\n";
    }).join("");
    out.push(para(parseInline(text)));
  }
  return out;
}

const nonEmpty = (b: PMNode[]) => (b.length ? b : [para([])]);

function quoteCardFrom(inner: string[]): PMNode | null {
  const lines = [...inner];
  while (lines.length && isBlank(lines[lines.length - 1])) lines.pop();
  const last = lines.pop() || "";
  const m = /^— (.*?) \[↗\]\((#\/read\/[^\s)]+)(?: "([\w-]*)")?\)\s*$/.exec(last.trim());
  if (!m) return null;
  const url = /^#\/read\/([^?]+)(?:\?h=([^&]*))?/.exec(m[2]);
  if (!url) return null;
  const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  while (lines.length && isBlank(lines[lines.length - 1])) lines.pop();
  let note = "";
  const nm = /^\*Note:\* ?(.*)$/.exec((lines[lines.length - 1] || "").trim());
  if (nm) { note = plain(nm[1]); lines.pop(); }
  const text = lines.map((l) => plain(l.trim())).filter(Boolean).join("\n");
  const title = plain(m[1]);
  return { type: "quoteCard", attrs: { highlightId: dec(url[2] || ""), docId: dec(url[1]), color: m[3] || "yellow", text: text === "…" ? "" : text, note, title: title === "Source" ? "" : title } };
}

/** Inline Markdown as plain text (for quote cards). */
const plain = (s: string) => parseInline(s).map((n) => (n.type === "text" ? n.text : "\n")).join("");

function parseList(lines: string[], start: number): [PMNode, number] {
  const first = LIST_RE.exec(lines[start])!;
  const base = first[1].length;
  const ordered = /\d/.test(first[2]);
  // A check list right after a bullet list (or the other way round) is a list of its own.
  const kind = (m: RegExpExecArray) => (/\d/.test(m[2]) ? "o" : /^\[[ xX]\](?: |$)/.test(m[3]) ? "t" : "b");
  const firstKind = kind(first);
  const items: { lines: string[]; task: null | boolean }[] = [];
  let i = start;
  let contentIndent = 0;
  let blankBefore = false;
  while (i < lines.length) {
    const line = lines[i];
    const m = LIST_RE.exec(line);
    if (m && m[1].length === base && kind(m) === firstKind && (m[3].trim() || items.length)) {
      let rest = m[3];
      let task: null | boolean = null;
      const t = /^\[([ xX])\](?: +|$)(.*)$/.exec(rest);
      if (!ordered && t) { task = t[1] !== " "; rest = t[2]; }
      items.push({ lines: [rest], task });
      contentIndent = base + m[2].length + 1;
      blankBefore = false;
      i++;
      continue;
    }
    if (!items.length) break;
    if (isBlank(line)) {
      // A blank line ends the list unless the item (or another item) carries on after it.
      let j = i + 1;
      while (j < lines.length && isBlank(lines[j])) j++;
      if (j >= lines.length) break;
      const nm = LIST_RE.exec(lines[j]);
      if (indentOf(lines[j]) > base || (nm && nm[1].length === base && kind(nm) === firstKind)) {
        items[items.length - 1].lines.push(line.slice(contentIndent)); // spaces on a blank line matter in code
        blankBefore = true;
        i++;
        continue;
      }
      break;
    }
    if (indentOf(line) > base) {
      items[items.length - 1].lines.push(line.slice(Math.min(indentOf(line), contentIndent)));
      i++;
      continue;
    }
    // A lazy continuation of the item's paragraph.
    if (!blankBefore && !startsBlock(lines, i)) { items[items.length - 1].lines.push(line.trim()); i++; continue; }
    break;
  }
  const isTask = !ordered && items[0]?.task !== null;
  const itemNodes = items.map((it) => {
    let content = parseBlocks(it.lines);
    if (!content.length || content[0].type !== "paragraph") content = [para([]), ...content];
    return isTask ? { type: "taskItem", attrs: { checked: !!it.task }, content } : { type: "listItem", content };
  });
  const list: PMNode = ordered
    ? { type: "orderedList", attrs: { start: Number(/\d+/.exec(first[2])![0]) || 1 }, content: itemNodes }
    : { type: isTask ? "taskList" : "bulletList", content: itemNodes };
  return [list, i];
}

// Inline
const PUNCT = /[!-/:-@[-`{-~]/;

function textNode(text: string, marks: PMMark[]): PMNode {
  const seen = new Set<string>();
  const ms = marks.filter((m) => (seen.has(m.type) ? false : (seen.add(m.type), true)));
  text = text.replaceAll(TAB, "    ");
  return ms.length ? { type: "text", text, marks: ms } : { type: "text", text };
}

/** Find the closing delimiter for emphasis that opened at `from` (not after a space, not escaped). */
function closeAt(s: string, delim: string, from: number): number {
  for (let j = from; j <= s.length - delim.length; j++) {
    if (s[j] === "\\") { j++; continue; }
    if (s[j] === "`") { const run = /^`+/.exec(s.slice(j))![0]; const end = s.indexOf(run, j + run.length); if (end > 0) { j = end + run.length - 1; continue; } }
    if (s.startsWith(delim, j) && j > from && !/\s/.test(s[j - 1])) {
      if (delim.length === 1 && s[j + 1] === delim) { j++; continue; }
      if (delim === "_" && /[\p{L}\d]/u.test(s[j + 1] || "")) continue;
      return j;
    }
  }
  return -1;
}

function linkHref(raw: string): string {
  const u = raw.trim().replace(/^<|>$/g, "");
  if (u.startsWith("#/")) return u;
  return cleanHref(u);
}

/** Inline Markdown → text nodes with marks. */
export function parseInline(s: string, marks: PMMark[] = []): PMNode[] {
  const out: PMNode[] = [];
  let buf = "";
  const push = () => { if (buf) out.push(textNode(buf, marks)); buf = ""; };
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length && PUNCT.test(s[i + 1])) { buf += s[i + 1]; i += 2; continue; }
    if (c === HARD) { push(); out.push({ type: "hardBreak" }); i++; continue; }
    if (c === "\n") { buf += " "; i++; continue; }
    if (c === "`") {
      const run = /^`+/.exec(s.slice(i))![0];
      const end = s.indexOf(run, i + run.length);
      if (end > 0 && s[end + run.length] !== "`") {
        let code = s.slice(i + run.length, end).replace(/\n/g, " ");
        if (/^ .* $/.test(code) && code.trim()) code = code.slice(1, -1);
        push();
        if (code) out.push(textNode(code, [{ type: "code" }]));
        i = end + run.length;
        continue;
      }
      buf += run; i += run.length; continue;
    }
    const two = s.slice(i, i + 2);
    if ((two === "**" || two === "__" || two === "~~") && s[i + 2] && !/\s/.test(s[i + 2])) {
      const end = closeAt(s, two, i + 2);
      if (end > 0 && !(two === "__" && /[\p{L}\d]/u.test(s[i - 1] || ""))) {
        push();
        out.push(...parseInline(s.slice(i + 2, end), [...marks, { type: two === "~~" ? "strike" : "bold" }]));
        i = end + 2;
        continue;
      }
    }
    if ((c === "*" || c === "_") && s[i + 1] && !/\s/.test(s[i + 1]) && !(c === "_" && /[\p{L}\d]/u.test(s[i - 1] || ""))) {
      const end = closeAt(s, c, i + 1);
      if (end > 0) {
        push();
        out.push(...parseInline(s.slice(i + 1, end), [...marks, { type: "italic" }]));
        i = end + 1;
        continue;
      }
    }
    if (c === "[") {
      // [text](href "title")
      let depth = 0, j = i;
      for (; j < s.length; j++) {
        if (s[j] === "\\") { j++; continue; }
        if (s[j] === "[") depth++;
        else if (s[j] === "]" && --depth === 0) break;
      }
      const lm = j < s.length ? /^\(\s*(<[^>]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+"[^"]*")?\s*\)/.exec(s.slice(j + 1)) : null;
      if (lm) {
        const href = linkHref(lm[1]);
        const inner = s.slice(i + 1, j);
        push();
        out.push(...(href ? parseInline(inner, [...marks, { type: "link", attrs: { href } }]) : parseInline(inner, marks)));
        i = j + 1 + lm[0].length;
        continue;
      }
    }
    if (c === "<") {
      const rest = s.slice(i);
      let mm = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/i.exec(rest);
      if (mm) { push(); const href = cleanHref(mm[1]); out.push(textNode(mm[1], href ? [...marks, { type: "link", attrs: { href } }] : marks)); i += mm[0].length; continue; }
      mm = /^<br\s*\/?>/i.exec(rest);
      if (mm) { push(); out.push({ type: "hardBreak" }); i += mm[0].length; continue; }
      mm = /^<(u|mark|ins|s|del|b|strong|i|em)>([\s\S]*?)<\/\1>/i.exec(rest);
      if (mm) {
        const tag = mm[1].toLowerCase();
        const type = tag === "u" || tag === "ins" ? "underline" : tag === "mark" ? "highlight" : tag === "s" || tag === "del" ? "strike" : tag === "b" || tag === "strong" ? "bold" : "italic";
        push();
        out.push(...parseInline(mm[2], [...marks, { type }]));
        i += mm[0].length;
        continue;
      }
    }
    // Bare web addresses become links.
    if ((c === "h" || c === "w") && !/[\p{L}\d]/u.test(s[i - 1] || "") && !marks.some((m) => m.type === "link")) {
      const mm = /^(?:https?:\/\/|www\.)[^\s<>()]+[^\s<>().,;:!?'"”’]/i.exec(s.slice(i));
      if (mm) { push(); const href = cleanHref(mm[0]); out.push(textNode(mm[0], href ? [...marks, { type: "link", attrs: { href } }] : marks)); i += mm[0].length; continue; }
    }
    buf += c;
    i++;
  }
  push();
  return out;
}

/** Markdown (GFM) → a document for the note editor. */
export function markdownToDoc(md: string): PMNode {
  const lines = String(md || "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0002]/g, "").split("\n");
  const content = parseBlocks(readTabs(lines));
  return { type: "doc", content: content.length ? content : [para([])] };
}
