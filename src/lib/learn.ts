// What the sittings say about what helps: were they followed better, were more questions answered right, or did they
// last longer, when one aid was on? Pure functions over listSessions(); nothing leaves the device.
//
// The numbers are small (a person has dozens of sittings, not thousands) and many things are compared at once, so
// chance alone would "find" something most weeks. The test is therefore a permutation test on the largest difference
// (Westfall and Young's max-T): the answers are shuffled among the sittings many times, and what is found is only
// believed when shuffled answers rarely produce anything as large, anywhere. It needs no assumption about how the
// numbers are spread, works with a handful of them, and holds the share of false findings at about 1 in 40 for all
// comparisons together. It can't know why two things went together (a spotlight may be switched on for easy evenings),
// so it is never put as a cause, and only one thing is said at a time.
import { minutes as inWholeMinutes } from "./habit";
import { MOODS, moodOf } from "./presets";
import type { Session } from "./types";

// ── Sittings ──
/** One sitting with one item: its reading and listening rows together (record.ts saves one row for each). */
export interface Sitting {
  docId: string;
  start: number;
  end: number;
  ms: number;
  words: number;
  read: number;
  listen: number;
  modes: Set<string>;
  mood: string;
  minutesSet: number;
  asked: number;
  right: number;
  /** 1 to 5, 0 = not asked or not answered. */
  understood: number;
}
/** Rows of one item that lie this close belong to one visit (the same as record.ts). */
const SAME_VISIT_MS = 30 * 60_000;

/** A row of questions from the reader says where in the text it was; flashcard practice saves none (0 and 0). */
const fromReader = (s: Session) => s.from !== 0 || s.to !== 0;

/** Reading and listening, sitting by sitting, oldest first. Flashcard practice on its own is not a sitting. */
export function sittings(sessions: readonly Session[]): Sitting[] {
  return sorted(sessions).out;
}
/** Questions answered about an item with no reading beside them (a Quick check a day later): answers, but no sitting. */
export const questionsAlone = (sessions: readonly Session[]): Session[] => sorted(sessions).alone;

function sorted(sessions: readonly Session[]): { out: Sitting[]; alone: Session[] } {
  const out: Sitting[] = [], last = new Map<string, Sitting>(), recalls: Session[] = [], alone: Session[] = [];
  for (const s of [...sessions].sort((a, b) => a.start - b.start)) {
    if (s.deleted || !s.docId) continue;
    if (s.kind === "recall") { if (fromReader(s)) recalls.push(s); continue; }
    let v = last.get(s.docId);
    if (!v || s.start - v.end > SAME_VISIT_MS) {
      v = { docId: s.docId, start: s.start, end: s.end, ms: 0, words: 0, read: 0, listen: 0, modes: new Set(), mood: "", minutesSet: 0, asked: 0, right: 0, understood: 0 };
      last.set(s.docId, v); out.push(v);
    }
    add(v, s);
    v[s.kind] += s.ms; v.ms += s.ms; v.words += s.words;
    for (const m of s.modes) v.modes.add(m);
  }
  // Questions answered in a window of their own belong to the sitting they came in; their time is not reading.
  for (const r of recalls) {
    const v = out.findLast((x) => x.docId === r.docId && r.start >= x.start - SAME_VISIT_MS && r.start <= x.end + SAME_VISIT_MS);
    if (v) add(v, r); else if (r.asked) alone.push(r);
  }
  return { out, alone };
}
function add(v: Sitting, s: Session) {
  v.end = Math.max(v.end, s.end);
  v.mood ||= s.mood;
  v.minutesSet = Math.max(v.minutesSet, s.goalMinutes);
  v.asked += s.asked; v.right += s.right;
  v.understood ||= s.understood;
}
/** "Most of it" or "All of it". */
export const followed = (understood: number) => understood >= 4;

// ── What can be compared ──
export type AidId = "sentence" | "phrase" | "paragraph" | "spotlight" | "bionic" | "ruler" | "finger" | "one-sentence" | "speed" | "listen";
export type TimeId = "short" | "medium" | "long";
export type FactorId = `aid:${AidId}` | `mood:${string}` | `time:${TimeId}`;
export type Outcome = "followed" | "right" | "stayed";

/** One-sentence view records "sentence" too, so for marking the sentence on the page it must not count. */
const marked = (v: Sitting, mode: string) => v.modes.has(mode) && !v.modes.has("one-sentence");
const AIDS: Record<AidId, (v: Sitting) => boolean> = {
  sentence: (v) => marked(v, "sentence"), phrase: (v) => v.modes.has("phrase"), paragraph: (v) => v.modes.has("paragraph"),
  spotlight: (v) => v.modes.has("spotlight"), bionic: (v) => v.modes.has("bionic"), ruler: (v) => v.modes.has("ruler"), finger: (v) => v.modes.has("finger"),
  "one-sentence": (v) => v.modes.has("one-sentence"), speed: (v) => v.modes.has("speed"), listen: (v) => v.listen > v.read,
};
const TIMES: Record<TimeId, (v: Sitting) => boolean> = {
  short: (v) => v.minutesSet > 0 && v.minutesSet <= 7, medium: (v) => v.minutesSet > 7 && v.minutesSet <= 17, long: (v) => v.minutesSet > 17,
};
interface Factor { id: FactorId; has(v: Sitting): boolean; outcomes: readonly Outcome[] }
const ALL: readonly Outcome[] = ["followed", "right", "stayed"];
/** How long someone stayed says nothing about a length they chose themselves. */
const NOT_TIME: readonly Outcome[] = ["followed", "right"];
const FACTORS: readonly Factor[] = [
  ...Object.entries(AIDS).map(([id, has]) => ({ id: `aid:${id}` as FactorId, has, outcomes: ALL })),
  ...MOODS.map((m) => ({ id: `mood:${m.id}` as FactorId, has: (v: Sitting) => v.mood === m.id, outcomes: m.preset.minutes ? NOT_TIME : ALL })),
  ...Object.entries(TIMES).map(([id, has]) => ({ id: `time:${id}` as FactorId, has, outcomes: NOT_TIME })),
];

export interface Side {
  /** followed: sittings followed; right: questions answered right; stayed: the usual (median) minutes. */
  good: number;
  /** followed: sittings; right: questions; stayed: sittings. */
  of: number;
}
export interface Finding {
  id: FactorId;
  outcome: Outcome;
  with: Side;
  without: Side;
  /** How far past chance it is; the largest is said first. */
  score: number;
}

/** At least this many sittings on each side, and this much time in them all. */
export const LEAST_EACH = 5, LEAST_MINUTES = 40;
/** Older sittings say little about how someone reads now, and more than these add little but work. */
export const LOOK_BACK_MS = 180 * 86_400_000;
const MOST = 400;
const ROUNDS = 999, CHANCE = 0.025;

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** The sittings that have an answer for this outcome, and the number each is compared by. */
function values(list: readonly Sitting[], outcome: Outcome) {
  const rows = list.filter((v) => (outcome === "followed" ? v.understood > 0 : outcome === "right" ? v.asked > 0 : v.ms >= 30_000));
  const y = rows.map((v) => (outcome === "followed" ? Number(followed(v.understood)) : outcome === "right" ? v.right / v.asked : Math.log(v.ms)));
  return { rows, y };
}
function side(rows: readonly Sitting[], outcome: Outcome): Side {
  if (outcome === "followed") return { good: rows.filter((v) => followed(v.understood)).length, of: rows.length };
  if (outcome === "right") return { good: sum(rows.map((v) => v.right)), of: sum(rows.map((v) => v.asked)) };
  return { good: inWholeMinutes(median(rows.map((v) => v.ms))), of: rows.length };
}
/** Is the difference large enough to be worth saying at all? */
function large(outcome: Outcome, a: Side, b: Side, diff: number): boolean {
  if (outcome === "followed") return a.good / a.of - b.good / b.of >= 0.25;
  if (outcome === "right") return diff >= 0.15 && a.good / a.of - b.good / b.of >= 0.15;
  return Math.exp(diff) >= 1.35 && a.good - b.good >= 3;
}

/** One comparison: which of an outcome's sittings had the thing, and how to scale the difference. */
interface Test { group: number; members: Int32Array; scale: number; observed: number; found: Omit<Finding, "score"> | null }

/** The same history always gives the same answer. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Lets the page answer in between. */
const breathe = () => new Promise<void>((done) => setTimeout(done));

/** What went together with reading better, the surest first. Usually nothing: it has to be likely to be true. */
export async function findings(sessions: readonly Session[], now: number, pause: () => Promise<void> = breathe): Promise<Finding[]> {
  const list = sittings(sessions).filter((v) => v.start >= now - LOOK_BACK_MS && v.start <= now).slice(-MOST);
  const groups = ALL.map((outcome) => ({ outcome, ...values(list, outcome) }));
  const tests: Test[] = [];
  groups.forEach(({ outcome, rows, y }, group) => {
    if (rows.length < 2 * LEAST_EACH || sum(rows.map((v) => v.ms)) < LEAST_MINUTES * 60_000) return;
    const mean = sum(y) / y.length, spread = Math.sqrt(sum(y.map((v) => (v - mean) ** 2)) / (y.length - 1));
    if (spread < 1e-9) return;
    for (const f of FACTORS) {
      if (!f.outcomes.includes(outcome)) continue;
      const members = Int32Array.from(rows.flatMap((v, i) => (f.has(v) ? [i] : [])));
      const a = members.length, b = rows.length - a;
      if (a < LEAST_EACH || b < LEAST_EACH) continue;
      let inA = 0;
      for (const i of members) inA += y[i];
      const diff = inA / a - (sum(y) - inA) / b, scale = spread * Math.sqrt(1 / a + 1 / b);
      const withIt = side(rows.filter(f.has), outcome), without = side(rows.filter((v) => !f.has(v)), outcome);
      tests.push({ group, members, scale, observed: diff / scale, found: diff > 0 && large(outcome, withIt, without, diff) ? { id: f.id, outcome, with: withIt, without } : null });
    }
  });
  const wanted = tests.filter((t) => t.found);
  if (!wanted.length) return [];

  const next = random(list.length * 7919 + Math.round(sum(list.map((v) => v.ms))));
  const shuffled = groups.map((g) => Float64Array.from(g.y)), totals = groups.map((g) => sum(g.y));
  const above = wanted.map(() => 0), most = Math.floor(CHANCE * (ROUNDS + 1)) - 1;
  for (let round = 0; round < ROUNDS; round++) {
    for (const y of shuffled) for (let i = y.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)), v = y[i]; y[i] = y[j]; y[j] = v; }
    let largest = -Infinity;
    for (const t of tests) {
      const y = shuffled[t.group], a = t.members.length;
      let inA = 0;
      for (let k = 0; k < a; k++) inA += y[t.members[k]];
      const stat = (inA / a - (totals[t.group] - inA) / (y.length - a)) / t.scale;
      if (stat > largest) largest = stat;
    }
    wanted.forEach((t, i) => { if (largest >= t.observed - 1e-9) above[i]++; });
    if (round % 100 === 99) {
      if (above.every((n) => n > most)) return [];
      await pause();
    }
  }
  return wanted.flatMap((t, i) => (above[i] <= most ? [{ ...t.found!, score: t.observed - above[i] / ROUNDS }] : [])).sort((a, b) => b.score - a.score);
}

// ── In words ──
const WHEN: Record<AidId | TimeId, string> = {
  sentence: "When the sentence was marked", phrase: "When a few words were marked at a time", paragraph: "When the paragraph was marked",
  spotlight: "When the rest of the page was dimmed", bionic: "When the starts of words stood out", ruler: "With the reading ruler",
  finger: "When the words under your finger were marked", "one-sentence": "When you read one sentence at a time", speed: "With speed reading",
  listen: "When you listened", short: "When you set a few minutes", medium: "When you set 10 to 15 minutes", long: "When you set 20 minutes or more",
};
const kind = (id: FactorId) => id.split(":") as ["aid" | "mood" | "time", string];
export function whenText(id: FactorId): string {
  const [k, name] = kind(id);
  return k === "mood" ? `When you picked “${moodOf(name)?.name ?? name}”` : WHEN[name as AidId | TimeId];
}
/** "When the sentence was marked you followed more: 4 of 5 against 3 of 5." */
export function findingText({ id, outcome, with: a, without: b }: Finding): string {
  const when = whenText(id);
  if (outcome === "followed") return `${when} you followed more: ${a.good} of ${a.of} against ${b.good} of ${b.of}.`;
  if (outcome === "right") return `${when} you got more questions right: ${a.good} of ${a.of} against ${b.good} of ${b.of}.`;
  return `${when} you stayed longer: usually ${a.good} minutes against ${b.good}.`;
}
/** What the numbers count, for someone who wants to know. */
export const basis = ({ outcome, with: a, without: b }: Finding): string =>
  outcome === "right" ? "Questions answered with it, against questions without it." : `${a.of} sittings with it, against ${b.of} without. It may not be the reason.`;
