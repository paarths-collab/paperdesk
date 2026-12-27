// Only a click on "Ask Hermes" may send text. Recheck the live library and
// consent at send time, including changes made in other tabs since the preview.
import { refreshUsage } from "./ai";
import { aiHold } from "./aiHold";
import { db } from "./db";
import { looseDoc } from "./feeds/loose";
import { readSuggestion, type HermesInput, type HermesSuggestion } from "./hermesContract";
import { hermesContext, readHermesMemory } from "./hermesMemory";
import { isOnline } from "./online";
import { getSettings } from "./repo";
import { listCards, listTasks } from "./study";
import type { Doc } from "./types";
import { apiFetch } from "./workspace";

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

export async function askHermes(doc: Doc, sharing: Sharing, input: HermesInput, signal: AbortSignal): Promise<HermesSuggestion> {
  if (!isOnline()) throw new Error("You’re offline. Try again when connected.");
  const d = db();
  const [settings, memory, stored, signals] = await Promise.all([
    getSettings(), readHermesMemory(), d.docs.get(doc.id), sharing.counts ? studySignals(doc.id) : "",
  ]);
  const row = stored ?? await looseDoc(doc.id);
  if (!row || row.deleted || doc.noAi || await aiHold(row) || !settings.ai.enabled || !memory.enabled ||
      (!sharing.selected && settings.ai.share === "passage")) throw new Error("This passage can’t be shared with Hermes. Check your privacy settings.");
  const goal = sharing.personal ? (row.goal ?? doc.goal ?? "").slice(0, 300) : "";
  if (db() !== d || goal !== input.goal ||
      input.memory !== coachMemory(sharing.personal ? hermesContext(memory) : "", signals)) {
    throw new Error("Your reading details changed. Open Hermes again to review them.");
  }
  signal.throwIfAborted();
  let response: Response;
  try {
    response = await apiFetch("/api/hermes", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
    });
  } catch {
    throw new Error("Couldn’t reach Paperdesk. Check the connection and try again.");
  } finally {
    if (!signal.aborted) void refreshUsage(true);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Hermes couldn’t answer. Please try again.");
  const suggestion = readSuggestion(data, input.passage);
  if (!suggestion || (input.preferred !== "auto" && suggestion.kind !== "none" && suggestion.kind !== input.preferred))
    throw new Error("Couldn’t verify this suggestion against the passage.");
  return suggestion;
}
