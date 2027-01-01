// Chapter headings in plain text, which only their words and their place give away: "CHAPTER ONE", "Part II",
// "अध्याय ३", "第三章", "IV.", "PREFACE", or a line that the text's own list of contents has too.
import { flat } from "../extract/text";
import { fold } from "../search";
import { joinTitle, titleWords } from "./chapters";
import { isProse, type Group } from "./text-lines";

const set = (s: string) => new Set(s.split(" "));
/** Words that number the large parts of a book, and those that number its chapters (without accents). */
const PARTS = set("part book volume vol partie livre tome teil buch band parte libro livro tomo deel boek del bok czesc ksiega kisim часть книга том भाग खंड खण्ड पर्व काण्ड ভাগ খণ্ড ભાગ பகுதி భాగం ಭಾಗ ഭാഗം ਭਾਗ جلد حصہ");
const CHAPTERS = set("chapter chap letter act scene canto stave section lesson sermon fable tale chapitre kapitel capitulo capitolo hoofdstuk kapittel rozdzial bolum bab глава अध्याय पाठ परिच्छेद प्रकरण सर्ग অধ্যায় পরিচ্ছেদ અધ્યાય அத்தியாயம் అధ్యాయం ಅಧ್ಯಾಯ അധ്യായം ਅਧਿਆਇ باب فصل פרק κεφαλαιο 제");
/** What stands before and after the chapters. */
const ALONE = set("prologue epilogue preface foreword introduction afterword conclusion appendix postscript dedication acknowledgements acknowledgments notes glossary bibliography contents prolog epilog vorwort nachwort einleitung anhang inhalt avant-propos postface prologo epilogo prefacio introduccion introducao introduzione conclusion prefazione voorwoord forord предисловие пролог эпилог введение प्रस्तावना भूमिका उपसंहार परिचय ভূমিকা");
const ORDINAL = set("first second third fourth fifth sixth seventh eighth ninth tenth last erster erstes zweiter zweites drittes viertes premier premiere deuxieme troisieme primera primero segunda segundo tercera primo prima seconda पहला दूसरा तीसरा चौथा पांचवा पांचवां छठा सातवां आठवां नौवां दसवां पहले दुसरे तिसरे एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह प्रथम द्वितीय तृतीय চতুর্থ প্রথম দ্বিতীয় তৃতীয়");
const CJK = /^第\s*[\d０-９一二三四五六七八九十百千〇零两]{1,6}\s*([部卷篇编編]|[章回节節话話集])/;

export interface Heading {
  /** 1 for a part, 2 for a chapter, 3 for one that is only a number or in capitals. */
  level: 1 | 2 | 3;
  /** Numbered ones ("IV", "12. The Storm") count only when there are several in order; those in capitals when they aren't everywhere. */
  sure: boolean;
  n: number;
  /** Has a title of its own behind the number? */
  titled: boolean;
}

const startsSmall = (s: string) => /^\W*\p{Ll}/u.test(s);
/** What stands behind the first `n` words of a line. */
const after = (line: string, n: number) => line.trim().split(/[\s:.,–—-]+/).slice(n).join(" ");
export const isShouted = (s: string) => /\p{Lu}{3}/u.test(s) && !/\p{Ll}/u.test(s);
const isShort = (line: string) => line.length <= 90 && line.split(/\s+/).length <= 14;

/** Could this line be a heading? It is one only if it stands by itself, which the caller sees to. */
export function headingIn(raw: string): Heading | null {
  const line = raw.trim(), words = titleWords(line), first = fold(words[0] ?? "");
  if (!words.length || !isShort(line)) return null;
  const cjk = CJK.exec(line);
  if (cjk) return { level: /[部卷篇编編]/.test(cjk[1]) ? 1 : 2, sure: true, n: 0, titled: line.length > cjk[0].length + 1 };
  const level = (w: string) => (PARTS.has(w) ? 1 : CHAPTERS.has(w) ? 2 : 0), isNumber = (w: string | undefined) => !!w && (/^\p{N}+$/u.test(w) || ORDINAL.has(w));
  // "Chapter 4", "Chapter the First", "1. Kapitel", "Erstes Kapitel"
  const at = level(first) && isNumber(words[1]) ? 2 : level(first) && words[1] === "the" && isNumber(words[2]) ? 3 : isNumber(first) && level(fold(words[1] ?? "")) ? 2 : 0;
  if (at) {
    const rest = after(line, at), of = level(first) || level(fold(words[1] ?? ""));
    // "Chapter one was the hardest to write." is a sentence.
    return startsSmall(rest) ? null : { level: of === 1 ? 1 : 2, sure: true, n: 0, titled: words.length > at };
  }
  const shouts = isShouted(line);
  // "Preface", "PREFACE TO THE THIRD EDITION." or "Introduction by the author", but not "Notes were taken."
  if (ALONE.has(first) && (words.length === 1 || shouts || (words.length < 8 && !/[.,;:!?]$/.test(line) && (/^(to|by|of|and)\s/.test(after(line, 1)) || !startsSmall(after(line, 1)))))) return { level: 2, sure: true, n: 0, titled: true };
  const numbered = /^\W*(\d{1,3}|[IVXLC]{1,8})(?:[.):]\s*|\s+[–—-]\s+|\s*$)(.*)$/.exec(line);
  if (numbered && /^\d+$/.test(words[0]) && !startsSmall(numbered[2]) && !/[,;]$/.test(line) && (!numbered[2] || shouts || !/[.!?]$/.test(line))) return { level: numbered[2] ? 2 : 3, sure: false, n: Number(words[0]), titled: !!numbered[2] };
  // Names under letters are in capitals too, but in quotation marks.
  if (shouts && line.length > 3 && line.length < 70 && !/^["“”‘'_[]|[,;:]$|^\W*(the end|finis|end|page)\W*$/i.test(line)) return { level: 3, sure: false, n: 0, titled: true };
  return null;
}

/** Could a line be the title of the chapter whose number stands above it? */
export const isTitleLine = (line: string): boolean => {
  const s = line.trim();
  return s.length > 1 && s.length <= 80 && !/^["'“”‘’«—-]/.test(s) && (/[\p{L}\p{M}\p{N})?!]$/u.test(s) || (isShouted(s) && !/[,;]$/.test(s)));
};

// ── The text as a whole ──────────────────────────────────────────────

/** A part of the text on its way: a heading, several headings at once (a list of contents), or lines to read. */
export type Part = { kind: "h"; text: string; found: Heading; group: Group } | { kind: "list" | "lines"; group: Group };

/** "CHAPTER XVI" with a title so long that it takes a few lines itself: the title, or "" when the lines are something else. */
function longTitle(lines: string[]): string {
  const rest = lines.slice(1), title = flat(rest.join(" ")), found = headingIn(lines[0]);
  const fits = !!found?.sure && !found.titled && rest.length > 1 && rest.length < 4 && title.length < 220 && !rest.some((l) => { const h = headingIn(l); return h?.sure || h?.n; });
  return fits && !startsSmall(title) && (isShouted(title) || !/[.,;:]$/.test(title)) ? title : "";
}

/** A heading may stand right above its text, with no empty line between. `each`: every line is a paragraph. */
function headingsApart(group: Group, each: boolean): Group[] {
  const { lines, gap } = group, first = headingIn(lines[0]), rest = lines.slice(1), second = rest[0] ?? "";
  if (!each) {
    const stands = first?.sure && flat(rest.join(" ")).length > 120 && !longTitle(lines) && (!first.titled || isShouted(lines[0]) || lines[0].length < second.length * 0.6);
    return stands ? [{ lines: [lines[0]], gap }, { lines: rest, gap: 0 }] : [group];
  }
  const out: Group[] = [];
  let open = false;
  lines.forEach((l, i) => {
    const heading = !!headingIn(l);
    if (heading || !open) out.push({ lines: [l], gap: i ? 0 : gap }); else out[out.length - 1].lines.push(l);
    open = !heading;
  });
  return out;
}

export function partOf(group: Group): Part {
  // The end of a note in brackets ("[Illustration: …]") can hang on to a heading.
  const { lines } = group, first = /^[^[]*\]$/.test(lines[0]) ? lines[0].slice(0, -1) : lines[0], second = lines[1], found = headingIn(first), under = lines.length === 2 && /^\s*([=\-~*_])\1{2,}\s*$/.exec(second), title = longTitle(lines);
  if (under && first.length < 100) return { kind: "h", text: flat(first), found: { level: under[1] === "=" ? 1 : 2, sure: true, n: 0, titled: true }, group };
  if (found && title) return { kind: "h", text: joinTitle(flat(first), title), found: { ...found, titled: true }, group };
  if (lines.length > 2 && lines.filter((l) => headingIn(l)).length > lines.length * 0.7) return { kind: "list", group };
  if (found && lines.length === 1) return { kind: "h", text: flat(first), found, group };
  if (found && lines.length === 2 && isTitleLine(second) && (!found.titled || isShouted(first + second))) return { kind: "h", text: found.titled ? flat(`${first} ${second}`) : joinTitle(flat(first), flat(second)), found: { ...found, titled: true }, group };
  return { kind: "lines", group };
}

const CONTENTS = /^\W*(table of contents|contents|inhalt(sverzeichnis)?|table( des matières)?|sommaire|[íi]ndice|sumário|inhoud|spis treści|содержание|оглавление|innehåll|indhold|विषय[- ]?सूची|अनुक्रम(णिका)?)\W*$/iu;

/** Takes out the text's own list of contents, once it has told what the chapters are called. */
function takeContents(parts: Part[]): Part[] {
  // Page numbers behind dots or a wide gap don't belong to a title.
  const key = (l: string) => titleWords(l.replace(/(\s*[.·…_]{2,}\s*|\s{3,})\d{1,4}\s*$/, "")), full = (l: string) => key(l).slice(0, 8).join(" ");
  const places = new Map<string, number[]>(), drop = new Set<Part>();
  parts.forEach((p, i) => {
    if (p.group.lines.length > 2) return;
    const next = parts[i + 1]?.group.lines ?? [];
    for (const k of new Set([p.group.lines.join(" "), p.group.lines[0], ...(p.kind === "h" && !p.found.titled && next.length === 1 ? [`${p.text} ${next[0]}`] : [])].map(full))) places.set(k, [...(places.get(k) ?? []), i]);
  });
  // "Chapter 2. A Storm" in the list may be only "Chapter 2" above the text.
  const again = (l: string, i: number) => places.get(full(l))?.find((at) => at > i) ?? places.get(key(l).slice(0, 2).join(" "))?.find((at) => at > i);
  for (let i = 0; i < parts.length; i++) {
    const titled = parts[i].group.lines.length === 1 && CONTENTS.test(parts[i].group.lines[0]), from = titled ? i + 1 : i, found: number[] = [];
    let end = from;
    // The list ends where the first of its lines leads to.
    for (let k = from, misses = 0; k < Math.min(parts.length, found[0] ?? Infinity) && misses < 2 && (titled || parts[k].kind !== "lines"); k++) {
      const { lines } = parts[k].group, before = found.length;
      for (const l of lines) { const at = again(l, Math.max(k, found.at(-1) ?? 0)) ?? again(l, k); if (at !== undefined) found.push(at); }
      if ((found.length - before) * 2 >= lines.length) { end = k + 1; misses = 0; } else misses++;
    }
    if (found.length < (titled ? 2 : 4)) continue;
    parts.slice(i, end).forEach((p) => drop.add(p));
    for (const at of found) {
      const p = parts[at], text = flat(p.group.lines.join(" "));
      if (at >= end && p.kind !== "list") parts[at] = { kind: "h", text: p.kind === "h" ? p.text : text, found: p.kind === "h" ? { ...p.found, sure: true, level: p.found.level === 1 ? 1 : 2 } : { level: 2, sure: true, n: 0, titled: true }, group: p.group };
    }
    i = end - 1;
  }
  return parts.filter((p) => !drop.has(p));
}

/** "The letter", "A lesson": words that begin such a line are not numbers. */
const ARTICLES = set("the a an his her my our their this that no one le la les un une el los der die das ein eine il lo");

/** The word for "chapter" or "part" a short line that stands by itself starts with, or has in second place ("Глава первая", "Zweites Kapitel"). */
function chapterWord(line: string): { key: string; level: 1 | 2 } | null {
  const text = line.trim(), words = titleWords(text).map(fold), at = [0, 1].find((i) => PARTS.has(words[i] ?? "") || CHAPTERS.has(words[i] ?? ""));
  if (at === undefined || words.length < 2 || words.length > 6 || text.length > 60 || /[.!?,;]$/.test(text) || (at ? ARTICLES.has(words[0]) : startsSmall(after(text, 1)))) return null;
  return { key: `${at} ${words[at]}`, level: PARTS.has(words[at]) ? 1 : 2 };
}

/** Numbers in words are written in more ways than can be listed: three lines alike in this are chapters, whatever their number. */
function alike(parts: Part[]): void {
  const found = parts.map((p) => (p.group.lines.length === 1 && p.kind !== "list" ? chapterWord(p.group.lines[0]) : null)), texts = new Map<string, Set<string>>();
  found.forEach((f, i) => { if (f) texts.set(f.key, (texts.get(f.key) ?? new Set()).add(flat(parts[i].group.lines[0]))); });
  found.forEach((f, i) => { if (f && parts[i].kind === "lines" && texts.get(f.key)!.size > 2) parts[i] = { kind: "h", text: flat(parts[i].group.lines[0]), found: { level: f.level, sure: true, n: 0, titled: true }, group: parts[i].group }; });
}

/** Settles which of the possible headings are some: numbers have to go up one by one, capitals mustn't be everywhere. */
function settle(parts: Part[]): void {
  const heads = parts.flatMap((p, i) => (p.kind === "h" && !p.found.sure ? [{ p, i }] : [])), keep = new Set<Part>();
  // "I. A Scandal" and the bare "I." inside it are counted apart.
  for (const titled of [true, false]) {
    const some = heads.filter((x) => x.p.found.n && x.p.found.titled === titled), inTurn = some.filter((x, k) => x.p.found.n === 1 || x.p.found.n === (some[k - 1]?.p.found.n ?? 0) + 1);
    // Page numbers go up as well, but they fall in the middle of sentences.
    const cuts = inTurn.filter((x) => { const before = parts[x.i - 1]; return before?.kind === "lines" && /[\p{L}\p{M},-]$/u.test(before.group.lines.at(-1)!.trim()); }).length;
    if (inTurn.length > 2 && inTurn.length > some.length * 0.6 && cuts < inTurn.length / 3) for (const x of inTurn) keep.add(x.p);
  }
  // Capitals count once the text has begun: in front there are the names of printers and places.
  const begins = parts.findIndex((p) => (p.kind === "h" ? p.found.sure || keep.has(p) : flat(p.group.lines.join(" ")).length > 200)), chapters = keep.size > 0 || parts.some((p) => p.kind === "h" && p.found.sure);
  // Where the text begins with words to read, the heading right above them is the first chapter's.
  const from = parts[begins]?.kind === "lines" ? begins - 1 : begins, shouted = heads.filter((x) => !x.p.found.n && x.i >= from && begins >= 0), texts = parts.filter((p) => p.kind === "lines").length;
  if (chapters || (shouted.length > 1 && new Set(shouted.map((x) => x.p.text)).size > shouted.length * 0.7 && shouted.length < texts / 2)) for (const x of shouted) keep.add(x.p);
  for (const { p, i } of heads) if (!keep.has(p)) parts[i] = { kind: "lines", group: p.group };
}

/** The name of a chapter often stands a line or two below its number. */
function joinTitles(parts: Part[]): Part[] {
  return parts.filter((p, i) => {
    const above = parts[i - 1], below = parts[i + 1];
    if (above?.kind !== "h" || above.found.titled || (p.kind === "h" && (p.found.sure || p.found.n)) || p.group.lines.length > 1 || !isTitleLine(p.group.lines[0])) return true;
    if (!below || (below.kind === "lines" && below.group.lines.length === 1 && !isProse(below.group))) return true;
    above.text = joinTitle(above.text, flat(p.group.lines[0]));
    above.found = { ...above.found, titled: true };
    return false;
  });
}

/** The parts of a text: what is a heading in it, and what is there to read. */
export function outline(groups: Group[], each: boolean): Part[] {
  const parts = takeContents(groups.flatMap((g) => headingsApart(g, each)).map(partOf));
  alike(parts);
  settle(parts);
  return joinTitles(parts);
}
