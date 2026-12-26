// For Zotero: RIS with one note for each highlight (it keeps the most), or BibTeX.
import { escapeHtml, titleOf, type Bundle, type Group, type Mark } from "./base";

const one = (s: string) => s.replace(/\s+/g, " ").trim();
/** "Jane Doe" as "Doe, Jane": without the comma Zotero takes a name for an organisation's. */
function person(name: string): string {
  const parts = one(name).split(" ");
  return name.includes(",") || parts.length < 2 ? one(name) : `${parts.pop()}, ${parts.join(" ")}`;
}
export const authors = (s: string): string[] => s.split(/\s*(?:;|&|\band\b)\s*/).map((a) => a.trim()).filter(Boolean).map(person);
const note = (m: Mark) => `<blockquote>${escapeHtml(m.text).replace(/\s*\n\s*/g, "<br>")}</blockquote>${m.note ? `<p>${escapeHtml(m.note).replace(/\s*\n\s*/g, "<br>")}</p>` : ""}<p><i>${escapeHtml(one([m.label, m.section].filter(Boolean).join(" · ")))}</i></p>`;
const items = (b: Bundle): Group[] => b.groups.filter((g) => g.source);

export function ris(b: Bundle): string {
  return items(b).map((g) => {
    const s = g.source!, lines: [string, string][] = [["TY", s.kind === "book" ? "BOOK" : s.url ? "ELEC" : "GEN"], ["TI", titleOf(s)]];
    for (const a of authors(s.author)) lines.push(["AU", a]);
    if (s.kind !== "book") lines.push(["T2", s.site]);
    lines.push(["DA", /^\d{4}-\d\d-\d\d/.test(s.published) ? `${s.published.slice(0, 10).replace(/-/g, "/")}/` : ""]);
    lines.push(["LA", s.lang], ["UR", /^https?:/i.test(s.url) ? s.url : ""]);
    lines.push(["Y2", new Date(s.added).toISOString().slice(0, 19).replace("T", "/").replace(/-/g, "/")]);
    for (const m of g.marks) lines.push(["N1", note(m)]);
    for (const n of g.notes) lines.push(["N1", `<p><b>${escapeHtml(one(n.title))}</b></p><p>${escapeHtml(n.md).replace(/\n+/g, "<br>")}</p>`]);
    for (const t of s.tags) lines.push(["KW", one(t).replace(/;/g, ",")]);
    // Each value on one line, or a line inside it would be read as another field.
    return [...lines.filter(([, v]) => v).map(([k, v]) => `${k}  - ${one(v)}`), "ER  - ", ""].join("\r\n");
  }).join("\r\n");
}

const tex = (s: string) => one(s).replace(/[\\{}%#&_$~^]/g, (c) => (c === "\\" ? "\\textbackslash{}" : c === "~" ? "\\textasciitilde{}" : c === "^" ? "\\textasciicircum{}" : `\\${c}`));

export function bibtex(b: Bundle): string {
  return items(b).map((g, i) => {
    const s = g.source!, type = s.kind === "book" ? "book" : s.url ? "online" : "misc";
    const key = `${(authors(s.author)[0] ?? titleOf(s)).split(/[, ]/)[0].replace(/[^A-Za-z0-9]/g, "") || "item"}_${i + 1}`;
    const fields: [string, string][] = [
      ["title", tex(titleOf(s))], ["author", authors(s.author).map(tex).join(" and ")],
      ["date", /^\d{4}-\d\d-\d\d/.test(s.published) ? s.published.slice(0, 10) : ""], ["url", /^https?:/i.test(s.url) ? s.url.replace(/[{}\s]/g, encodeURIComponent) : ""],
      ["urldate", new Date(s.added).toISOString().slice(0, 10)], ["language", tex(s.lang)],
      ["keywords", s.tags.map(tex).join("; ")], ["note", g.marks.map((m) => tex(m.note ? `“${m.text}” (${m.note})` : `“${m.text}”`)).join(" ")],
    ];
    return `@${type}{${key},\n${fields.filter(([, v]) => v).map(([k, v]) => `\t${k} = {${v}},`).join("\n")}\n}\n`;
  }).join("\n");
}
