// What Paperdesk may suggest from how someone reads, and what it remembers about having suggested it: whether it may
// learn at all, what was turned down, and when something was last offered. One small synced row; nothing else is kept,
// because what was learned is worked out afresh from the sittings each time.
import { findings, LOOK_BACK_MS, type AidId, type FactorId, type Finding } from "./learn";
import { moodOf } from "./presets";
import { dayKey } from "./recall";
import { getKept, keep, listSessions } from "./study";
import type { ReadingModes, Settings } from "./types";

export interface LearnState {
  on: boolean;
  /** Sittings before this are not used ("Forget what you learned"). */
  since: number;
  /** "No thanks": when, by factor. */
  no: Record<string, number>;
  /** The last time something was offered outside Insights. */
  offered: { at: number; id: string; where: Where } | null;
}
export type Where = "home" | "end";
export const NEW_STATE: LearnState = { on: true, since: 0, no: {}, offered: null };
const NOT_AGAIN_MS = 60 * 86_400_000, WEEK_MS = 7 * 86_400_000;

export async function learnState(): Promise<LearnState> {
  const row = await getKept<Partial<LearnState>>("", "learn", "state");
  return { ...NEW_STATE, ...row?.data };
}
export const saveLearnState = async (state: LearnState): Promise<void> => { await keep("", "learn", "state", state); };
const change = async (f: (s: LearnState) => Partial<LearnState>) => { const s = await learnState(); await saveLearnState({ ...s, ...f(s) }); };
export const noThanks = (id: FactorId, now = Date.now()) => change((s) => ({ no: { ...s.no, [id]: now } }));

export const refused = (s: LearnState, id: string, now: number) => now - (s.no[id] ?? -Infinity) < NOT_AGAIN_MS;
/** Not more than once a week, on Home or at the end of a sitting, never both. Home goes on showing it for the rest of that day. */
export const mayOffer = (s: LearnState, where: Where, now: number) =>
  !s.offered || now - s.offered.at >= WEEK_MS || (where === "home" && s.offered.where === "home" && dayKey(s.offered.at) === dayKey(now));

/** What is found, worked out once until a sitting is added or changed. */
let memo: { key: string; found: Promise<Finding[]> } | null = null;
export async function learned(state: LearnState, now = Date.now()): Promise<Finding[]> {
  if (!state.on) return [];
  const sessions = await listSessions(Math.max(state.since, now - LOOK_BACK_MS));
  const key = `${dayKey(now)}:${state.since}:${sessions.length}:${sessions.reduce((t, s) => Math.max(t, s.updatedAt), 0)}`;
  if (memo?.key !== key) memo = { key, found: findings(sessions, now) };
  return memo.found;
}

const MARKS: readonly string[] = ["sentence", "phrase", "paragraph"];
const TOGGLES: readonly string[] = ["spotlight", "bionic", "ruler", "finger"];
/** The ways to read with this one switched on, for the aids that are settings; null for the rest. */
function switchedOn(modes: ReadingModes, aid: AidId): ReadingModes | null {
  if (MARKS.includes(aid)) return { ...modes, guide: aid as ReadingModes["guide"] };
  return TOGGLES.includes(aid) ? { ...modes, [aid]: true } : null;
}

export interface Act {
  label: string;
  /** Saved at once… */
  change?: Partial<Settings>;
  /** …or done while reading: the command or the mood the item is opened with. */
  open?: { do?: string; preset?: string };
}
/** The one button for a finding. Null when it is already switched on: then there is nothing to do but to say so. */
export function actFor({ id }: Pick<Finding, "id">, settings: Pick<Settings, "modes">): Act | null {
  const [k, name] = id.split(":");
  if (k === "mood") return moodOf(name) ? { label: "Read that way", open: { preset: name } } : null;
  if (k === "time") return { label: "Set a time", open: { do: "session" } };
  if (name === "listen") return { label: "Listen now", open: { do: "listen" } };
  if (name === "one-sentence") return { label: "Read that way", open: { do: "sentence" } };
  if (name === "speed") return { label: "Read that way", open: { do: "speed" } };
  const modes = switchedOn(settings.modes, name as AidId);
  if (!modes) return null;
  const same = modes.guide === settings.modes.guide && (TOGGLES.includes(name) ? settings.modes[name as "ruler"] : true);
  return same ? null : { label: "Keep it on", change: { modes, preset: "" } };
}

/** The one thing to suggest here now, or null. Asking counts as offering it. */
export async function suggestion(where: Where, settings: Pick<Settings, "modes">, now = Date.now()): Promise<{ finding: Finding; act: Act } | null> {
  const state = await learnState();
  if (!state.on || !mayOffer(state, where, now)) return null;
  const today = state.offered && now - state.offered.at < WEEK_MS ? state.offered.id : "";
  for (const finding of await learned(state, now)) {
    const act = actFor(finding, settings);
    if (!act || refused(state, finding.id, now) || (today && finding.id !== today)) continue;
    if (!today) await saveLearnState({ ...(await learnState()), offered: { at: now, id: finding.id, where } });
    return { finding, act };
  }
  return null;
}
