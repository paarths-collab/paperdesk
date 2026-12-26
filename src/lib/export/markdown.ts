// Markdown in three honest versions, since each app reads it differently: Obsidian (properties, callouts, block
// ids), Logseq (`key:: value` and bullets) and Notion (plain Markdown, and a table for a database). Then a plain
// reading version, as text and as a page that prints well.
import { markdownToDoc, type PMNode } from "../notesMarkdown";
import { hideGap, fillGap } from "../recall";
import { BOM, csv, dateOf, escapeHtml, safeName, tagWord, titleOf, type Bundle, type Group, type Link, type Out, type Source } from "./base";

const one = (s: string) => s.replace(/\s+/g, " ").trim();
const question = (g: Group["cards"][number]) => ({ ask: g.kind === "cloze" ? hideGap(g.front) : g.front, answer: g.kind === "cloze" ? fillGap(g.front) : g.back });
const tagsOf = (s: Source | null) => [...new Set((s?.tags ?? []).map(tagWord).filter(Boolean))];

/** Signs that would change a passage's meaning are written with a backslash. */
const obsidian = (s: string) => s.replace(/[\\*_`[\]|~]/g, "\\$&").replace(/==/g, "\\=\\=").replace(/%%/g, "\\%\\%").replace(/#(?=[\p{L}_])/gu, "\\#")
  .replace(/^(\s*\d+)\.(?=\s)/gm, "$1\\.").replace(/^(\s*)([#>+-])/gm, "$1\\$2");
const quoted = (s: string) => `"${one(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const quote = (text: string) => text.split("\n").map((l) => `> ${l}`.trimEnd()).join("\n");

const CALLOUT: Record<string, string> = { important: "important", new: "info", confusing: "question", action: "todo", idea: "tip", word: "abstract" };

export function obsidianNote(g: Group, link: Link): string {
  const s = g.source, out: string[] = [];
  if (s) {
    const tags = tagsOf(s);
    out.push("---", `title: ${quoted(titleOf(s))}`, "aliases:", `  - ${quoted(titleOf(s))}`);
    if (s.author) out.push(`author: ${quoted(s.author)}`);
    if (s.url) out.push(`source: ${quoted(s.url)}`);
    if (/^\d{4}-\d\d-\d\d/.test(s.published)) out.push(`published: ${s.published.slice(0, 10)}`);
    out.push(`saved: ${dateOf(s.added)}`);
    if (tags.length) out.push("tags:", ...tags.map((t) => `  - ${quoted(t)}`));
    out.push("---", "");
    const back = link(s.id);
    if (back) out.push(`[Open in Paperdesk](${back})`, "");
  }
  let section = "";
  for (const m of g.marks) {
    if (m.section && m.section !== section) out.push(`## ${obsidian(one((section = m.section)))}`, "");
    out.push(`> [!${CALLOUT[m.does] ?? "quote"}] ${obsidian(one(m.label))}`, quote(obsidian(m.text)));
    if (m.note) out.push(">", quote(`**Note:** ${obsidian(m.note)}`));
    const back = s ? link(s.id, m.id) : "";
    const about = [...m.tags.map((t) => `#${tagWord(t)}`), back && `[Open](${back})`].filter(Boolean).join(" · ");
    if (about) out.push(">", `> ${about}`);
    out.push("", `^h-${m.id.replace(/[^A-Za-z0-9-]/g, "-")}`, "");
  }
  for (const n of g.notes) out.push(`## ${obsidian(one(n.title))}`, "", n.md, "");
  if (g.cards.length) out.push("## Cards", "", ...g.cards.flatMap((c) => { const q = question(c); return [`> [!question]- ${obsidian(one(q.ask))}`, quote(obsidian(q.answer)), ""]; }));
  if (g.actions.length) out.push("## Actions", "", ...g.actions.map((t) => `- [${t.done ? "x" : " "}] ${obsidian(one(t.text))}`), "");
  return out.join("\n").trimEnd() + "\n";
}

/** Logseq reads `key:: value` as a property wherever a line starts with it: a sign with no width keeps words words. */
const logseq = (s: string) => s.replace(/\[\[/g, "[\\[").replace(/#(?=[\p{L}_[])/gu, "\\#").replace(/^(\s*)(TODO|DOING|DONE|NOW|LATER|WAITING)\b/gm, "$1\\$2")
  .replace(/^(\s*[^\s:]+):: /gm, "$1:\u200b: ").replace(/^(\s*)([#>-])/gm, "$1\\$2");
/** One block, `depth` tabs in; its further lines go two spaces under the first. */
const block = (text: string, depth = 0) => {
  const tabs = "\t".repeat(depth);
  return `${tabs}- ${text.split("\n").filter((l) => l.trim()).join(`\n${tabs}  `)}`;
};

export function logseqPage(g: Group, link: Link): string {
  const s = g.source, out: string[] = [];
  if (s) {
    const prop = (k: string, v: string) => { if (v) out.push(`${k}:: ${one(v)}`); };
    prop("title", titleOf(s).replace(/[[\]#]/g, ""));
    prop("author", s.author);
    prop("source", s.url);
    prop("published", s.published.slice(0, 10));
    prop("tags", tagsOf(s).join(", "));
    prop("paperdesk", link(s.id));
    out.push("");
  }
  for (const m of g.marks) {
    out.push(block(logseq(m.text)));
    out.push(block(`Kind: ${logseq(one(m.label))}${m.tags.map((t) => ` #${tagWord(t)}`).join("")}`, 1));
    if (m.section) out.push(block(`Section: ${logseq(one(m.section))}`, 1));
    if (m.note) out.push(block(`Note: ${logseq(m.note)}`, 1));
    const back = s ? link(s.id, m.id) : "";
    if (back) out.push(block(`[Open](${back})`, 1));
  }
  for (const n of g.notes) out.push(block(logseq(one(n.title))), ...n.md.split(/\n{2,}/).map((p) => block(p, 1)));
  if (g.cards.length) out.push(block("Cards"), ...g.cards.flatMap((c) => { const q = question(c); return [block(logseq(q.ask), 1), block(logseq(q.answer), 2)]; }));
  if (g.actions.length) out.push(block("Actions"), ...g.actions.map((t) => block(`${t.done ? "DONE" : "TODO"} ${logseq(one(t.text))}`, 1)));
  return out.join("\n").trimEnd() + "\n";
}

/** Plain Markdown, the details as ordinary lines: Notion has no properties, callouts or block ids in it. */
export function plainPage(g: Group, link: Link): string {
  const s = g.source, out = [`# ${one(titleOf(s))}`, ""];
  if (s) {
    const about = [s.author && `Author: ${one(s.author)}`, s.url && `Source: ${s.url}`, s.published && `Published: ${s.published.slice(0, 10)}`,
      s.tags.length ? `Tags: ${s.tags.join(", ")}` : "", link(s.id) && `In Paperdesk: ${link(s.id)}`].filter(Boolean);
    if (about.length) out.push(about.join("  \n"), "");
  }
  if (g.marks.length) out.push("## Highlights", "");
  for (const m of g.marks) {
    out.push(quote(m.text), "", [one(m.label), m.section && one(m.section), ...m.tags.map((t) => `#${tagWord(t)}`)].filter(Boolean).join(" · "), "");
    if (m.note) out.push(`Note: ${m.note}`, "");
  }
  for (const n of g.notes) out.push(`## ${one(n.title)}`, "", n.md, "");
  if (g.cards.length) out.push("## Cards", "", ...g.cards.flatMap((c) => { const q = question(c); return [`**${one(q.ask)}**  `, q.answer, ""]; }));
  if (g.actions.length) out.push("## Actions", "", ...g.actions.map((t) => `- [${t.done ? "x" : " "}] ${one(t.text)}`), "");
  return out.join("\n").trimEnd() + "\n";
}

/** A table for a Notion database: one row for each highlight. */
export function notionCsv(b: Bundle, link: Link): string {
  const mdY = (at: number) => { const [y, m, d] = dateOf(at).split("-"); return `${m}/${d}/${y}`; };
  const rows = b.groups.flatMap((g) => g.marks.map((m) => [titleOf(g.source), g.source?.kind ?? "", g.source?.author ?? "", g.source?.url ?? "", g.source?.tags.join(", ") ?? "", mdY(m.created), m.text, m.note, m.label, g.source ? link(g.source.id, m.id) : ""]));
  return csv([["Name", "Type", "Author", "URL", "Tags", "Saved", "Highlight", "Note", "Kind", "Link"], ...rows]);
}

const md = (name: string, data: string): Out => ({ name, data, type: "text/markdown;charset=utf-8" });
/** One file for each item. */
export function markdownFiles(b: Bundle, app: "obsidian" | "logseq" | "notion", link: Link): Out[] {
  const used = new Set<string>();
  const write = app === "obsidian" ? obsidianNote : app === "logseq" ? logseqPage : plainPage;
  const files = b.groups.filter((g) => g.marks.length + g.notes.length + g.cards.length + g.actions.length).map((g) => md(`${safeName(titleOf(g.source), used)}.md`, write(g, link)));
  if (app === "notion" && b.groups.some((g) => g.marks.length)) files.push({ name: "Highlights database.csv", data: BOM + notionCsv(b, link), type: "text/csv;charset=utf-8" });
  return files;
}

// ── A version to read ──
export function readingText(b: Bundle): string {
  const out: string[] = [];
  for (const g of b.groups) {
    out.push(titleOf(g.source), g.source?.author ?? "", g.source?.url ?? "", "");
    for (const m of g.marks) out.push(`“${m.text}”`, m.section ? `(${m.label}, ${m.section})` : `(${m.label})`, m.note ? `Note: ${m.note}` : "", "");
    for (const n of g.notes) out.push(n.title, n.md, "");
    for (const c of g.cards) { const q = question(c); out.push(`Question: ${q.ask}`, `Answer: ${q.answer}`, ""); }
    for (const t of g.actions) out.push(`${t.done ? "Done" : "To do"}: ${t.text}`);
    out.push("", "");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

const inline = (n: PMNode): string => {
  if (n.type === "text") return (n.marks ?? []).reduce((s, m) => (m.type === "bold" ? `<b>${s}</b>` : m.type === "italic" ? `<i>${s}</i>` : m.type === "code" ? `<code>${s}</code>` : s), escapeHtml(n.text ?? ""));
  return n.type === "hardBreak" ? "<br>" : (n.content ?? []).map(inline).join("");
};
const TAG: Record<string, string> = { paragraph: "p", bulletList: "ul", orderedList: "ol", listItem: "li", blockquote: "blockquote", taskList: "ul", taskItem: "li", codeBlock: "pre" };
/** A note's Markdown as simple HTML. Whatever isn't a known block is kept as its words. */
const blocks = (n: PMNode): string => {
  const inner = (n.content ?? []).map((c) => (c.type === "text" || c.type === "hardBreak" ? inline(c) : blocks(c))).join("");
  if (n.type === "heading") return `<h3>${inner}</h3>`;
  const tag = TAG[n.type ?? ""];
  return tag ? `<${tag} dir="auto">${inner}</${tag}>` : inner || inline(n);
};

export function readingHtml(b: Bundle, heading = "From Paperdesk"): string {
  const out: string[] = [];
  const p = (s: string, cls = "") => `<p dir="auto"${cls ? ` class="${cls}"` : ""}>${escapeHtml(s).replace(/\n/g, "<br>")}</p>`;
  for (const g of b.groups) {
    const s = g.source;
    out.push(`<section${s?.lang ? ` lang="${escapeHtml(s.lang)}"` : ""}><h2 dir="auto">${escapeHtml(titleOf(s))}</h2>`);
    const about = [s?.author, s?.site].filter(Boolean).join(" · ");
    if (about) out.push(p(about, "about"));
    if (s?.url && /^https?:/i.test(s.url)) out.push(`<p class="about"><a href="${escapeHtml(s.url)}">${escapeHtml(s.url)}</a></p>`);
    for (const m of g.marks) out.push(`<figure><blockquote>${p(m.text)}</blockquote><figcaption>${escapeHtml([m.label, m.section].filter(Boolean).join(" · "))}</figcaption>${m.note ? p(m.note, "note") : ""}</figure>`);
    for (const n of g.notes) out.push(`<h3 dir="auto">${escapeHtml(n.title)}</h3>${blocks(markdownToDoc(n.md))}`);
    for (const c of g.cards) { const q = question(c); out.push(`<figure>${p(q.ask, "ask")}${p(q.answer)}</figure>`); }
    if (g.actions.length) out.push(`<ul>${g.actions.map((t) => `<li dir="auto">${escapeHtml(t.text)}${t.done ? " (done)" : ""}</li>`).join("")}</ul>`);
    out.push("</section>");
  }
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(heading)}</title>
<style>body{max-width:40em;margin:2em auto;padding:0 1.2em;font:18px/1.6 Georgia,serif}h1,h2,h3{font-family:system-ui,sans-serif;line-height:1.25}h2{margin-top:2.5em;break-after:avoid}
blockquote{margin:0;padding-inline-start:1em;border-inline-start:3px solid #999}figure{margin:1.4em 0;break-inside:avoid}figcaption,.about{color:#555;font:14px/1.5 system-ui,sans-serif}.ask{font-weight:700}
@media print{body{max-width:none;margin:0;font-size:11pt}a{color:inherit;text-decoration:none}}</style></head>
<body><h1>${escapeHtml(heading)}</h1>
${out.join("\n")}
</body></html>
`;
}
