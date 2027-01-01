// How a Word file describes paragraphs away from the text itself: named styles ("heading 2", "Quote"), and lists,
// whose numbers are counted here the way Word counts them.
import { numbered } from "./blocks";
import { all, attr, plainName } from "./xml";

export const kids = (el: Element | undefined, name: string) => [...(el?.children ?? [])].filter((c) => plainName(c) === name);
export const kid = (el: Element | undefined, name: string): Element | undefined => kids(el, name)[0];
export const val = (el: Element | undefined, name: string) => attr(kid(el, name), "val");
/** A switch such as <w:b/>: on, unless it says otherwise. */
export const isOn = (props: Element | undefined, name: string) => { const e = kid(props, name); return !!e && !/^(0|false|off|none)$/.test(attr(e, "val")); };

export interface Style { name: string; level: number; num: Element | undefined; bold: boolean; slanted: boolean }

/** Looks styles up by their id. A style takes what it doesn't say itself from the one it is based on. */
export function readStyles(doc: Document): (id: string) => Style {
  const byId = new Map(all(doc, "style").map((s) => [attr(s, "styleId"), s])), done = new Map<string, Style>();
  const read = (id: string, seen = 0): Style => {
    const el = byId.get(id);
    if (!el || seen > 12) return { name: "", level: 0, num: undefined, bold: false, slanted: false };
    const known = done.get(id);
    if (known) return known;
    const under = read(val(el, "basedon"), seen + 1), props = kid(el, "ppr"), run = kid(el, "rpr"), name = val(el, "name").toLowerCase();
    const outline = val(props, "outlinelvl"), level = /^heading (\d)/.exec(name)?.[1] ?? (outline && Number(outline) < 9 ? Number(outline) + 1 : under.level);
    const style = { name: name || under.name, level: Math.min(6, Number(level)), num: kid(props, "numpr") ?? under.num, bold: isOn(run, "b"), slanted: isOn(run, "i") };
    done.set(id, style);
    return style;
  };
  return read;
}

/** One level of a list. `text` is its label ("%1." or "%1.%2"). Lists of the same `shape` count on from each other, unless one says where to `restart`. */
export interface ListLevel { kind: string; text: string; start: number; shape: string; restart: number }

const letter = (n: number) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s; return s; };
const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
const roman = (n: number) => ROMAN.reduce((s, [v, r]) => { for (; n >= v; n -= v) s += r; return s; }, "");
/** A number as a list writes it: "3", "c", "III". */
function figure(n: number, kind: string): string {
  const s = /roman/i.test(kind) ? roman(n) : /letter/i.test(kind) ? letter(n) : String(n);
  return kind.startsWith("upper") ? s.toUpperCase() : s;
}

export class Lists {
  private levels: (num: string, level: number) => ListLevel | undefined;
  private counts = new Map<string, number[]>();
  private begun = new Set<string>();

  constructor(doc: Document) {
    const shapes = new Map(all(doc, "abstractnum").map((a) => [attr(a, "abstractNumId"), new Map(kids(a, "lvl").map((l) => [Number(attr(l, "ilvl")), l]))]));
    const lists = new Map(all(doc, "num").map((n) => [attr(n, "numId"), { shape: val(n, "abstractnumid"), own: kids(n, "lvloverride") }]));
    this.levels = (num, level) => {
      const list = lists.get(num), l = shapes.get(list?.shape ?? "")?.get(level);
      return l && list && { kind: val(l, "numfmt"), text: val(l, "lvltext"), start: Number(val(l, "start") || 1), shape: list.shape, restart: Number(val(list.own.find((o) => attr(o, "ilvl") === String(level)), "startoverride") || 0) };
    };
  }

  /** The level a paragraph is at, or undefined when it isn't in a list. */
  at(num: string, level: number): ListLevel | undefined { return num && num !== "0" ? this.levels(num, level) : undefined; }

  /** Counts a paragraph of a numbered list. Gives its number at each level: [2, 1] for "2.1". */
  count(num: string, level: number, at: ListLevel): number[] {
    const n = this.counts.get(at.shape) ?? [], first = !this.begun.has(`${num}/${level}`);
    n[level] = first && at.restart ? at.restart : (n[level] ?? at.start - 1) + 1;
    n.length = level + 1;
    this.counts.set(at.shape, n);
    this.begun.add(`${num}/${level}`);
    return [...n];
  }

  /** The label Word shows: "2.1", "(c)", "Article IV". */
  label(num: string, at: ListLevel, count: number[]): string {
    return at.text.replace(/%(\d)/g, (_, k: string) => figure(count[Number(k) - 1] ?? 1, this.levels(num, Number(k) - 1)?.kind ?? "")).trim();
  }
}

/** How HTML writes the way a list counts. Nothing for 1, 2, 3. */
const TYPES: Record<string, string> = { lowerLetter: "a", upperLetter: "A", lowerRoman: "i", upperRoman: "I" };
export const listType = (kind: string): string => TYPES[kind] ?? "";

/** `n` is the number of an item in a numbered list, `type` how it is written. */
export interface Item { depth: number; ordered: boolean; type: string; n: number; html: string; text: string }

/** Paragraphs that follow each other as list items → nested lists. A number out of turn starts a new list. */
export function listHtml(items: Item[]): string {
  items.forEach((it, i) => { it.depth = Math.min(it.depth, i ? items[i - 1].depth + 1 : 0); });
  let i = 0;
  const lists = (depth: number): string => {
    let html = "";
    while (i < items.length && items[i].depth === depth) {
      const { ordered, type, n } = items[i], tag = ordered ? "ol" : "ul";
      html += `<${tag}${type && ` type="${type}"`}${ordered && n > 1 ? ` start="${n}"` : ""}>`;
      for (let k = 0; i < items.length && items[i].depth === depth && items[i].ordered === ordered && items[i].type === type && (!ordered || items[i].n === n + k); k++) { const item = items[i++].html + lists(depth + 1); html += `<li>${ordered ? numbered(item) : item}</li>`; }
      html += `</${tag}>`;
    }
    return html;
  };
  return lists(0);
}
