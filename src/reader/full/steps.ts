// The item as a list of steps, in reading order: every sentence and heading, and every picture, table and piece of
// code as one step, so nothing on the page is left out. One sentence at a time and speed reading both walk along it.
//
// The page is gone through once, for its paragraphs, headings and pictures ("stops"). What costs time, cutting a
// paragraph into sentences and words, waits until someone gets there, so a long book opens at once.
import type { Place } from "../../lib/search";
import { phrases, sentenceEnds, sentences, words as cutWords } from "../../lib/sentences";
import { firstWhere } from "../../lib/values";
import type { KitApi } from "../kit";

export type StopKind = "text" | "heading" | "picture" | "table" | "code";
/** A paragraph, heading, list item, picture…: the part of the page a step belongs to. */
export interface Stop {
  index: number;
  kind: StopKind;
  /** Where its words are in the item's text. A picture without a caption has none: start and end are the same. */
  start: number;
  end: number;
  /** A picture, a table or code: the element, shown as it is. Null for words. */
  whole: Element | null;
  /** The first and last node of a run of words, to bring along a small picture before or after them. */
  first: Node | null;
  last: Node | null;
  /** What the run sits in: a paragraph, a list item… */
  holder: Element;
  quote: boolean;
  /** Whose words a quotation is. */
  cite: boolean;
  /** "•" or "3." for the first words of a list item, "" for the rest of it, null outside a list. */
  mark: string | null;
}
export interface Step {
  stop: Stop;
  start: number;
  end: number;
  /** Which one of its stop it is, counted from 0, and how many there are. */
  n: number;
  of: number;
}
export interface Steps {
  /** The language the words are cut up by ("en"). */
  lang: string;
  stops: Stop[];
  /** The step at a place in the text, or the first one after it (the last one at the end). Null when there is nothing to read. */
  at(offset: number): Step | null;
  after(s: Step): Step | null;
  before(s: Step): Step | null;
  /** The words of a step, as places in the item's text. */
  words(s: Step): Place[];
  /** A step, or a part of it, as it reads: one space between words, also where only a line break stood. */
  say(s: Step, part?: Place): string;
}

const BLOCKS = new Set(("ADDRESS ARTICLE ASIDE BLOCKQUOTE CAPTION DD DETAILS DIV DL DT FIGCAPTION FIGURE FOOTER H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE " +
  "SECTION SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL").split(" "));
const BLOCK_LIST = [...BLOCKS].join(",");
/** Code and tables longer than this are really text that was put in one (an old plain-text file, a page laid out with tables). */
const WHOLE_MAX = 4000;
/** A paragraph longer than this is cut into parts first: a whole book can arrive as one paragraph. */
const PART = 12_000;
/** A sentence longer than this never ends (a transcript without full stops): it is shown a few lines at a time. */
const ENDLESS = 900, LINES = 300;

const made = new WeakMap<KitApi, { text: string; steps: Steps }>();
/** The steps of the item on screen (listed again only when its text changed). */
export function stepsOf(api: KitApi): Steps {
  const text = api.text(), old = made.get(api);
  if (old && old.text === text) return old.steps;
  const steps = makeSteps(api, text);
  made.set(api, { text, steps });
  return steps;
}

function makeSteps(api: KitApi, text: string): Steps {
  const lang = api.root.closest<HTMLElement>("[lang]")?.lang || "en", stops = stopsOf(api, text, lang), cut = new Map<Stop, Step[]>();
  const breaksIn = new Map<Element, number[]>();
  /** Where the line breaks of a paragraph are (<br>), listed once. */
  const lineBreaks = (el: Element) => {
    let at = breaksIn.get(el);
    if (!at) breaksIn.set(el, (at = [...el.querySelectorAll("br")].map((br) => api.offsetOf(br, 0))));
    return at;
  };
  /** The words from one place to another with a space for each line break, which the text itself doesn't have ("day?<br>Thou"). */
  const spaced = (stop: Stop, start: number, end: number) => {
    const all = lineBreaks(stop.holder), breaks = all.slice(firstWhere(0, all.length, (i) => all[i] > start), firstWhere(0, all.length, (i) => all[i] >= end));
    const points = breaks.map((o, k) => o - start + k);
    return {
      words: [start, ...breaks].map((from, k) => text.slice(from, breaks[k] ?? end)).join(" "),
      back: ([a, b]: Place): Place => [a, b].map((i) => start + i - firstWhere(0, points.length, (k) => points[k] >= i)) as Place,
    };
  };
  const list = (stop: Stop): Step[] => {
    let out = cut.get(stop);
    if (!out) {
      const { words, back } = spaced(stop, stop.start, stop.end), one: Place = [stop.start, stop.end];
      const places = stop.whole || stop.kind === "heading" ? [one] : sentences(words, lang).flatMap((p) => linesOf(words, p, lang)).map(back);
      out = (places.length ? places : [one]).map(([start, end], n, all) => ({ stop, start, end, n, of: all.length }));
      cut.set(stop, out);
    }
    return out;
  };
  return {
    lang, stops,
    at(offset) {
      const stop = stops[Math.min(stops.length - 1, firstWhere(0, stops.length, (i) => stops[i].end > offset))];
      if (!stop) return null;
      const all = list(stop);
      return all.find((s) => s.end > offset) ?? all[all.length - 1];
    },
    after(s) {
      const next = stops[s.stop.index + 1];
      return list(s.stop)[s.n + 1] ?? (next ? list(next)[0] : null);
    },
    before(s) {
      const prev = stops[s.stop.index - 1];
      return list(s.stop)[s.n - 1] ?? (prev ? list(prev)[list(prev).length - 1] : null);
    },
    words(s) {
      const { words, back } = spaced(s.stop, s.start, s.end);
      return cutWords(words, lang).map(back);
    },
    say: (s, [start, end] = [s.start, s.end]) => spaced(s.stop, start, end).words.replace(/\s+/g, " ").trim(),
  };
}

/** A sentence that goes on for ever, in parts of a few lines, cut between phrases. */
function linesOf(text: string, [a, b]: Place, lang: string): Place[] {
  if (b - a <= ENDLESS) return [[a, b]];
  const out: Place[] = [];
  for (const [s, e] of phrases(text.slice(a, b), 6, lang)) {
    const last = out[out.length - 1];
    if (last && a + e - last[0] <= LINES) last[1] = a + e; else out.push([a + s, a + e]);
  }
  return out;
}

const isElement = (n: Node): n is Element => n.nodeType === 1;
const hasPicture = (el: Element) => el.matches("img") || !!el.querySelector("img");

/** What is true for everything inside a list item or a quotation. */
interface Around { quote: boolean; item: { mark: string; used: boolean } | null; heading: boolean }

function stopsOf(api: KitApi, text: string, lang: string): Stop[] {
  const stops: Stop[] = [];
  const startOf = (n: Node) => api.offsetOf(n, 0), endOf = (n: Node) => api.offsetOf(n, n.nodeType === 3 ? (n as Text).data.length : n.childNodes.length);
  const add = (stop: Omit<Stop, "index" | "quote" | "mark">, around: Around) => {
    const { item } = around;
    stops.push({ ...stop, index: stops.length, quote: around.quote, mark: item ? (item.used ? "" : item.mark) : null });
    if (item) item.used = true;
  };
  const trimmed = (start: number, end: number): Place => {
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    return [start, end];
  };
  const whole = (el: Element, kind: StopKind, around: Around) => {
    const [start, end] = trimmed(startOf(el), endOf(el));
    if (end > start || hasPicture(el)) add({ kind, start, end, whole: el, first: null, last: null, holder: el, cite: false }, around);
  };

  /** Words that belong together: a paragraph, or what stands between two blocks. With pictures and no words, the pictures. */
  function run(first: Node, last: Node, holder: Element, around: Around) {
    const [start, end] = trimmed(startOf(first), endOf(last));
    if (end <= start) {
      for (let n: Node | null = first; n; n = n === last ? null : n.nextSibling) if (isElement(n)) for (const img of n.matches("img") ? [n] : n.querySelectorAll("img")) whole(img, "picture", around);
      return;
    }
    const cite = around.quote && first === last && first.nodeName === "CITE", kind = around.heading ? "heading" : "text";
    const ends = partsOf(text, start, end, lang);
    ends.forEach((to, k) => {
      const [a, b] = trimmed(k ? ends[k - 1] : start, to);
      if (b > a) add({ kind, start: a, end: b, whole: null, first: k ? null : first, last: k < ends.length - 1 ? null : last, holder, cite }, around);
    });
  }

  function walk(el: Element, around: Around) {
    let first: Node | null = null, last: Node | null = null;
    const flush = () => { if (first && last) run(first, last, el, around); first = last = null; };
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (isElement(n) && (BLOCKS.has(n.tagName) || (n.firstElementChild && n.querySelector(BLOCK_LIST)))) { flush(); block(n, around); }
      else if (n.nodeType === 3 ? /\S/.test((n as Text).data) : isElement(n) && (/\S/.test(n.textContent || "") || hasPicture(n))) { first ??= n; last = n; }
    }
    flush();
  }

  function block(el: Element, around: Around) {
    const tag = el.tagName, size = () => (el.textContent || "").length;
    if (tag === "UL" || tag === "OL") return listOf(el, around);
    if (tag === "BLOCKQUOTE") return walk(el, { ...around, quote: true });
    if (/^H[1-6]$/.test(tag)) return walk(el, { ...around, heading: true });
    if (tag === "PRE" && size() <= WHOLE_MAX) return whole(el, "code", around);
    if (tag === "TABLE" && !laidOut(el as HTMLTableElement)) return whole(el, "table", around);
    if (tag === "FIGURE" && size() <= WHOLE_MAX) {
      const kind = el.querySelector("table") ? "table" : el.querySelector("pre") ? "code" : el.querySelector("img") ? "picture" : null;
      if (kind) return whole(el, kind, around);
    }
    if (tag !== "HR") walk(el, around);
  }

  function listOf(el: Element, around: Around) {
    const items = [...el.children], by = el.hasAttribute("reversed") ? -1 : 1;
    let n = parseInt(el.getAttribute("start") || "", 10);
    if (Number.isNaN(n)) n = by > 0 ? 1 : items.length;
    for (const li of items) {
      if (li.tagName !== "LI") { block(li, around); continue; }
      walk(li, { ...around, item: { mark: el.tagName === "OL" ? `${n}.` : "•", used: false } });
      n += by;
    }
  }

  walk(api.root, { quote: false, item: null, heading: false });
  return stops;
}

/** A table that only puts text in place: one column, or a cell with a whole article in it. */
const laidOut = (t: HTMLTableElement) => [...t.rows].every((r) => r.cells.length < 2) || ((t.textContent || "").length > WHOLE_MAX && [...t.rows].some((r) => [...r.cells].some((c) => (c.textContent || "").length > WHOLE_MAX / 2)));

/** Where the parts of a very long paragraph end: at the end of a sentence every few pages (just its own end for an ordinary one). */
function partsOf(text: string, start: number, end: number, lang: string): number[] {
  const out: number[] = [];
  for (let from = start; end - from > PART * 1.5; from = out[out.length - 1]) {
    const near = from + PART, around = text.slice(near - 200, near + 1500);
    // The first sentence ending past that point (the last one found is only the end of what was looked at), else a space.
    const ends = sentenceEnds(around, lang).slice(0, -1).filter((e) => e > 200), space = around.indexOf(" ", 200);
    out.push(near - 200 + (ends[0] ?? (space > 0 ? space : 200)));
  }
  return [...out, end];
}
