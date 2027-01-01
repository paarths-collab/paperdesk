// How the lines of a plain text are laid out says a lot: lines that all end near the same place were broken by a
// program and belong together, short ones are verse, lines with dots or numbers are a list.
import { flat } from "../extract/text";
import { escText, whole, type Block } from "./blocks";

/** Lines with nothing between them. `gap` is how many empty lines stand above. */
export interface Group { lines: string[]; gap: number }
/** `width` is where lines were broken: 0 when they weren't. `each` is true when every line is a paragraph. */
export interface Layout { width: number; each: boolean }

/** How wide a line looks: signs above and below letters take no room. */
const wide = (l: string) => l.trimEnd().replace(/\p{M}/gu, "").length;
const firstWord = (l: string) => wide(/^\s*(\S*)/.exec(l)![1]);
/** Would the first word of the next line have fitted on this one, with room to spare? Then the line ends there on purpose. */
const endsEarly = (l: string, next: string, width: number, room = 0.12) => wide(l) + 1 + firstWord(next) < width * (1 - room);
const INDENT = /^(?: {2,}|\u3000)\S/;

export function groupsOf(text: string): Group[] {
  const out: Group[] = [];
  let lines: string[] = [], gap = 0;
  const close = () => { if (lines.length) { out.push({ lines, gap }); lines = []; gap = 0; } };
  for (const l of text.split("\n")) if (l.trim()) lines.push(l.trimEnd()); else { close(); gap++; }
  close();
  return splitIndents(out);
}

/** Older texts start a paragraph with an indent instead of an empty line. */
function splitIndents(groups: Group[]): Group[] {
  const starts = (g: Group) => g.lines.map((l, i) => i > 0 && INDENT.test(l) && !INDENT.test(g.lines[i - 1])), all = countLines(groups), found = groups.reduce((n, g) => n + starts(g).filter(Boolean).length, 0);
  if (found < 3 || found < groups.length || found > all * 0.6) return groups;
  return groups.flatMap((g) => {
    const at = starts(g), out: Group[] = [{ lines: [], gap: g.gap }];
    g.lines.forEach((l, i) => { if (at[i]) out.push({ lines: [], gap: 0 }); out[out.length - 1].lines.push(l); });
    return out;
  });
}
export const countLines = (groups: Group[]) => groups.reduce((n, g) => n + g.lines.length, 0);

export function layoutOf(groups: Group[]): Layout {
  // A few thousand lines are enough to see it, from a little way in.
  const from = Math.min(50, Math.floor(groups.length / 5)), inner = groups.slice(from, from + 1500).flatMap((g) => g.lines.slice(1).map((next, i) => ({ line: g.lines[i], next })));
  const lengths = inner.map((l) => wide(l.line)), width = [...lengths].sort((a, b) => a - b)[Math.floor(lengths.length * 0.95)] ?? 0;
  // In verse most lines start with a capital, in broken prose few do.
  const full = inner.filter((l) => !endsEarly(l.line, l.next, width)).length, capitals = inner.filter((l) => /^[^\p{L}]*\p{Lu}/u.test(l.next)).length;
  if (inner.length > 3 && width > 30 && width <= 130 && full > inner.length * 0.7 && capitals < inner.length * 0.7) return { width, each: false };
  return { width: 0, each: lengths.reduce((n, l) => n + l, 0) / Math.max(1, lengths.length) > 60 || groups.length < 3 };
}

/** Do these lines of a text with this layout keep their line breaks? With only two of them it has to be plain to see. */
export function isVerse(lines: string[], width: number): boolean {
  const next = lines.slice(1), early = next.filter((l, i) => endsEarly(lines[i], l, width, next.length > 1 ? 0.12 : 0.3)).length, small = next.filter((l) => /^[^\p{L}]*\p{Ll}/u.test(l)).length;
  return !width || (early * 2 > next.length && small * 2 <= next.length);
}

const HAN = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/;
/** Puts broken lines back together. `known` tells whether a word exists without its hyphen. */
export function joinLines(lines: string[], known: (word: string) => boolean): string {
  return lines.map((l) => l.trim()).reduce((a, b) => {
    const cut = /([\p{L}\p{M}]+)-$/u.exec(a), rest = /^[\p{Ll}\p{Lo}\p{M}]+/u.exec(b);
    if (cut && rest) return (known(cut[1] + rest[0]) ? a.slice(0, -1) : a) + b;
    return a + (/(--|—)$/.test(a) || (HAN.test(a.at(-1)!) && HAN.test(b[0])) ? "" : " ") + b;
  });
}

const BULLET = /^\s*([-*•])\s+(?=\S)/, NUMBER = /^\s*(\d{1,3})[.)]\s+(?=\S)/;
/** "- milk", "* eggs" or "1. Mix" on several lines → a list. Talk is written with dashes too, but it ends like sentences do. */
export function listIn(lines: string[], say: (l: string[]) => string): Block | null {
  const sign = BULLET.test(lines[0]) ? BULLET : NUMBER.test(lines[0]) ? NUMBER : null, items: string[][] = [];
  if (!sign) return null;
  for (const l of lines) if (sign.test(l)) items.push([l.replace(sign, "")]); else items.at(-1)!.push(l);
  const talk = lines[0].trim()[0] === "-" && items.filter((it) => /[.!?…”"]$/.test(it.at(-1)!.trim())).length * 2 > items.length, first = Number(NUMBER.exec(lines[0])?.[1] ?? 0);
  if (items.length < 2 || talk || (sign === NUMBER && lines.filter((l) => sign.test(l)).some((l, i) => Number(NUMBER.exec(l)![1]) !== first + i))) return null;
  const tag = sign === NUMBER ? "ol" : "ul";
  return whole(`<${tag}${first > 1 ? ` start="${first}"` : ""}>${items.map((it) => `<li>${say(it)}</li>`).join("")}</${tag}>`, lines.join("\n"));
}

/** Lines with wide holes in them are a table, which has to keep its columns. */
export function columnsIn(lines: string[]): Block | null {
  if (lines.length < 2 || lines.filter((l) => /\S {3,}\S/.test(l)).length <= lines.length * 0.6) return null;
  const indent = Math.min(...lines.map((l) => /^ */.exec(l)![0].length)), own = lines.map((l) => l.slice(indent)).join("\n");
  return whole(`<pre>${escText(own)}</pre>`, own);
}

/** A paragraph in the middle of a story, as opposed to a title or a date. */
export const isProse = (g: Group | undefined): boolean => !!g && flat(g.lines.join(" ")).length > 60;
