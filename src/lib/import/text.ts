// Plain text → a reading item. There are no headings or paragraphs in it, only lines: text-lines.ts puts those back
// together, text-headings.ts finds the chapters. Books from Project Gutenberg lose their notice and licence.
import { leadingName, mayBeByline, nameAfterBy } from "../extract/byline";
import { flat } from "../extract/text";
import { blockHtml, escText, GAP, SAME_IDS, whole, type Block } from "./blocks";
import { loose, scenes, titleWords } from "./chapters";
import { collector, type Converted } from "./collect";
import { cutGutenberg, sourceLine } from "./gutenberg";
import { guessLanguage } from "./language";
import type { Work } from "./steps";
import { isTitleLine, outline, type Part } from "./text-headings";
import { columnsIn, countLines, groupsOf, isProse, isVerse, joinLines, layoutOf, listIn, type Group } from "./text-lines";
import { titleFromName } from "./xml";

// ── Title and author ─────────────────────────────────────────────────

/** "Dear Sam" belongs to the letter, also when it becomes its title. */
const GREETING = /^(dear|hi|hello|hey|good (morning|afternoon|evening)|liebe[rs]?|hallo|sehr geehrte[rs]?|chère?s?|bonjour|querid[oa]s?|hola|car[oai]|ciao|प्रिय|नमस्ते|नमस्कार)(?![\p{L}\p{M}])/iu;

/** Who wrote it and what it is called, from the first lines. Lines that say nothing else are taken out. */
function nameOf(parts: Part[], file: File, lang: string): { title: string; author: string; parts: Part[] } {
  const said = (name: string) => { for (const p of parts.slice(0, 4)) for (const l of p.group.lines) { const m = new RegExp(`^${name}:\\s*(.+)$`, "i").exec(l.trim()); if (m) return { value: flat(m[1]), part: p }; } return null; };
  const title = said("title"), author = said("author");
  if (title) return { title: title.value, author: author?.value ?? "", parts: parts.filter((p) => !(p === title.part && p.group.lines.every((l) => /^\w+:/.test(l.trim())))) };
  const [first, second] = parts, line = flat(first?.group.lines[0]), fromName = titleFromName(file.name), single = first?.group.lines.length === 1, sure = first?.kind === "h" && (first.found.sure || first.found.n > 0) && !/^={3,}$/.test(first.group.lines[1]?.trim() ?? "");
  const under = first?.group.lines[1] ?? "", pair = first?.group.lines.length === 2;
  let by = nameAfterBy(under, lang) || (single && second?.group.lines.length === 1 ? nameAfterBy(second.group.lines[0], lang) : "");
  // A next line that goes on in small letters makes it a verse. In a title and one more line, a job isn't part of the name.
  if (!single && /^\s*\p{Ll}/u.test(first?.group.lines[2] ?? "")) by = "";
  if (pair && /,.*\b(writer|editor|reporter|correspondent|columnist|contributor|translator|professor|critic)\b/i.test(by)) by = "";
  const loose = !by && pair ? leadingName(under, lang) : null, name = by || loose?.name || "";
  if (!line || sure || !isTitleLine(line) || (!single && !name && first.kind !== "h")) return { title: fromName, author: "", parts };
  // Several such lines near the top say who wrote which piece: then they all stay, and nobody wrote the whole.
  const several = parts.slice(0, 10).flatMap((p) => p.group.lines.slice(0, 2)).filter((l) => mayBeByline(l, lang)).length > 1;
  // Only the title and the author's line leave; a line that says more than the name stays with what is under it.
  const takes = !several && !!name && (!!by || !!loose?.whole), rest = single ? [] : first.group.lines.slice(takes ? 2 : 1);
  const kept: Part[] = rest.length ? [{ kind: "lines", group: { ...first.group, lines: rest } }] : [];
  return { title: line, author: several ? "" : flat(name), parts: GREETING.test(line) ? parts : [...kept, ...parts.slice(single && takes ? 2 : 1)] };
}

/** What stands above a Gutenberg text besides the text: its title and author once more, and who typed it. */
function dropFront(parts: Part[], title: string, author: string): Part[] {
  const known = new Set(titleWords(`${title} ${author} by the a an and of illustrated edition`));
  const isFront = (p: Part) => {
    const t = flat(p.group.lines.join(" "));
    return /^(produced|e-?text prepared|transcribed|this etext|\[?illustrat(ed|ion)\]?)\b/i.test(t) || (/^_?by\b/i.test(t) && t.length < 100) || (t.length < 300 && titleWords(t).every((w) => known.has(w)));
  };
  const begins = parts.findIndex((p) => !isFront(p));
  return parts.slice(Math.max(0, begins));
}

// ── The whole ────────────────────────────────────────────────────────

export async function textToItem(raw: string, file: File, work: Work): Promise<Converted> {
  work.say("Reading the text");
  const all = raw.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").replace(/\f/g, "\n\n").replace(/\t/g, "    ").replace(/[\u00ad\u200b\u2060]/g, "").replace(/\u00a0/g, " "), gutenberg = cutGutenberg(all), text = gutenberg?.text ?? all;
  await work.step();
  const groups = groupsOf(text), { width, each } = layoutOf(groups), adjoining = groups.length < countLines(groups) / 3;
  await work.step();
  let vocabulary: Set<string> | null = null;
  const known = (word: string) => (vocabulary ??= new Set(text.slice(0, 3_000_000).toLowerCase().match(/[\p{L}\p{M}]+/gu))).has(word.toLowerCase());
  // _Words between low lines_ were in italics. In other texts than Gutenberg's that has to be seen a few times.
  const slants = !!gutenberg || (text.slice(0, 200_000).match(/(?<![\p{L}\p{N}_])_[^_\n]{2,60}_(?![\p{L}\p{N}_])/gu) ?? []).length > 2;
  const say = (t: string) => {
    const s = escText(gutenberg ? t.replace(/(?<!-)--(?!-)/g, "—") : t);
    return slants ? s.replace(/(^|[^\p{L}\p{N}_])_([^_]{1,4000}?)_(?![\p{L}\p{N}_])/gu, "$1<em>$2</em>") : s;
  };
  const together = (lines: string[]) => say(flat(joinLines(lines, known)));

  const blocksOf = (group: Group, before: Group | undefined): Block[] => {
    const { lines, gap } = group, special = listIn(lines, together) ?? columnsIn(lines), p = (html: string, own: string[]): Block => ({ kind: "p", level: 0, html, text: flat(own.join(" ")), ids: [] });
    if (special) return [special];
    // Where every line is a paragraph, an empty line is a pause in the story. Elsewhere it takes several.
    const pause = gap > (each && adjoining ? 0 : 3) && isProse(group) && isProse(before) ? [GAP] : [];
    if (each) return [...pause, ...lines.map((l) => p(say(flat(l)), [l]))];
    const html = isVerse(lines, width) ? say(lines.map(flat).join("\n")).replace(/\n/g, "<br>") : together(lines), set = width && lines.length > 1 && lines.every((l) => /^ {2,}/.test(l));
    return [...pause, set ? whole(`<blockquote><p>${html}</p></blockquote>`, lines.join("\n")) : p(html, lines)];
  };

  const parts = outline(groups, each);
  await work.step();
  const named = gutenberg?.title ? { title: gutenberg.title, author: gutenberg.author, parts: dropFront(parts, gutenberg.title, gutenberg.author) } : nameOf(parts, file, guessLanguage(text));
  const blocks: Block[] = [];
  for (const [i, p] of named.parts.entries()) {
    const before = named.parts[i - 1];
    if (p.kind === "h") blocks.push({ kind: "h", level: p.found.level, html: say(p.text), text: p.text, ids: [] });
    else if (!(gutenberg && /^\W*Illustration\W*$/i.test(p.group.lines.join(" ")))) blocks.push(...blocksOf(p.group, before?.kind === "h" ? undefined : before?.group));
    await work.step();
  }
  const out = collector(work);
  for (const b of loose(scenes(blocks), 0, true).blocks) await out.add(blockHtml(b, SAME_IDS));
  if (gutenberg) await out.add(`<p>${escText(sourceLine(gutenberg.number))}</p>`);
  const { html, text: words, words: count } = await out.finish();
  return {
    result: { title: named.title, author: named.author, siteName: gutenberg ? "Project Gutenberg" : file.name, published: "", url: "", html, text: words, words: count, leadImage: "", previewOnly: false, extractor: "text", lang: guessLanguage(words) || undefined, notes: [] },
    summary: "", tags: [], genre: "", left: 0,
  };
}
