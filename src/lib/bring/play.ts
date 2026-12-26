// Google Play Books writes one "Notes from …" document per book to Google Drive. Its words are in the person's
// language, so it is read by its shape: headings, then a table row per mark (icon, words, page).
import { looseDate } from "./dates";
import { all, attr, parsePage, parseXml, plainName } from "../import/xml";
import { clean, mark, oneLine, shelf } from "./text";
import { MOST_MARKS, emptyRead, type Mark, type Read } from "./types";

const COLOURS: Record<string, string> = { fde096: "yellow", c5e1a5: "mint", "93e3ed": "blue", ffb8a1: "coral" };
const BLOCKED = /^highlighted text cannot be displayed/i;

interface Para { text: string; fill: string }
type Block =
  | { at: "head"; level: number; text: string }
  | { at: "header"; lines: string[] }
  | { at: "entry"; paras: Para[]; page: string; url: string };

/** Turns the document's blocks into one book. */
function book(blocks: Block[], name: string): Read {
  const out = emptyRead(), books = shelf("play-books");
  let title = "", author = "", url = "", chapter = "";
  // Newer documents list everything twice (by colour, then by chapter): each top heading starts a list of its own.
  const lists: Mark[][] = [[]];
  for (const b of blocks) {
    if (b.at === "header") [title = "", author = ""] = b.lines;
    else if (b.at === "head" && b.level === 1) { lists.push([]); chapter = ""; }
    else if (b.at === "head") chapter = b.text;
    else {
      const list = lists[lists.length - 1];
      if (list.length >= MOST_MARKS) continue;
      const paras = b.paras.filter((p) => p.text);
      const quote = paras.filter((p) => p.fill), plain = paras.filter((p) => !p.fill);
      // The last line without colour is the date; what is left was typed by the person.
      const date = plain.pop();
      const words = clean(quote.map((p) => p.text).join("\n"));
      const blocked = BLOCKED.test(words) || (plain[0] && BLOCKED.test(plain[0].text));
      if (blocked && !words) plain.shift();
      const note = clean(plain.map((p) => p.text).join("\n"));
      if (b.url) url ||= b.url;
      list.push(mark({
        kind: words || blocked ? "highlight" : note ? "note" : "bookmark", text: blocked ? "" : words, note, cut: blocked ? "limit" : "",
        color: COLOURS[quote[0]?.fill] ?? "", chapter, place: b.page ? `Page ${b.page}` : "",
        order: list.length, created: looseDate(date?.text ?? ""),
      }));
    }
  }
  const marks = lists.reduce((a, b) => (b.length >= a.length ? b : a));
  if (!marks.length) return out;
  const id = /[?&]id=([\w-]{6,20})/.exec(url)?.[1];
  const fromName = name.replace(/\.\w+$/, "").replace(/^[^_“"]*(?:from|de)\s*[_“"]+\s*|\s*[_”"]+$/gi, "");
  books.book(title || fromName, author, id ? `https://play.google.com/books/reader?id=${id}` : "").marks.push(...marks);
  out.books = books.all();
  return out;
}

/** The Word form of the document: its two XML files. */
export function readPlayDocx(documentXml: string, relsXml: string, name: string): Read {
  const targets = new Map(all(parseXml(relsXml), "relationship").map((r) => [attr(r, "Id"), attr(r, "Target")]));
  const kids = (n: Element, local: string) => [...n.children].filter((c) => plainName(c) === local);
  const text = (n: Element) => oneLine(all(n, "t").map((t) => t.textContent).join(""));
  const fill = (n: Element) => all(n, "shd").map((s) => attr(s, "fill").toLowerCase()).find((f) => /^[0-9a-f]{6}$/.test(f) && f !== "ffffff") ?? "";
  const blocks: Block[] = [];
  const body = all(parseXml(documentXml), "body")[0];
  let header = false;
  for (const node of body ? [...body.children] : []) {
    if (plainName(node) === "p") {
      const level = /heading(\d)/i.exec(attr(all(node, "pstyle")[0], "val"))?.[1];
      if (level && text(node)) blocks.push({ at: "head", level: Number(level), text: text(node) });
    } else if (plainName(node) === "tbl") {
      if (!header) {
        header = true;
        blocks.push({ at: "header", lines: all(node, "p").map(text).filter(Boolean) });
        continue;
      }
      for (const row of all(node, "tr")) {
        const cells = kids(row, "tc");
        if (cells.length !== 3) continue;
        const link = all(cells[2], "hyperlink")[0];
        blocks.push({ at: "entry", paras: kids(cells[1], "p").map((p) => ({ text: text(p), fill: fill(p) })), page: text(cells[2]), url: (link && targets.get(attr(link, "id"))) || "" });
      }
    }
  }
  return book(blocks, name);
}

/** The "Web page" download of the same document: colours sit in its style sheet. */
export function readPlayHtml(html: string, name: string): Read {
  const doc = parsePage(html);
  const colours = new Map<string, string>();
  const css = [...doc.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  for (const [, cls, rules] of css.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) {
    const found = /background-color:\s*#([0-9a-f]{6})/i.exec(rules)?.[1].toLowerCase();
    if (found && found !== "ffffff") colours.set(cls, found);
  }
  const fill = (p: Element) => [p, ...p.querySelectorAll("[class]")].flatMap((e) => [...e.classList]).map((c) => colours.get(c)).find(Boolean) ?? "";
  const blocks: Block[] = [];
  let header = false;
  for (const el of doc.querySelectorAll("h1, h2, h3, table")) {
    if (el.tagName !== "TABLE") {
      if (!el.closest("table") && oneLine(el.textContent)) blocks.push({ at: "head", level: Number(el.tagName[1]), text: oneLine(el.textContent) });
    } else if (!header) {
      header = true;
      blocks.push({ at: "header", lines: [...el.querySelectorAll("h1, p")].map((p) => oneLine(p.textContent)).filter(Boolean) });
    } else {
      const rows = [...el.querySelectorAll("tr")].filter((r) => r.closest("table") === el);
      for (const row of rows) {
        const cells = [...row.children];
        if (cells.length !== 3) continue;
        blocks.push({
          at: "entry", paras: [...cells[1].querySelectorAll("p")].map((p) => ({ text: oneLine(p.textContent), fill: fill(p) })),
          page: oneLine(cells[2].textContent), url: decodeURIComponent(cells[2].querySelector("a")?.getAttribute("href") ?? ""),
        });
      }
    }
  }
  return book(blocks, name);
}

export const isPlayMarkdown = (text: string): boolean => /play\.google\.com\/books|^\| !\[[^\]]*\]\[image\d+\]/m.test(text) && /^\|.*\|$/m.test(text);

const DATE_END = /(\p{L}{3,}\.? \d{1,2},? \d{4}|\d{1,2}\.? (?:de )?\p{L}{3,}\.? (?:de )?\d{4}|\d{4}年\d{1,2}月\d{1,2}日)\s*$/u;

/** The Markdown download: a weaker form (no colours), kept for people who have only this. */
export function readPlayMarkdown(text: string, name: string): Read {
  const blocks: Block[] = [];
  const plain = (s: string) => oneLine(s.replace(/\\([\\`*_{}[\]()#+\-.!>~|"'=])/g, "$1"));
  let header = false;
  for (const line of text.split(/\r?\n/)) {
    const head = /^(#{1,3}) (.+)$/.exec(line);
    if (head) { blocks.push({ at: "head", level: head[1].length, text: plain(head[2].replace(/^\*|\*$/g, "")) }); continue; }
    if (!line.startsWith("|") || /^\|[\s:|-]+\|$/.test(line)) continue;
    let cell = line.slice(1, -1).trim();
    if (!header) {
      header = true;
      const title = /(?<!!)\*([^*]+)\*/.exec(cell)?.[1];
      if (title) { blocks.push({ at: "header", lines: [plain(title)] }); continue; }
    }
    const link = /\[(\w+)\]\((https?:[^)]+)\)\s*$/.exec(cell);
    if (link) cell = cell.slice(0, link.index).trim();
    cell = cell.replace(/!\[[^\]]*\]\[[^\]]*\]/g, "").trim();
    const date = DATE_END.exec(cell)?.[1];
    if (!date) continue;
    cell = cell.slice(0, cell.lastIndexOf(date)).trim();
    const quote = /^\*((?:\\.|[^*\\])+)\*/.exec(cell);
    const note = quote ? cell.slice(quote[0].length) : cell;
    blocks.push({
      at: "entry", page: link?.[1] ?? "", url: link?.[2] ?? "",
      paras: [{ text: quote ? plain(quote[1]) : "", fill: "?" }, { text: plain(note), fill: "" }, { text: date, fill: "" }],
    });
  }
  return book(blocks, name);
}
