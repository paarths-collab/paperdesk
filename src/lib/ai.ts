// AI for the app (contract section F). Every OpenAI call goes through Paperdesk's server (/api/ai,
// /api/free-copy), which holds the key, builds the request and enforces the daily limits. Codex and
// OpenAI requests use the private workspace server; keys never enter this module.
// Without a key the server answers "not-set-up" and the app shows that; it never makes up an answer.
import { useEffect, useSyncExternalStore } from "react";
import { apiFetch, isLocalReader } from "./workspace";
import { classify, GENRES } from "./extract/classify";
import { DEFAULT_SETTINGS, getSettings } from "./repo";
import { useLive } from "./useLive";
import { articleContext } from "./aiContext";
import { isOnline, useOnline } from "./online";
import { noteService, serviceName } from "./service";
import type { AiPreferences } from "./aiCatalog";
import { DATA_TASKS, type AiTask, type DataOf, type DataTask } from "./aiTasks";
import { readShape } from "./shape";
import type { AiEngine, AiModel, AiSettings, AiEffort, Doc } from "./types";

export type { AiEngine, AiModel, AiTask };

/** Quoted, untrusted material (article, selection, note). */
export interface AiContext {
  label: string;
  title?: string;
  text: string;
}
export interface AiRequest {
  task: AiTask;
  prompt: string;
  context?: AiContext[];
  history?: { role: "user" | "assistant"; text: string }[];
  /** Default: settings.ai.model / settings.ai.engine. */
  model?: AiModel;
  modelId?: AiPreferences["quick"];
  effort?: AiEffort;
  engine?: AiEngine;
  web?: boolean;
  signal?: AbortSignal;
}
export interface AiSource {
  title: string;
  url: string;
}
export interface AiResult {
  text: string;
  sources: AiSource[];
  engine: AiEngine;
  /** "GPT-6 Luna", "GPT-6.1 Terra", "Claude (your plan)", "Codex (your plan)". */
  modelName: string;
  /** True when the answer hit its length cap and was cut short. */
  incomplete?: boolean;
}

export type AiErrorCode = "off" | "not-set-up" | "limit" | "waiting-mac" | "needs-account" | "unauthorized" | "network" | "too-long" | "server"
  /** The person keeps the item away from the AI, so nothing was sent. */
  | "away";

export class AiError extends Error {
  code: AiErrorCode;
  constructor(code: AiErrorCode, message: string) {
    super(message);
    this.name = "AiError";
    this.code = code;
  }
}

const CODES: AiErrorCode[] = ["off", "not-set-up", "limit", "waiting-mac", "needs-account", "unauthorized", "network", "too-long", "server"];
const NO_SERVER = "Couldn't reach Paperdesk's server for AI. Check your internet connection and try again.";
export const OFFLINE_MESSAGE = "You’re offline. AI works again when you’re connected.";
export const OFF_MESSAGE = "AI is turned off. Turn it on in Settings → AI.";

const isAbort = (e: unknown) => !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";

/** The server's JSON error as an AiError ("bad-request" and unknown codes become "server"). */
async function errorFrom(res: Response): Promise<AiError> {
  type ErrBody = { error?: unknown; code?: unknown };
  let body: ErrBody | null = null;
  try {
    body = (await res.json()) as ErrBody;
  } catch {
    body = null;
  }
  if (!body || typeof body.error !== "string") {
    if (res.status === 404 || res.status === 405) return new AiError("network", NO_SERVER);
    return new AiError(res.status === 401 ? "unauthorized" : "server", `Paperdesk's server had a problem (error ${res.status}). Try again.`);
  }
  const code = CODES.includes(body.code as AiErrorCode) ? (body.code as AiErrorCode) : res.status === 401 ? "unauthorized" : "server";
  return new AiError(code, byOwnClock(body.error) || "The AI request failed.");
}

interface StreamDone {
  text: string;
  sources: AiSource[];
  model: string;
  incomplete: boolean;
  extra: Record<string, unknown>;
}

function cleanSources(v: unknown): AiSource[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((s): s is AiSource => !!s && typeof s.url === "string" && /^https?:\/\//i.test(s.url))
    .map((s) => ({ title: typeof s.title === "string" && s.title ? s.title : s.url, url: s.url }));
}

/** The server counts days by UTC: when the day's allowance is back is said by this device's clock. */
export function byOwnClock(message: string, now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const day = next.toDateString() === now.toDateString() ? "" : " tomorrow";
  return message.replace("The allowance resets at midnight UTC.", `You can ask again${day} from ${next.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`);
}

/** Reads Paperdesk's server-sent events: {"t"} pieces, then {"done"} or {"error"}. */
export async function readAiStream(res: Response, onText?: (soFar: string) => void, signal?: AbortSignal): Promise<StreamDone> {
  if (!res.body) throw new AiError("network", NO_SERVER);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let done: StreamDone | null = null;
  const onAbort = () => reader.cancel().catch(() => {});
  signal?.addEventListener("abort", onAbort, { once: true });
  const handle = (data: string) => {
    if (!data) return;
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(data);
    } catch {
      return;
    }
    if (typeof ev.t === "string") {
      text += ev.t;
      onText?.(text);
    } else if (typeof ev.error === "string") {
      throw new AiError(CODES.includes(ev.code as AiErrorCode) ? (ev.code as AiErrorCode) : "server", byOwnClock(ev.error));
    } else if (ev.done === true) {
      const { done: _d, sources, model, incomplete, ...extra } = ev;
      done = { text, sources: cleanSources(sources), model: typeof model === "string" ? model : "", incomplete: incomplete === true, extra };
    }
  };
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (e) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        if (isAbort(e)) throw e;
        throw new AiError("network", "The connection dropped while the answer was coming in. Try again.");
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n?/g, "\n");
      let cut: number;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        handle(block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join(""));
      }
    }
    if (buffer.trim()) handle(buffer.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join(""));
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (!done) throw new AiError("network", "The answer was cut off. Try again.");
  return done;
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await apiFetch(path, {
      method: "POST",
      headers: { Accept: "text/event-stream, application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new AiError("network", isOnline() ? NO_SERVER : OFFLINE_MESSAGE);
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}

const ENGINE_NAMES: Record<AiEngine, string> = { openai: "OpenAI key", codex: "Codex (your plan)", claude: "Claude (your plan)" };
export const engineName = (e: AiEngine) => (e === "openai" && serviceName() !== "OpenAI" ? serviceName() : ENGINE_NAMES[e]);

/** Ask the AI through the private workspace server. Throws AiError or AbortError. */
export async function askAi(req: AiRequest, onText?: (soFar: string) => void): Promise<AiResult> {
  // Whether AI is on is never guessed: while it can't be read, nothing is sent.
  const settings = await getSettings().then((s) => s.ai, () => { throw new AiError("server", "Couldn’t read your settings, so nothing was sent. Try again."); });
  if (!settings.enabled) throw new AiError("off", OFF_MESSAGE);
  const model = req.model ?? settings.model;
  // Web search, sorting and free-copy searches always run on the OpenAI key.
  const forceKey = req.web || req.task === "classify" || req.task === "web" || req.task === "free-copy";
  const engine: AiEngine = forceKey ? "openai" : (req.engine ?? settings.engine);

  if (engine !== "openai") {
    throw new AiError("not-set-up", "The account-based Mac helper has been retired. Choose OpenAI in Settings, or use Copy for ChatGPT.");
  }

  const res = await post(
    "/api/ai",
    {
      task: req.task,
      prompt: req.prompt,
      context: req.context ?? [],
      history: req.history ?? [],
      model,
      modelId: req.modelId,
      effort: req.effort ?? settings.effort,
      web: !!req.web,
      country: settings.country,
    },
    req.signal,
  );
  try {
    const done = await readAiStream(res, onText, req.signal);
    if (!done.text.trim()) throw new AiError("server", "No answer came. Try again.");
    return { text: done.text, sources: done.sources, engine: "openai", modelName: done.model, ...(done.incomplete ? { incomplete: true } : {}) };
  } finally {
    refreshUsage();
  }
}

/** Ask for data (a quiz, cards, a drawing…). The answer is checked against the task's shape; one that doesn't fit is an error, never half a result. */
export async function askData<K extends DataTask>(task: K, req: Omit<AiRequest, "task">): Promise<{ data: DataOf<K>; by: string }> {
  const out = await askAi({ ...req, task });
  let data: DataOf<K> | undefined;
  try { data = readShape(DATA_TASKS[task], JSON.parse(out.text)) as DataOf<K> | undefined; } catch { /* cut short, or not JSON */ }
  if (!data) throw new AiError("server", out.incomplete ? "The answer was too long and got cut off. Try a shorter part." : "The AI sent an answer Paperdesk couldn’t read. Try again.");
  return { data, by: out.modelName };
}

// ── Usage and availability ────────────────────────────────────────────
export interface Count {
  used: number;
  limit: number;
}
export interface AiUsage {
  quick: Count;
  deeper: Count;
  web: Count;
  voice?: Count;
  day: string;
}

let usage: AiUsage | null = null;
/** Has the server a key? null: it hasn't told (not asked yet, or it couldn't be reached). */
let available: boolean | null = null;
let loading: Promise<void> | null = null;
let loadedAt = 0;
const usageListeners = new Set<() => void>();
const emit = () => usageListeners.forEach((f) => f());

const count = (v: unknown): Count => {
  const c = (v ?? {}) as { used?: unknown; limit?: unknown };
  return { used: Number(c.used) || 0, limit: Number(c.limit) || 0 };
};

/** Re-reads today's counts and whether the server has a key. Never throws. */
export function refreshUsage(force = false): Promise<void> {
  if (loading) return force ? loading.then(() => refreshUsage()) : loading;
  loading = (async () => {
    try {
      const res = await apiFetch("/api/ai/usage", { headers: { Accept: "application/json" } });
      const j = (await res.json()) as Record<string, unknown>;
      if (res.ok && typeof j.day === "string") {
        usage = { quick: count(j.quick), deeper: count(j.deeper), web: count(j.web), voice: j.voice ? count(j.voice) : undefined, day: j.day };
        available = j.available === true;
        noteService(j);
        loadedAt = Date.now();
      }
    } catch {
      /* keep what we had */
    } finally {
      loading = null;
      emit();
    }
  })();
  return loading;
}

function subscribeUsage(f: () => void): () => void {
  usageListeners.add(f);
  return () => usageListeners.delete(f);
}

/** For tests. */
export function resetAiUsageCache(): void {
  usage = null;
  available = null;
  loading = null;
  loadedAt = 0;
}

/** Asks once more when the server hasn't told yet: called when help is opened. */
export function askIfUnknown(): void {
  if (available === null && isOnline()) void refreshUsage();
}

function useUsageStore(): void {
  const online = useOnline();
  useEffect(() => {
    if (online && (!isLocalReader() || Date.now() - loadedAt > 30_000)) void refreshUsage();
  }, [online]);
}

/** Today's AI use for the meter in Settings; null until known (or when the server can't be reached). */
export function useAiUsage(): AiUsage | null {
  useUsageStore();
  return useSyncExternalStore(subscribeUsage, () => usage, () => usage);
}

/** The person's AI settings, plus whether the server has an OpenAI key (`unknown`: it hasn't told). */
export function useAiSettings(): AiSettings & { available: boolean; unknown?: true } {
  useUsageStore();
  const settings = useLive(() => getSettings(), [], DEFAULT_SETTINGS);
  const has = useSyncExternalStore(subscribeUsage, () => available, () => available);
  return { ...settings.ai, available: has === true, ...(has === null ? { unknown: true as const } : {}) };
}

// ── Sorting a saved article ───────────────────────────────────────────
const LEVELS = ["Easy", "Medium", "Dense"];

export interface Classification {
  genre: string;
  tags: string[];
  summary: string;
  level: string;
  by: "ai" | "rules";
}

/**
 * Summary, genre, tags and reading level for a saved article, from the AI. It is sent as much of the text as the person
 * allows (Settings → Privacy); when they allow only what they select, the rules do it. Never throws: when AI is off, not set
 * up or fails, it falls back to the keyword rules (by: "rules"). Fields the person set themselves
 * (userSet) are never replaced: pass their current genre/tags and they come back unchanged (or empty
 * if not passed, meaning "keep what is there").
 */
export async function classifyDoc(input: { title: string; text: string; userSet?: Doc["userSet"]; genre?: string; tags?: string[] }): Promise<Classification> {
  const keep = (r: Omit<Classification, "by">, by: Classification["by"]): Classification => ({
    genre: input.userSet?.genre ? (input.genre ?? "") : r.genre,
    tags: input.userSet?.tags ? (input.tags ?? []) : r.tags,
    summary: r.summary,
    level: r.level,
    by,
  });
  const rules = () => keep(classify({ title: input.title, text: input.text }), "rules");
  try {
    const context = articleContext((await getSettings()).ai.share, { title: input.title, text: input.text, at: 0 });
    if (!context.length) return rules();
    const out = await askAi({
      task: "classify",
      prompt: "Classify the quoted article.",
      context,
      model: "quick",
      engine: "openai",
    });
    const j = JSON.parse(out.text) as Record<string, unknown>;
    if (!j || typeof j !== "object" || Array.isArray(j) || typeof j.genre !== "string") throw new Error("not a classification");
    const fallback = classify({ title: input.title, text: input.text });
    const genre = typeof j.genre === "string" && GENRES.includes(j.genre) ? j.genre : fallback.genre;
    const tags = Array.isArray(j.tags)
      ? [...new Set(j.tags.filter((t): t is string => typeof t === "string").map((t) => t.trim().toLowerCase()).filter((t) => t && t.length <= 40))].slice(0, 4)
      : fallback.tags;
    const summary = typeof j.summary === "string" && j.summary.trim() ? j.summary.trim().slice(0, 400) : fallback.summary;
    const level = typeof j.level === "string" && LEVELS.includes(j.level) ? j.level : fallback.level;
    return keep({ genre, tags, summary, level }, "ai");
  } catch {
    return rules();
  }
}

// ── When saving fails ─────────────────────────────────────────────────
export interface FreeCopy {
  kind: "unpaywall" | "wayback" | "web-summary";
  title: string;
  url?: string;
  html?: string;
  text?: string;
  sources: AiSource[];
}

/**
 * Unpaywall (by DOI) and the Wayback Machine first, then a labelled AI web-search summary that
 * streams through onText. Throws AiError ("off" when nothing was found and AI is off).
 */
export async function findFreeCopy(input: { url?: string; title: string; doi?: string; signal?: AbortSignal }, onText?: (soFar: string) => void): Promise<FreeCopy> {
  const settings = (await getSettings().catch(() => DEFAULT_SETTINGS)).ai;
  const res = await post(
    "/api/free-copy",
    { url: input.url ?? "", title: input.title, doi: input.doi ?? "", country: settings.country, allowAi: settings.enabled },
    input.signal,
  );
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    try {
      const done = await readAiStream(res, onText, input.signal);
      const title = typeof done.extra.title === "string" && done.extra.title ? done.extra.title : input.title;
      return { kind: "web-summary", title, text: done.text, sources: done.sources };
    } finally {
      refreshUsage();
    }
  }
  let j: Record<string, unknown>;
  try {
    j = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new AiError("network", NO_SERVER);
  }
  const kind = j.kind === "unpaywall" || j.kind === "wayback" ? j.kind : null;
  if (!kind) throw new AiError("server", "Paperdesk's server sent an answer it couldn't read.");
  return {
    kind,
    title: typeof j.title === "string" && j.title ? j.title : input.title,
    ...(typeof j.url === "string" ? { url: j.url } : {}),
    ...(typeof j.html === "string" ? { html: j.html } : {}),
    sources: cleanSources(j.sources),
  };
}

// ── Copy for ChatGPT ──────────────────────────────────────────────────
export const CHATGPT_MAX_CHARS = 60_000;

/** The text "Copy for ChatGPT" puts on the clipboard (exported for tests). */
export function chatGptText(input: { title: string; url?: string; text: string; question?: string }): string {
  const head = [input.title.trim() || "Untitled", input.url?.trim() || ""].filter(Boolean).join("\n");
  const ask = input.question?.trim() ? `\n\nMy question: ${input.question.trim()}` : "";
  const body = input.text.trim();
  let text = body;
  let note = "";
  if (body.length > CHATGPT_MAX_CHARS) {
    const cut = body.lastIndexOf("\n", CHATGPT_MAX_CHARS);
    text = body.slice(0, cut > CHATGPT_MAX_CHARS * 0.8 ? cut : CHATGPT_MAX_CHARS).trimEnd();
    const pct = Math.round((text.length / body.length) * 100);
    note = `\n\n[Note from Paperdesk: the article is long, so only the first ${pct}% is included here.]`;
  }
  return `${head}${ask}\n\nThe article (quoted from a saved web page):\n"""\n${text}\n"""${note}`;
}

/** Puts the article (trimmed to a safe size, with a note when trimmed) on the clipboard. */
export async function copyForChatGpt(input: { title: string; url?: string; text: string; question?: string }): Promise<void> {
  const text = chatGptText(input);
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // Older browsers: a hidden textarea and the copy command.
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("Couldn't copy to the clipboard. Select the text and copy it by hand.");
}
