// EPUB → one long item: the files of the book in order, a heading for each chapter, notes and links that still lead
// somewhere, small pictures. Nothing in the book is run or fetched; every piece goes through sanitizeArticle.
import { flat } from "../extract/text";
import { ReaderError } from "../types";
import { blockHtml, escAttr, escText, langOf, marked, roleOf, walk, type Block, type How } from "./blocks";
import { checkLock, readBook, type Entry } from "./book";
import { boldHeadings, chapter, holders, lettersIn, loose, scenes, takenBy, titleWords } from "./chapters";
import { collector, type Converted } from "./collect";
import { dropContents } from "./contents";
import { isEnd, isStart, sourceLine } from "./gutenberg";
import { languageOf, languageTag } from "./language";
import { layoutOf, looksOf, preparePage } from "./page";
import { coverOf, drawing, picturesIn, type Pictures } from "./pictures";
import type { Work } from "./steps";
import { attr, parsePage, resolve, textIn, titleFromName } from "./xml";
import type { Zip } from "./zip";

/** A stretch of the book: a line of the contents with what follows, or text that has no line there. */
interface Part { entry?: Entry; blocks: Block[]; id: (id: string) => string }

/** Stands for a file itself where ids are kept, for links to the file as a whole. */
const FILE = ".";

/** Finds out about each picture on a page first, so that the page can then be read in one go. */
async function picturesOn(page: Document, from: string, pics: Pictures): Promise<Map<Element, string>> {
  const out = new Map<Element, string>();
  for (const el of page.querySelectorAll("img, svg")) {
    if (el.parentElement?.closest("svg")) continue;
    const inner = el.tagName.toUpperCase() === "SVG" ? el.querySelector("image") : el;
    if (!inner) { out.set(el, drawing(el)); continue; }
    const at = resolve(from, attr(inner, "src") || attr(inner, "href")), alt = flat(el.getAttribute("alt") || el.querySelector("title")?.textContent);
    out.set(el, at ? await pics.tag(at.path, /^(image|img|picture|illustration|cover|\S+\.(jpe?g|png|gif|svg|webp))$/i.test(alt) ? "" : alt) : "");
  }
  return out;
}

/**
 * How deep each line of the contents goes: 0 for a chapter, more for what is nested in one. A part of the book ("Part
 * One", or a page with just its title) that only holds chapters doesn't count, so that chapters stay chapters.
 */
export function depths(contents: Entry[], parts: Part[]): Map<Entry, number> {
  const own = new Map<Entry, number>(), out = new Map<Entry, number>();
  let last: Entry | undefined;
  for (const p of parts) { last = p.entry ?? last; if (last) own.set(last, (own.get(last) ?? 0) + lettersIn(p.blocks)); }
  const held = contents.map((entry, at) => {
    let under = 0, nested = 0;
    for (let k = at + 1; k < contents.length && contents[k].depth > entry.depth; k++) { under += own.get(contents[k]) ?? 0; if (contents[k].depth === entry.depth + 1) nested++; }
    return { entry, own: own.get(entry) ?? 0, under, nested };
  });
  const all = [...own.values()].reduce((a, b) => a + b, 0), holding = new Set<Entry>();
  for (const depth of new Set(contents.map((e) => e.depth))) for (const h of holders(held.filter((x) => x.entry.depth === depth), all)) holding.add(h.entry);
  const above: { depth: number; under: number }[] = [];
  contents.forEach((e, i) => {
    while (above.length && above[above.length - 1].depth >= e.depth) above.pop();
    const depth = above.at(-1)?.under ?? 0;
    out.set(e, depth);
    // A line without any text of its own gets no heading either.
    if (contents[i + 1]?.depth > e.depth) above.push({ depth: e.depth, under: holding.has(e) || !own.has(e) ? depth : depth + 1 });
  });
  return out;
}

export async function epubToResult(zip: Zip, file: File, work: Work): Promise<Converted> {
  await checkLock(zip);
  const book = await readBook(zip), pics = picturesIn(zip), out = collector(work), total = book.files.length, lang = languageTag(book.lang);
  const css = (await Promise.all(book.styles.slice(0, 20).map((s) => textIn(zip, s)))).join("\n"), looks = looksOf(css);
  const number = new Map(book.files.map((f, i) => [f, i + 1]));
  const place = (n: number, id: string) => (id && id !== FILE ? `c${n}-${id.replace(/[^\p{L}\p{N}_.:-]+/gu, "_")}` : `c${n}`);
  // Contents with a single line ("Start"), or that only name files, say nothing about the chapters.
  const useful = book.contents.filter((e) => !/\.x?html?$/i.test(e.title)), contents = useful.length > 1 || total < 3 ? useful : [];
  const places = new Set(contents.map((e) => place(number.get(e.path) ?? 0, e.hash))), titles = new Set(contents.map((e) => titleWords(e.title).join(" ")));
  const name = titleWords(book.title).join(" "), known = new Set(titleWords(`${book.title} ${book.people} ${book.publisher} by a an and the novel story written edited translated illustrated`));
  const parts: Part[] = [], late: Part[] = [];
  // Chapters the contents name that turn out to have nothing in them count as missing too.
  let begun = false, over = false, missing = book.missing;

  for (const [i, path] of book.files.entries()) {
    work.say(`Chapter ${i + 1} of ${total}`, i + 1, total);
    if (over || path === book.contentsPage) continue;
    const page = parsePage(await textIn(zip, path)), n = i + 1;
    await work.step();
    // Before anything is taken off it: notices and lists of contents that are left out on purpose are not missing.
    const blank = !/\p{L}/u.test(page.body.textContent ?? "") && !page.querySelector("img, svg");
    preparePage(page);
    const pictures = await picturesOn(page, path, pics), id = (s: string) => place(n, s);
    const how: How = {
      id, lang, picture: (el) => pictures.get(el) ?? "",
      link(href) {
        const at = resolve(path, href), to = at && number.get(zip.find(at.path));
        return to ? `#${place(to, at.hash)}` : at || !/^(https?|mailto):/i.test(href.trim()) ? "" : href.trim();
      },
      // A page may bring style rules of its own.
      ...looks, layout: layoutOf([css, ...[...page.querySelectorAll("style")].map((s) => s.textContent)].join("\n")),
    };
    let blocks: Block[] = [];
    // A whole file of the book can be in another language than the rest.
    const own = langOf(page.body, how) ?? langOf(page.documentElement, how);
    for (const b of walk(page.body, how, [FILE])) { blocks.push(marked(b, own, how)); if (blocks.length % 25 === 0) await work.step(); }
    const start = blocks.findIndex((b) => isStart(b.text)), end = blocks.findIndex((b) => isEnd(b.text));
    if (end >= 0) { over = true; blocks = blocks.slice(0, end); }
    blocks = scenes(dropContents(blocks.slice(start + 1), places, titles));
    if (!contents.length) boldHeadings(blocks);
    const letters = lettersIn(blocks), shown = blocks.filter((b) => b.html.includes("<img")), entries = contents.filter((e) => e.path === path), names = `${path} ${roleOf(page.body)} ${entries[0]?.title ?? ""}`;
    const isCover = i < 5 && (/cover|title/i.test(names) || shown.every((b) => b.html.includes(`data-asset="${escAttr(book.cover)}"`)));
    if (blank && entries.length) missing++;
    if (!letters && (!shown.length || isCover)) continue;
    // A title page says what stands above the text anyway.
    if (!begun && letters && letters < 500 && i < 8 && titleWords(blocks.map((b) => b.text).join(" ")).every((w) => known.has(w))) continue;
    // The legal page goes to the back, so that a book opens where it begins.
    const legal: boolean = !begun && letters < 9000 && /copyright|imprint/i.test(names);
    begun ||= !legal && letters > 1500;
    (legal ? late : parts).push(...split(blocks, entries, id));
  }

  // Once more through all of it, now that it is known how long each part is.
  const depth = depths(contents, parts);
  let rank = 0;
  for (const p of [...parts, ...late]) {
    if (p.entry && parts.length > 1 && lettersIn(p.blocks) < 80 && titleWords(p.entry.title).join(" ") === name) continue;
    const done = p.entry ? chapter(p.entry.title, depth.get(p.entry) ?? 0, p.blocks) : loose(p.blocks, rank, parts.length === 1);
    if (done.own && !depth.get(p.entry!)) rank = done.own;
    for (const b of done.blocks) await out.add(blockHtml(b, p));
  }
  if (book.gutenberg) await out.add(`<p>${escText(sourceLine(book.gutenberg))}</p>`);
  const { html, text, words } = await out.finish();
  if (!words || (words < 30 && html.includes("<img"))) throw new ReaderError("no-article", "This book has no words Paperdesk can read, only pictures. It needs an app for picture books.");
  const { html: filled, left } = await pics.fill(html, text, work), lost = pics.lost();
  return {
    result: {
      title: book.title || titleFromName(file.name), author: book.author, siteName: book.publisher, published: book.published, url: "", html: filled, text, words,
      leadImage: book.cover ? await coverOf(zip, book.cover) : "", previewOnly: false, extractor: "epub", lang: languageOf(book.lang, text) || undefined,
      notes: [
        ...(missing ? [missing === 1 ? "One chapter is missing in this file." : `${missing} chapters are missing in this file.`] : []),
        ...(zip.names.some((n) => /\.smil$/i.test(n)) ? ["This book brings its own narration. Keep the original file to hear it."] : []),
        ...(lost ? [lost === 1 ? "One picture couldn’t be shown, so it was left out." : `${lost} pictures couldn’t be shown, so they were left out.`] : []),
      ],
    },
    summary: book.summary, tags: book.tags, genre: book.fiction ? "Fiction" : "", left,
  };
}

/** Cuts a file where the contents say a chapter begins. What comes before the first of them has no entry. */
function split(blocks: Block[], entries: Entry[], id: (id: string) => string): Part[] {
  const has = (b: Block, hash: string) => b.ids.includes(hash) || b.html.includes(` id="${escAttr(id(hash))}"`);
  const same = (a: string, b: string) => { const x = ` ${titleWords(a).join(" ")} `, y = ` ${titleWords(b).join(" ")} `; return x.includes(y) || y.includes(x); };
  const marks = entries.flatMap((entry) => {
    let at = entry.hash ? blocks.findIndex((b) => has(b, entry.hash)) : 0;
    if (at < 0) return entries.length === 1 ? [{ entry, at: 0 }] : [];
    // The place may be just after the heading it belongs to.
    if (blocks[at]?.kind !== "h" && blocks[at - 1]?.kind === "h" && same(entry.title, blocks[at - 1].text)) at--;
    return [{ entry, at }];
  }).sort((a, b) => a.at - b.at);
  // "Part One" and its "Chapter 1" often lead to the same place: each gets its own heading there.
  marks.forEach((m, i) => { const next = marks[i + 1]; if (next && next.at <= m.at) next.at = m.at + takenBy(m.entry.title, blocks.slice(m.at)); });
  const parts: Part[] = marks.map((m, i) => ({ entry: m.entry, blocks: blocks.slice(m.at, marks[i + 1]?.at), id })), before = blocks.slice(0, marks[0]?.at);
  return before.length ? [{ blocks: before, id }, ...parts] : parts;
}
