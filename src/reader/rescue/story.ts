// "The story so far" without AI: where someone is, what they marked, and the sentences that said the most in the last
// part or two. All of it is found in the text up to a place, so nothing gives away what comes after.
import { keySentences } from "../../lib/gist";
import { meaningOf, type Meanings } from "../../lib/meanings";
import type { Place } from "../../lib/search";
import type { Kept } from "../../lib/types";
import { textKey } from "../../lib/once";
import type { EngineHighlight, KitApi } from "../kit";
import { linesOf } from "../lines";
import { unitsOf } from "../units";

export interface Story {
  /** The heading they are under ("" before the first one). */
  section: string;
  /** Minutes of reading up to here. */
  minutes: number;
  /** Enough was read for there to be something to recap. */
  enough: boolean;
  /** Their own highlights: the important ones first, then the latest. */
  marked: EngineHighlight[];
  /** The parts just read, the latest last. (`now`: they are in it. Of a part that has only just begun there may be nothing to say yet.) */
  parts: { title: string; now: boolean; places: Place[] }[];
}

/** Long enough for a chapter's last pages, short enough to be worked out at once. */
const FAR_BACK = 15_000, MARKED = 5, IMPORTANT = 3;

export function storySoFar(api: KitApi, upTo: number, meanings?: Meanings): Story {
  const text = api.text(), units = unitsOf(api), { lang } = units, sections = api.sections().filter((s) => s.start < upTo), now = sections[sections.length - 1];
  const before = api.highlights.filter((h) => h._pos && h._pos[0] < upTo), important = before.filter((h) => meaningOf(h.color, meanings) === "important").slice(-IMPORTANT);
  const parts = sections.slice(-2).map((s) => {
    const end = Math.min(s.end, upTo), { text: lines, back } = linesOf(api, [[Math.max(s.start, end - FAR_BACK), end]], false);
    const n = s === now ? 3 : 2, key = keySentences(lines, n, lang);
    // A poem or a list has no full sentences to choose from: then its last lines, without the one they are in the middle of.
    const rows = [...lines.matchAll(/[^\n]+/g)].map((m): Place => [m.index, m.index + m[0].length]), inside = end === upTo && (units.blockAt(end - 1)?.end ?? 0) > end;
    return { title: s.el ? s.title : "", now: s === now, places: (key.length ? key : rows.slice(0, inside ? -1 : undefined).slice(-n)).map(back) };
  });
  return {
    section: now?.el ? now.title : "", minutes: Math.round((api.totalMinutes * upTo) / Math.max(1, text.length)), enough: linesOf(api, [[0, upTo]], false).text.length > 400,
    marked: [...important, ...before.filter((h) => !important.includes(h)).slice(important.length - MARKED)], parts: parts.filter((p) => p.places.length),
  };
}

/** "1 minute", "25 minutes", "2 hours 10 minutes". */
function lasting(n: number): string {
  const all = n > 60 ? Math.round(n / 5) * 5 : n, some = (x: number, unit: string) => (x ? `${x} ${unit}${x > 1 ? "s" : ""}` : "");
  return [some(Math.floor(all / 60), "hour"), some(all % 60, "minute")].filter(Boolean).join(" ");
}
/** “You’re in “What helps”, about 12 minutes in.” */
export function whereWords({ section, minutes }: Pick<Story, "section" | "minutes">): string {
  const far = minutes ? `about ${lasting(minutes)} in` : section ? "less than a minute in" : "just at the start";
  return section ? `You’re in “${section}”, ${far}.` : `You’re ${far}.`;
}

// ── The recap an AI wrote ──
/** Where a recap is kept: the place it goes up to, how much of the way there it was made from (all of it, or only the last pages), and what was read by then. */
export const recapKey = (text: string, upTo: number, last = false) => `${upTo}:${last ? "end" : "all"}:${textKey(text.slice(0, upTo))}`;
export const lastPagesOnly = (k: Kept) => k.key.split(":")[1] === "end";
/** About a page: a recap from this little ago still holds. (A bigger window or another device shows a slightly different place.) */
const NEAR = 1800;
/** The latest kept recap that ends here or just before here. Never one that goes further than what was read now. */
export function recapNear(rows: Kept[], text: string, upTo: number): Kept | undefined {
  const at = (k: Kept) => Number(k.key.split(":")[0]);
  return rows.filter((k) => at(k) <= upTo && upTo - at(k) <= NEAR && k.key === recapKey(text, at(k), lastPagesOnly(k))).sort((a, b) => at(b) - at(a))[0];
}
