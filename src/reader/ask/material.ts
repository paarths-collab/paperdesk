// What of the item goes along with a question in the Ask tab: its passages, each with a mark the answer can repeat. A
// text that fits goes whole; of a long one the passages that have to do with the question are picked on this device.
// Nothing from `upTo` on is looked at or sent.
import { flatFormula } from "../../lib/extract/formula";
import { firstWhere } from "../../lib/values";
import type { AiContext } from "../../lib/ai";
import { PART_MAX, pieceAround, WHOLE_MAX, type Share } from "../../lib/aiContext";
import { numbered } from "../../lib/cited";
import { digestsOf, type Digest } from "../../lib/digest";
import { aboutAll, cut, PASSAGE, question, retrieve, spread } from "../../lib/retrieve";
import type { Place } from "../../lib/search";
import type { Part } from "../../lib/chats";
import type { Kept } from "../../lib/types";
import { wordsOf } from "../../lib/words";
import type { KitApi } from "../kit";

/** Most passages picked out of a long text for one question. */
const PICKED = 16;
const BLOCKS = "address,article,aside,blockquote,caption,dd,details,div,dl,dt,figcaption,figure,h1,h2,h3,h4,h5,h6,li,ol,p,pre,section,summary,table,tr,ul";

/** The page's text with a line for each paragraph, heading and row, and the way between a place in it and on the page. */
export interface Lines { text: string; line(pageAt: number): number; page(lineAt: number): number }
export function linesOf(api: KitApi): Lines {
  const walk = api.root.ownerDocument.createTreeWalker(api.root, NodeFilter.SHOW_TEXT);
  /** Where the lines differ from the page: a break put in (no letters there, one here), or a formula written out. */
  const edits: { page: number; cut: number; line: number; put: number }[] = [];
  const edit = (cut: number, words: string) => { edits.push({ page: at, cut, line: out.length, put: words.length }); out += words; };
  let out = "", at = 0, block: Element | null = null, formula: Element | null = null;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const mine = n.parentElement!.closest(BLOCKS), math = n.parentElement!.closest("math");
    if (math && math === formula) continue;
    if (out && mine !== block) edit(0, "\n");
    block = mine;
    formula = math;
    if (math) {
      const cut = (math.textContent || "").length;
      edit(cut, flatFormula(math));
      at += cut;
      continue;
    }
    // A line in the HTML source is only a space on the page.
    out += mine?.closest("pre") ? n.data : n.data.replace(/\n/g, " ");
    at += n.data.length;
  }
  /** The last change before a place. */
  const last = (x: number, place: (e: (typeof edits)[number]) => number) => edits[firstWhere(0, edits.length, (i) => place(edits[i]) >= x) - 1];
  return {
    text: out,
    line(p) {
      const e = last(p + 1, (x) => x.page);
      if (!e) return p;
      return p < e.page + e.cut ? e.line + (p === e.page ? 0 : e.put - 1) : e.line + e.put + p - e.page - e.cut;
    },
    page(l) {
      const e = last(l, (x) => x.line);
      if (!e) return l;
      return e.page + e.cut + Math.max(0, l - e.line - e.put);
    },
  };
}

/** The words of a passage as they are read and sent. */
export function passageWords(api: KitApi, [start, end]: Part): string {
  const range = api.rangeAt(start, end);
  return range ? wordsOf(range.cloneContents()) : "";
}

/** A kept passage where it is now: a text that changed since is searched for its first words. */
export function findPart(api: KitApi, [start, end, head]: Part): Part {
  if (api.text().startsWith(head, start)) return [start, end, head];
  const at = api.findSpot({ offset: start, snippet: head });
  return [at, at + end - start, head];
}

/** Where a sentence of a passage is on the page. The words as sent may differ a little in their spaces. */
export function placeInPage(api: KitApi, [start, end]: Part, words: string, [a, b]: Place): Place {
  const page = api.text().slice(start, end), said = words.slice(a, b).split(/\s+/).filter(Boolean);
  for (const n of [said.length, 5]) {
    const found = said.length && new RegExp(said.slice(0, n).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*")).exec(page);
    if (found) return [start + found.index, start + found.index + found[0].length];
  }
  return [start, Math.min(end, start + b - a)];
}

export interface Section { title: string; start: number; end: number }
export interface Asked {
  api: KitApi;
  lines: Lines;
  share: Share;
  title: string;
  question: string;
  /** The question before it, whose words help with "and why?". */
  before?: string;
  lang?: string;
  /** The place being read, and where the words asked about start (places on the page). */
  at: number;
  passageAt?: number;
  /** `passageAt` comes from an earlier question: it was not picked for this one. */
  earlier?: boolean;
  /** Nothing from here on may go (a place on the page); undefined for anything. */
  upTo?: number;
  scope?: "section";
  sections: Section[];
  /** The item's kept results of the kind "digest". */
  digests?: Kept[];
  /** How many letters the passages may take together. */
  budget?: number;
}
export interface Material { context: AiContext[]; parts: Part[]; partial: boolean }

const size = (places: Place[]) => places.reduce((n, [a, b]) => n + b - a, 0);
/** In reading order, none saying again what another does. */
function inOrder(places: Place[]): Place[] {
  const out: Place[] = [];
  for (const [a, b] of [...places].sort((x, y) => x[0] - y[0] || y[1] - x[1])) {
    const from = Math.max(a, out.at(-1)?.[1] ?? 0);
    if (b - from > Math.min(40, b - a - 1)) out.push([from, b]);
  }
  return out;
}

/** The passages of a text too long to go whole (places in `lines.text`). */
async function pick(o: Asked, end: number, budget: number): Promise<{ places: Place[]; digests: Digest[] }> {
  const { text } = o.lines, at = Math.min(o.lines.line(o.at), end);
  const current = o.sections.filter((s) => s.start <= o.at).at(-1) ?? o.sections[0];
  const starts = o.sections.map((s) => o.lines.line(s.start));
  const opening = current ? cut(text, PASSAGE, o.lines.line(current.start), Math.min(end, o.lines.line(current.end))).slice(0, 1) : [];
  const around = (place: number, n: number): Place[] => {
    const all = cut(text, PASSAGE, 0, end), i = all.findIndex(([, b]) => b > place);
    return i < 0 ? all.slice(-n) : all.slice(Math.max(0, i - 1), i + n - 1);
  };
  const near = o.passageAt === undefined ? [] : around(o.lines.line(o.passageAt), 3);
  const room = budget - size(opening) - size(near);
  if (o.passageAt === undefined && aboutAll(o.question, o.lang)) {
    // Summaries written earlier say more about a long text than passages from here and there. Passages fill in the rest.
    let left = room / 3;
    const digests = digestsOf(o.digests ?? []).filter((d) => d.end <= (o.upTo ?? Infinity)).filter((d) => (left -= d.summary.length + d.points.reduce((n, p) => n + p.text.length, 0)) >= 0);
    const from = digests.length ? o.lines.line(digests.at(-1)!.end) : 0;
    const rest = spread(text.slice(from, end), { budget: digests.length ? room / 2 : room, starts: starts.map((s) => s - from).filter((s) => s >= 0) }).map(([a, b]): Place => [a + from, b + from]);
    return { places: inOrder([...opening, ...rest]), digests };
  }
  const titles = o.sections.map((s, i) => ({ at: starts[i], text: s.title }));
  const asked = question(o.question, { also: o.before ? [o.before] : [], lang: o.lang });
  const found = await retrieve(text, asked, { upTo: end, titles, near: at, max: PICKED, budget: room });
  // None of the question's words are in the text (another language, say): what is being read is the best guess.
  const places: Place[] = found.length ? found.map((p) => [p.start, p.end]) : around(at, 8);
  return { places: inOrder([...opening, ...near, ...places]), digests: [] };
}

export async function materialFor(o: Asked): Promise<Material> {
  const { api, lines, share } = o, title = o.title || "Untitled";
  const none: Material = { context: [], parts: [], partial: false };
  if (share === "passage" || !lines.text.trim()) return none;
  const end = o.upTo === undefined ? lines.text.length : Math.min(lines.text.length, lines.line(o.upTo));
  const read = o.upTo !== undefined, far = read && end < lines.text.length ? ` (reader is ${Math.round((end / lines.text.length) * 100)}% in)` : "";
  if (!lines.text.slice(0, end).trim()) return { ...none, context: [{ label: "Nothing has been read yet", title, text: "(The reader hasn’t read any of this yet, so none of it is quoted.)" }] };
  // Each passage takes a line for its mark and heading besides its words.
  const budget = Math.min(WHOLE_MAX, o.budget ?? WHOLE_MAX), fits = (places: Place[]) => size(places) + places.length * 90 <= budget;
  let places: Place[], digests: Digest[] = [], partial = false;
  const section = o.scope === "section" ? o.sections.filter((s) => s.start <= o.at).at(-1) : undefined;
  if (share === "part") {
    const around = (place: number) => pieceAround(lines.text.slice(0, end), Math.min(lines.line(place), end), Math.min(PART_MAX, budget));
    let piece = around(o.passageAt ?? o.at);
    // An earlier question's passage only goes on while they are reading inside what would be sent for it.
    const here = Math.min(lines.line(o.at), end);
    if (o.earlier && (here < piece.start || here > piece.end)) piece = around(o.at);
    places = cut(lines.text, PASSAGE, piece.start, piece.end);
  } else {
    const from = section ? lines.line(section.start) : 0, to = section ? Math.min(end, lines.line(section.end)) : end;
    places = cut(lines.text, PASSAGE, from, to);
    if (!fits(places)) {
      partial = true;
      if (section) places = spread(lines.text.slice(from, to), { budget: budget * 0.9 }).map(([a, b]) => [a + from, b + from]);
      else ({ places, digests } = await pick(o, end, budget * 0.9));
    }
  }
  const parts: Part[] = [], passages: { text: string; title?: string }[] = [];
  let left = budget;
  for (const [a, b] of places) {
    const start = lines.page(a), stop = lines.page(b), part: Part = [start, stop, api.text().slice(start, Math.min(stop, start + 40))];
    const text = passageWords(api, part), heading = o.sections.filter((s) => s.start <= start).at(-1)?.title;
    if (!text || (left -= text.length + (heading?.length ?? 0) + 10) < 0) continue;
    parts.push(part);
    passages.push({ text, title: heading });
  }
  const whole = !partial && share === "all";
  const label = read ? `${whole ? "What" : "Part of what"} has been read so far${far}` : whole ? "Article" : "Part of the article";
  const context: AiContext[] = [];
  if (digests.length) context.push({ label: "Short summaries of earlier parts, written by AI", title, text: digests.map((d) => [d.title, d.summary, ...d.points.map((p) => `- ${p.text}`)].filter(Boolean).join("\n")).join("\n\n") });
  if (passages.length) context.push({ label: partial ? `${label} (only parts of it)` : label, title, text: numbered(passages) });
  return { context, parts, partial };
}
