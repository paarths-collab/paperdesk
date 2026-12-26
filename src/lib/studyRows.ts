// Every field of the learning and habit rows (cards, actions, sessions, bookmarks, sources), with safe
// defaults for anything missing or the wrong type. No database here, so any module can use it.
import type { StudyTable } from "./db";
import type { Bookmark, Card, Feed, Grade, Kept, Preset, Session, Task } from "./types";
import { DEFAULT_COMFORT, DEFAULT_MODES, mergeComfort, mergeModes } from "./reading";
import { between, bool, count, num, obj, oneOf, str } from "./values";

export const GRADES = ["again", "hard", "good", "easy"] as const satisfies readonly Grade[];
/** Answers kept per card, and ticks kept per habit. */
export const HISTORY_MAX = 20, LOG_MAX = 120;

export function normalizeCard(x: unknown): Card {
  const c = obj(x);
  return {
    id: str(c.id),
    kind: oneOf(c.kind, ["basic", "cloze", "word", "quiz"] as const, "basic"),
    docId: str(c.docId),
    highlightId: str(c.highlightId),
    front: str(c.front),
    back: str(c.back),
    context: str(c.context),
    source: oneOf(c.source, ["me", "ai", "auto"] as const, "me"),
    step: Math.round(between(c.step, -1, 20, 0)),
    due: count(c.due),
    last: count(c.last),
    reviews: count(c.reviews),
    right: count(c.right),
    lapses: count(c.lapses),
    suspended: bool(c.suspended),
    history: (Array.isArray(c.history) ? c.history : [])
      .map(obj).filter((h) => GRADES.includes(h.grade) && num(h.at) > 0).map((h) => ({ at: h.at as number, grade: h.grade as Grade })).slice(-HISTORY_MAX),
    created: num(c.created),
    updatedAt: num(c.updatedAt),
    deleted: bool(c.deleted),
  };
}

export function normalizeTask(x: unknown): Task {
  const t = obj(x);
  return {
    id: str(t.id), docId: str(t.docId), highlightId: str(t.highlightId), text: str(t.text), done: bool(t.done), doneAt: count(t.doneAt), due: count(t.due),
    repeat: oneOf(t.repeat, ["", "daily", "weekdays", "weekly"] as const, ""),
    remind: /^([01]\d|2[0-3]):[0-5]\d$/.test(str(t.remind)) ? str(t.remind) : "",
    log: (Array.isArray(t.log) ? t.log : []).filter((n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0).slice(-LOG_MAX),
    ...(bool(t.paused) ? { paused: true } : {}),
    created: num(t.created), updatedAt: num(t.updatedAt), deleted: bool(t.deleted),
  };
}

export function normalizeSession(x: unknown): Session {
  const s = obj(x);
  return {
    id: str(s.id),
    kind: oneOf(s.kind, ["read", "listen", "recall"] as const, "read"),
    docId: str(s.docId),
    start: count(s.start),
    end: count(s.end),
    ms: count(s.ms),
    words: count(s.words),
    from: count(s.from),
    to: count(s.to),
    modes: Array.isArray(s.modes) ? [...new Set(s.modes.filter((m: unknown): m is string => typeof m === "string" && !!m))].slice(0, 12) as string[] : [],
    mood: str(s.mood),
    goalMinutes: count(s.goalMinutes),
    asked: count(s.asked),
    right: count(s.right),
    understood: Math.round(between(s.understood, 0, 5, 0)),
    updatedAt: num(s.updatedAt),
    deleted: bool(s.deleted),
  };
}

export function normalizeBookmark(x: unknown): Bookmark {
  const b = obj(x);
  return {
    id: str(b.id), docId: str(b.docId), offset: count(b.offset), snippet: str(b.snippet), section: str(b.section), note: str(b.note),
    created: num(b.created), updatedAt: num(b.updatedAt), deleted: bool(b.deleted),
  };
}

export function normalizeFeed(x: unknown): Feed {
  const f = obj(x);
  return {
    id: str(f.id), kind: oneOf(f.kind, ["rss", "opds"] as const, "rss"), url: str(f.url), title: str(f.title), siteUrl: str(f.siteUrl),
    created: num(f.created), updatedAt: num(f.updatedAt), deleted: bool(f.deleted),
  };
}

export function normalizePreset(x: unknown): Preset {
  const p = obj(x);
  return {
    id: str(p.id), name: str(p.name), note: str(p.note),
    start: oneOf(p.start, ["page", "sentence", "speed", "listen", "recall"] as const, "page"),
    modes: mergeModes(DEFAULT_MODES, p.modes),
    comfort: p.comfort && typeof p.comfort === "object" ? mergeComfort(DEFAULT_COMFORT, p.comfort) : null,
    minutes: Math.round(between(p.minutes, 0, 180, 0)),
    questions: bool(p.questions),
    panel: oneOf(p.panel, ["", "notepad", "highlights", "ask"] as const, ""),
    created: num(p.created), updatedAt: num(p.updatedAt), deleted: bool(p.deleted),
  };
}

export function normalizeKept(x: unknown): Kept {
  const k = obj(x);
  return {
    id: str(k.id), docId: str(k.docId), kind: str(k.kind), key: str(k.key), data: k.data ?? null, by: str(k.by),
    created: num(k.created), updatedAt: num(k.updatedAt), deleted: bool(k.deleted),
  };
}

export interface StudyRows { cards: Card; tasks: Task; sessions: Session; bookmarks: Bookmark; feeds: Feed; presets: Preset; kept: Kept }
/** The row tidied, with the fields this version doesn't know (a later one wrote them) carried along unchanged. */
const whole = <T extends object>(tidy: (x: unknown) => T) => (x: unknown): T => {
  const out = tidy(x);
  return { ...out, ...Object.fromEntries(Object.entries(obj(x)).filter(([k]) => !(k in out))) };
};
const NORMALIZE: { [T in StudyTable]: (x: unknown) => StudyRows[T] } = {
  cards: whole(normalizeCard), tasks: whole(normalizeTask), sessions: whole(normalizeSession), bookmarks: whole(normalizeBookmark), feeds: whole(normalizeFeed), presets: whole(normalizePreset), kept: whole(normalizeKept),
};
export const normalizeStudy = <T extends StudyTable>(table: T, row: unknown): StudyRows[T] => NORMALIZE[table](row);
