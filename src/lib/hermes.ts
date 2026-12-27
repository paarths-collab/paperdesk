// The reader either submits the preview or opts into coaching for this visit.
// Recheck the library and permissions for every request, including changes from other tabs.
import { refreshUsage } from "./ai";
import { aiHold } from "./aiHold";
import { db } from "./db";
import { looseDoc } from "./feeds/loose";
import { readBrief, readSuggestion, type HermesBrief, type HermesInput, type HermesSuggestion } from "./hermesContract";
import { hermesContext, hermesPreference, readHermesMemory } from "./hermesMemory";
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

// As in ReaderScreen, a goal set by an older reader may exist only on this device.
function savedGoal(row: Doc): string {
  if (typeof row.goal === "string") return row.goal;
  try { return localStorage.getItem(`reader:goal:${row.id}`) ?? ""; } catch { return ""; }
}

async function requestHermes(doc: Doc, sharing: Sharing | "coach", input: HermesInput, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!isOnline()) throw new Error("You’re offline. Try again when connected.");
  const { passage, question, preferred } = input;
  if (!passage.trim() || passage.length > 4000 || passage.includes("\0"))
    throw new Error("Choose a passage of up to 4,000 characters.");
  const d = db(), coach = sharing === "coach";
  const personal = coach || sharing.personal, selected = !coach && sharing.selected;
  const signals = !coach && sharing.counts ? await studySignals(doc.id) : "";
  // Read the text, privacy choices and coaching preferences from the same snapshot.
  // Progress changes updatedAt, so compare the actual book content instead.
  const { row, held, settings, memory } = await d.transaction("r", [d.docs, d.contents, d.meta, d.settings, d.kept], async () => {
    const row = (coach ? await getDoc(doc.id) : await d.docs.get(doc.id)) ?? await looseDoc(doc.id);
    const [held, settings, memory] = await Promise.all([row && aiHold(row), getSettings(), readHermesMemory()]);
    return { row, held, settings, memory };
  });
  if (!row || row.deleted || doc.deleted || doc.noAi || held || !canOpenWorkspace() ||
      !settings.ai.enabled || !memory.enabled || (!selected && settings.ai.share === "passage"))
    throw new Error("This passage can’t be shared with Hermes. Check your privacy settings.");
  const goal = personal ? savedGoal(row).slice(0, 300) : "";
  if (db() !== d || goal !== input.goal || input.memory !== coachMemory(personal ? hermesContext(memory) : "", signals)
      || (coach && (row.id !== doc.id || row.text !== doc.text || row.html !== doc.html || row.addedAt !== doc.addedAt ||
        question !== "" || preferred !== hermesPreference(memory)))) {
    throw new Error("Your reading details changed. Open Hermes again to review them.");
  }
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

/** One visit-authorized passage, without aggregate study counts or a separate focus question. */
export async function askCoach(doc: Doc, input: HermesInput, signal: AbortSignal): Promise<HermesBrief | null> {
  const data = await requestHermes(doc, "coach", input, signal);
  const brief = readBrief(data, input.passage);
  if (brief === undefined) throw new Error("Couldn’t verify this coaching response against the passage.");
  return brief;
}
