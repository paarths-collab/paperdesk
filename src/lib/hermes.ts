// The reader either submits the preview or opts into coaching for a visit or one saved item.
// Recheck the library and permissions for every request, including changes from other tabs.
import { refreshUsage } from "./ai";
import { aiHold } from "./aiHold";
import { db } from "./db";
import { looseDoc } from "./feeds/loose";
import { readBrief, readSuggestion, type HermesBrief, type HermesInput, type HermesSuggestion } from "./hermesContract";
import { savedGoal } from "./readingGoal";
import { edition, grantKey, limits, readGrant, reserve, type Booking, type Grant, type Limit } from "./hermesGrants";
import { coachDetails, studyPatterns } from "./hermesLearning";
import { readHermesMemory, type HermesMemory } from "./hermesMemory";
import { dayKey } from "./recall";
import { isOnline } from "./online";
import { getDoc, getSettings } from "./repo";
import { listCards, listTasks } from "./study";
import type { Doc } from "./types";
import { apiFetch, canOpenWorkspace } from "./workspace";

export async function hermesConfigured(): Promise<boolean> {
  const response = await apiFetch("/api/hermes", { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("Couldn’t check the Hermes connection.");
  return (await response.json()).configured === true;
}

/** Optional aggregate evidence for this item, without any cards, answers or task text. */
export async function studySignals(docId: string): Promise<string> {
  const [cards, tasks] = await Promise.all([listCards(docId), listTasks(docId)]);
  const last = cards.flatMap((c) => c.history).sort((a, b) => b.at - a.at).slice(0, 20);
  const attempts = tasks.filter((t) => t.repeat ? t.log.length > 0 : t.done);
  const lines: string[] = [];
  if (last.length) lines.push(`I missed ${last.filter((answer) => answer.grade === "again").length} of my last ${last.length} flashcard review${last.length === 1 ? "" : "s"} for this item.`);
  if (tasks.length) lines.push(`I’ve tried ${attempts.length} of ${tasks.length} action${tasks.length === 1 ? "" : "s"} from this item.`);
  return lines.join(" ");
}

export function coachMemory(profile: string, signals: string) {
  return [profile, signals].filter(Boolean).join("\n").slice(0, 1200);
}

interface Sharing { selected: boolean; personal: boolean; counts: boolean }

/** Called only by the explicit "Remember" choice in the reader. */
export async function allowItem(doc: Doc, shown: HermesMemory, limit: Limit) {
  const d = db();
  await d.transaction("rw", [d.docs, d.contents, d.meta, d.settings, d.kept], async () => {
    const [row, settings, memory] = await Promise.all([getDoc(doc.id), getSettings(), readHermesMemory()]);
    const current = edition(doc);
    if (!row || row.deleted || doc.noAi || await aiHold(row) || !settings.ai.enabled || settings.ai.share === "passage" ||
        !memory.enabled || memory.profile !== shown.profile || memory.shareLearning !== shown.shareLearning ||
        !limits.includes(limit) || !canOpenWorkspace() || d !== db() || edition(row) !== current) {
      throw new Error("Reading details changed. Reopen this item to grant permission.");
    }
    const previous = await readGrant(d, row.id);
    if (previous && previous.edition === current) throw new Error("This item already has permission. Refresh the reader.");
    const value: Grant = { token: crypto.randomUUID(), edition: current, day: dayKey(Date.now()), used: 0, limit, stops: [], last: 0 };
    await d.meta.put({ key: grantKey(doc.id), value });
  });
}

async function requestHermes(doc: Doc, sharing: Sharing | "coach", input: HermesInput, signal: AbortSignal, booking?: Booking) {
  signal.throwIfAborted();
  if (!isOnline()) throw new Error("You’re offline. Try again when connected.");
  const { passage, goal, question, preferred } = input;
  if (!passage.trim() || passage.length > 4000 || passage.includes("\0"))
    throw new Error("Choose a passage of up to 4,000 characters.");
  const d = db(), coach = sharing === "coach";
  const personal = coach || sharing.personal, selected = !coach && sharing.selected;
  // Read the text, privacy choices and coaching preferences from the same snapshot.
  // Progress changes updatedAt, so compare the actual book content instead.
  await d.transaction(booking ? "rw" : "r", [d.docs, d.contents, d.meta, d.settings, d.kept, d.cards, d.tasks, d.sessions], async () => {
    const row = await getDoc(doc.id) ?? await looseDoc(doc.id);
    const [held, settings, memory] = await Promise.all([row && aiHold(row), getSettings(), readHermesMemory()]);
    if (!row || row.deleted || doc.deleted || doc.noAi || held || !canOpenWorkspace() ||
        !settings.ai.enabled || !memory.enabled || (!selected && settings.ai.share === "passage"))
      throw new Error("This passage can’t be shared with Hermes. Check your privacy settings.");
    const signals = !coach && sharing.counts ? await studySignals(doc.id) : "";
    const approvedGoal = personal ? savedGoal(row).slice(0, 300) : "";
    const patterns = personal && memory.shareLearning ? await studyPatterns(memory, doc.id) : null;
    const details = coachDetails(memory, patterns);
    if (db() !== d || approvedGoal !== goal || input.memory !== coachMemory(personal ? details.memory : "", signals)
        || row.id !== doc.id || row.text !== doc.text || row.html !== doc.html || row.addedAt !== doc.addedAt
        || (coach && (question !== "" || preferred !== details.preferred))) {
      throw new Error("Your reading details changed. Open Hermes again to review them.");
    }
    signal.throwIfAborted();
    if (booking) await reserve(d, row, booking);
  });
  if (db() !== d || !canOpenWorkspace()) throw new Error("The library changed. Open Hermes again.");
  signal.throwIfAborted();
  const body = JSON.stringify({ passage, goal, question, preferred, memory: input.memory, mode: coach ? "coach" : undefined });
  let response: Response;
  try {
    response = await apiFetch("/api/hermes", {
      method: "POST", headers: { "Content-Type": "application/json" }, body, signal,
    });
  } catch {
    signal.throwIfAborted();
    throw new Error("Couldn’t reach Paperdesk. Check the connection and try again.");
  } finally {
    if (!signal.aborted && db() === d && canOpenWorkspace()) void refreshUsage(true);
  }
  const data = await response.json().catch(() => undefined);
  signal.throwIfAborted();
  if (db() !== d || !canOpenWorkspace()) throw new Error("The library changed. Open Hermes again.");
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Hermes couldn’t answer. Please try again.");
  return data;
}

export async function askHermes(doc: Doc, sharing: Sharing, input: HermesInput, signal: AbortSignal): Promise<HermesSuggestion> {
  const data = await requestHermes(doc, sharing, input, signal);
  const suggestion = readSuggestion(data, input.passage);
  if (!suggestion || (input.preferred !== "auto" && suggestion.kind !== "none" && suggestion.kind !== input.preferred))
    throw new Error("Couldn’t verify this suggestion against the passage.");
  return suggestion;
}

/** One approved passage. A remembered permission must also reserve a daily attempt. */
export async function askCoach(doc: Doc, input: HermesInput, signal: AbortSignal, booking?: Booking): Promise<HermesBrief | null> {
  const data = await requestHermes(doc, "coach", input, signal, booking);
  const brief = readBrief(data, input.passage);
  if (brief === undefined) throw new Error("Couldn’t verify this coaching response against the passage.");
  return brief;
}
