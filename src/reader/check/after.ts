// One question after a section, for those who switched it on: when a section was really read to its end (not skimmed or
// jumped over), and which question suits it. It never asks the AI: only questions it wrote before are used.
import { WPM } from "../../lib/reading";
import { dayKey } from "../../lib/recall";
import { prefs } from "../../ui/prefs";
import type { Attention } from "../attention";
import { countWords, type KitApi, type Section } from "../kit";
import { unitsOf } from "../units";
import { gapAsks, type Ask } from "./asks";
import { partOf } from "./part";
import { keptAsks } from "./written";

/** A shorter section is still in the mind anyway. */
const WORDS = 120;
/** Someone who was here for less time, or went faster than this, was looking for something else. */
const LEAST_MS = 20_000, FASTEST = 700;
/** A guide's last sentence or paragraph begins about so many letters before the section ends. */
const NEAR = 1500;

/** Calls `ended` when someone has read a section to its end and goes on, or has had time to read the last page. */
export function watchSections(api: KitApi, attention: Attention, ended: (s: Section, from?: number) => void): () => void {
  let here: Section | null = null, from = 0, ms = 0, sawEnd = false, last = 0;
  const words = (a: number, b?: number) => countWords(api.text().slice(a, b));
  const wasRead = (s: Section) => sawEnd && ms >= LEAST_MS && ms >= (words(from, s.end) / FASTEST) * 60_000 && words(s.start, s.end) >= WORDS;
  /** The last words of a section are on the screen. */
  const onScreen = (s: Section) => {
    const y = api.yOf(s.start + Math.max(0, api.text().slice(s.start, s.end).trimEnd().length - 1));
    return y !== null && y < window.scrollY + window.innerHeight;
  };
  return attention.on(() => {
    const top = attention.here(), exact = attention.exact() !== null;
    // On the last page nothing moves any more: after a while its words are read as well.
    last = !exact && api.progress >= 0.995 ? last + 1000 : 0;
    const at = last && last >= (words(top) / (attention.pace() || WPM)) * 60_000 ? api.text().length : top;
    const now = api.sections().find((s) => s.end > at) ?? null;
    if (now?.start !== here?.start) {
      if (here && at >= here.end && wasRead(here)) ended(here, from);
      here = now; from = at; ms = 0; sawEnd = false;
    }
    ms += 1000;
    if (here && !sawEnd) sawEnd = exact ? at >= here.end - NEAR : onScreen(here);
  });
}

/** About as much as was read in the last few minutes. */
const LAST = 4200;
/** One question about a section: a kept one to choose an answer for, else a sentence with a gap. Null when there is none. */
export async function oneAsk(api: KitApi, docId: string, s: Section): Promise<Ask | null> {
  const { lang, blockAt } = unitsOf(api), from = s.end - LAST > s.start ? blockAt(s.end - LAST)?.start ?? s.start : s.start;
  const part = partOf(api, "here", "", [[from, s.end]], s.el ? s.title : ""), kept = await keptAsks("quiz", part, docId, lang).catch(() => []);
  const choice = kept.filter((q) => q.card.kind === "quiz");
  if (choice.length) return choice[Math.floor(Math.random() * choice.length)];
  return gapAsks(api, docId, part, undefined, 1)[0] ?? null;
}

/** Offers after sections, a question or the main points, keep at least this far apart. */
const APART_MS = 4 * 60_000;
const lastOffer = new WeakMap<Attention, number>();
export const tooSoon = (reading: Attention) => Date.now() - (lastOffer.get(reading) ?? -APART_MS) < APART_MS;
export const offered = (reading: Attention) => { lastOffer.set(reading, Date.now()); };

const KEY = "reader:no-questions";
/** "Not today" holds on this device until the next morning. */
export const notToday = { get: () => prefs.get(KEY) === dayKey(Date.now()), set: () => prefs.set(KEY, dayKey(Date.now())) };
