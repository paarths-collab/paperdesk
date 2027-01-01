// What a visit to an item leaves behind: a row for what was read, one for what was heard, and one for the time spent
// on questions (study.ts keeps them, habit.ts makes sense of them). A visit lives outside the parts of the reader,
// because those are made anew when the look changes (a window made narrower, a tablet turned): it goes on with the
// same rows, and nothing is counted twice.
import { dayKey } from "../../lib/recall";
import { saveSession } from "../../lib/study";
import type { Session } from "../../lib/types";
import type { Amount } from "../attention";
import type { Start } from "../reader";
import { forget, setAside, visitBefore } from "./leaving";
import type { Run } from "./run";

/** Anything shorter was only a look, not a sitting. */
export const LEAST_MS = 15_000;
/** Left alone for longer than this, what follows is a new visit. */
export const NEW_AFTER_MS = 30 * 60_000;

type Kind = Session["kind"];
interface Part {
  id: string;
  start: number;
  end: number;
  ms: number;
  words: number;
  /** Words on the screen that have probably been read by now, but not moved past yet. */
  pending: number;
  from: number;
  to: number;
  /** How long each way of reading was on. */
  modes: Record<string, number>;
  /** The row as it was last saved ("" = never). */
  saved: string;
}

/** One visit to one item. (Not the Visit of presets.ts, which is what a mood changes for now.) Plain data: leaving.ts writes it down. */
export interface Stay {
  docId: string;
  began: number;
  /** The last moment anything was read. */
  last: number;
  parts: Partial<Record<Kind, Part>>;
  mood: string;
  /** Minutes chosen for short sessions, all together. */
  goalMinutes: number;
  asked: number;
  right: number;
  understood: number;
  /** They said it themselves, so nothing worked out from their answers takes its place. */
  rated?: boolean;
  run: Run | null;
  /** The link that was already followed ("open it with a five-minute session"), so a new look doesn't start it again. */
  start: Start | null;
  /** "Welcome back" was said, or wasn't needed. */
  greeted: boolean;
  /** When the visit before this one ended, if that was since the app was opened (0 = not known here). */
  before: number;
  /** When the reader was last closed, or its look changed. */
  left: number;
}

const stays = new Map<string, Stay>();
/** The visit that is going on with this item, or a new one when the last one is long over. */
export function stayWith(docId: string, now = Date.now()): Stay {
  const old = stays.get(docId) ?? visitBefore(docId);
  if (old && now - old.last <= NEW_AFTER_MS) { stays.set(docId, old); return old; }
  for (const [id, s] of stays) if (now - s.last > NEW_AFTER_MS) stays.delete(id);
  // A session left halfway waits, but not until the next day.
  const run = old?.run && dayKey(old.last) === dayKey(now) ? { ...old.run, words: old.run.words - wordsOf(old) } : null;
  const stay: Stay = {
    docId, began: now, last: now, parts: {}, mood: "", goalMinutes: run ? Math.round(run.total / 60_000) : 0, asked: 0, right: 0, understood: 0,
    run, start: old?.start ?? null, greeted: false, before: old?.last ?? 0, left: 0,
  };
  stays.set(docId, stay);
  return stay;
}

const parts = (stay: Stay) => Object.values(stay.parts);
export const wordsOf = (stay: Stay): number => parts(stay).reduce((t, p) => t + p.words + p.pending, 0);
export const msOf = (stay: Stay): number => parts(stay).reduce((t, p) => t + p.ms, 0);

/** What the tracker (attention.ts) said the last time, so that only what came since is added. */
export interface Seen {
  read: Amount;
  heard: Amount;
  at: number;
  /** The first line on screen then, and where the stretch being read began (-1 = not known yet). */
  top: number;
  from: number;
  /** Time of this stretch that was not counted as reading. */
  aside: number;
  /** Words of this screen that were already counted, before the look changed or a long pause. */
  already: number;
}
/** For a new tracker, or a new visit: it starts at nothing, except for what was read of this screen before. */
export function freshSeen(before: Stay | null, was?: Seen): Seen {
  const p = before?.parts.read, already = p?.pending ?? 0;
  if (p) { p.words += p.pending; p.pending = 0; }
  return { read: { ms: 0, words: 0 }, heard: { ms: 0, words: 0 }, at: -1, top: -1, from: -1, ...was, aside: 0, already };
}

/** How things stand at one moment. */
export interface Moment {
  now: number;
  /** Everything the tracker counted since it began. */
  read: Amount;
  heard: Amount;
  /** The place being read (on the last screen: the end of the text), and the first line of it that can be seen. */
  at: number;
  top: number;
  /** See Part. */
  pending: number;
  /** What the time by eye goes to: reading, or questions about the text (that is remembering, and would spoil the reading speed), or nothing, with one of our own sheets open. */
  doing: "read" | "recall" | null;
  modes: readonly string[];
  mood: string;
}

function put(stay: Stay, kind: Kind, m: Moment, ms: number, words: number): void {
  let p = stay.parts[kind];
  if (!p) {
    if (ms <= 0 && words <= 0) return;
    p = stay.parts[kind] = { id: crypto.randomUUID(), start: m.now - Math.max(0, ms), end: m.now, ms: 0, words: 0, pending: 0, from: m.top, to: m.at, modes: {}, saved: "" };
  }
  p.ms = Math.max(0, p.ms + ms);
  p.words += Math.max(0, words);
  if (ms > 0 || words > 0) p.to = m.at;
  if (ms <= 0) return;
  p.end = m.now;
  for (const name of m.modes) p.modes[name] = (p.modes[name] ?? 0) + ms;
}

/** Adds what happened since the last look. With `counts` off (another window shows the item too) it is only noted. */
export function add(stay: Stay, seen: Seen, m: Moment, counts = true): void {
  const ms = m.read.ms - seen.read.ms, words = m.read.words - seen.read.words;
  if (counts) {
    if (m.doing !== "read" && ms > 0) { if (m.doing) put(stay, m.doing, m, ms, 0); seen.aside += ms; }
    // The tracker takes a stretch back when it turns out to have been skipped through. What was put elsewhere isn't taken off here.
    else put(stay, "read", m, ms < 0 ? Math.min(0, ms + seen.aside) : ms, 0);
    if (words > 0) { put(stay, "read", m, 0, words - seen.already); seen.already = Math.max(0, seen.already - words); }
    if (stay.parts.read) stay.parts.read.pending = Math.max(0, m.pending - seen.already);
    put(stay, "listen", m, m.heard.ms - seen.heard.ms, m.heard.words - seen.heard.words);
    if (m.mood) stay.mood = m.mood;
    stay.last = m.now;
  } else seen.aside += Math.max(0, ms);
  // A stretch is over when the tracker has counted it or taken it back: a moment after the page came to rest somewhere else.
  if (words > 0 || ms < 0 || (m.top === seen.top && m.top !== seen.from)) { seen.from = m.top; seen.aside = 0; }
  seen.read = m.read; seen.heard = m.heard; seen.at = m.at; seen.top = m.top;
}

export type Row = Partial<Session> & { id: string; kind: Kind; start: number; end: number };
const KINDS: readonly Kind[] = ["read", "listen", "recall"];
/** The rows of a visit, as far as they are worth keeping. What was asked and answered goes on the longest one only, so it counts once. */
export function rowsOf(stay: Stay): Row[] {
  const kept = KINDS.flatMap((kind) => { const p = stay.parts[kind]; return p && (p.ms >= LEAST_MS || p.saved) ? [{ kind, p }] : []; });
  const main = kept.filter((k) => k.kind !== "recall").sort((a, b) => b.p.ms - a.p.ms)[0] ?? kept[0];
  return kept.map((k) => ({
    id: k.p.id, kind: k.kind, docId: stay.docId, start: k.p.start, end: k.p.end, ms: Math.round(k.p.ms), words: k.p.words + k.p.pending, from: k.p.from, to: k.p.to,
    modes: Object.entries(k.p.modes).filter(([, ms]) => ms >= LEAST_MS).sort((a, b) => b[1] - a[1]).map(([name]) => name),
    mood: stay.mood, goalMinutes: stay.goalMinutes,
    ...(k === main ? { asked: stay.asked, right: stay.right, understood: stay.understood } : { asked: 0, right: 0, understood: 0 }),
  }));
}

/** Saves the rows that changed since the last time. */
export async function save(stay: Stay): Promise<void> {
  const changed = rowsOf(stay).flatMap((row) => { const part = stay.parts[row.kind]!, now = JSON.stringify(row); return now === part.saved ? [] : [{ row, part, now, known: !!part.saved }]; });
  setAside(stay, changed.map(({ row, known }) => ({ row, known })));
  await Promise.all(changed.map(async ({ row, part, now }) => { await saveSession(row); part.saved = now; }));
  if (changed.length) { forget(changed.map((c) => c.row.id)); setAside(stay, []); }
}
