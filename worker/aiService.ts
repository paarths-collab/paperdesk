// Which AI this server asks. Nothing set means OpenAI, as ever. The owner of the server can name another service that
// speaks OpenAI's form (a model on their own computer, or somewhere else). Only the server's variables say where
// requests go: nothing the app sends can choose an address, and the OpenAI key never goes anywhere but to OpenAI.
import { AiHttpError } from "./aiErrors";
import { isPublicIPv4, isPublicIPv6, parseIPv4, parseIPv6 } from "./urlCheck";

export type Form = "responses" | "chat";

export interface ServiceEnv {
  OPENAI_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL_QUICK?: string;
  AI_MODEL_DEEPER?: string;
  AI_NAME?: string;
  AI_FORM?: string;
  AI_CONTEXT_CHARS?: string;
  AI_VOICE_URL?: string;
  AI_VOICE_MODEL?: string;
  SPEECH_MODEL?: string;
}

/** About what fits a small local model's window, with room left for its answer. */
export const LOCAL_CONTEXT_CHARS = 12_000;

/** A computer on this machine or a private network: by number, or by a name that no public website can have. */
export function isPrivateHost(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  const four = parseIPv4(bare), six = parseIPv6(bare);
  if (four) return !isPublicIPv4(four);
  if (six) return !isPublicIPv6(six);
  return !bare.includes(".") || /\.(localhost|local|internal|lan|home\.arpa|localdomain|intranet)$/.test(bare);
}

/** An address the owner may name: https anywhere, plain http only where it stays at home. Null when it won't do. */
export function serviceUrl(value: string | undefined): URL | null {
  let url: URL;
  try { url = new URL((value ?? "").trim()); } catch { return null; }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isPrivateHost(url.hostname))) return null;
  return url;
}

const trimmed = (url: URL) => url.href.replace(/\/+$/, "");

export interface OtherService {
  name: string;
  /** Without a slash at the end, for instance "http://localhost:11434/v1". */
  base: string;
  key: string;
  /** Unset: found out by trying. */
  form?: Form;
  quick: string;
  deeper: string;
  /** How much quoted material is sent at most. Unset: as much as to OpenAI. */
  contextChars?: number;
}

/** True when the owner named another service (rightly or not): then nothing goes to OpenAI. */
export const usesOther = (env: ServiceEnv) => !!env.AI_BASE_URL?.trim();

const cleanName = (s: string) => s.replace(/[^\p{L}\p{M}\p{N} .,'’()&+_-]/gu, "").trim().slice(0, 60);

export function serviceName(env: ServiceEnv): string {
  return cleanName(env.AI_NAME ?? "") || serviceUrl(env.AI_BASE_URL)?.hostname || "another AI service";
}

/** The other service, ready to be asked. Throws a plain sentence about what is wrong with the server's settings. */
export function otherService(env: ServiceEnv): OtherService {
  const url = serviceUrl(env.AI_BASE_URL);
  const wrong = (what: string) => new AiHttpError("not-set-up", `AI isn’t set up here yet: ${what} Everything else works.`);
  if (!url) throw wrong("AI_BASE_URL has to be an https address, or an address on your own network.");
  const quick = env.AI_MODEL_QUICK?.trim();
  if (!quick) throw wrong("AI_MODEL_QUICK doesn’t name a model.");
  const form = env.AI_FORM?.trim().toLowerCase();
  if (form && form !== "chat" && form !== "responses") throw wrong("AI_FORM has to be “responses” or “chat”.");
  return {
    name: serviceName(env), base: trimmed(url), key: env.AI_API_KEY?.trim() ?? "", form: (form || undefined) as Form | undefined,
    quick, deeper: env.AI_MODEL_DEEPER?.trim() || quick,
    contextChars: contextCharsOf(env, url),
  };
}

function contextCharsOf(env: ServiceEnv, url: URL): number | undefined {
  const set = Number(env.AI_CONTEXT_CHARS?.trim() || NaN);
  return Number.isInteger(set) && set >= 1000 ? set : isPrivateHost(url.hostname) ? LOCAL_CONTEXT_CHARS : undefined;
}

export function textReady(env: ServiceEnv): boolean {
  if (!usesOther(env)) return !!env.OPENAI_API_KEY?.trim();
  try { otherService(env); return true; } catch { return false; }
}

export interface VoiceService {
  /** The whole address of the transcription endpoint. */
  url: string;
  key: string;
  model: string;
  name: string;
}

/** A transcription server of the owner's own, or null. An address that won't do is an error, not a silent way to OpenAI. */
export function ownVoice(env: ServiceEnv): VoiceService | null {
  if (!env.AI_VOICE_URL?.trim()) return null;
  const url = serviceUrl(env.AI_VOICE_URL);
  if (!url) throw new AiHttpError("not-set-up", "Voice isn’t set up here: AI_VOICE_URL has to be an https address, or an address on your own network. Your recording is kept.");
  const base = trimmed(url), same = serviceUrl(env.AI_BASE_URL)?.origin === url.origin;
  return {
    url: base.endsWith("/audio/transcriptions") ? base : `${base}/audio/transcriptions`,
    key: same ? env.AI_API_KEY?.trim() ?? "" : "",
    model: env.AI_VOICE_MODEL?.trim() || "whisper-1",
    name: isPrivateHost(url.hostname) ? "your own voice server" : url.hostname,
  };
}

/** The paid voice is OpenAI's, whoever answers the questions. */
export const speechReady = (env: ServiceEnv) => !!env.SPEECH_MODEL?.trim() && !!env.OPENAI_API_KEY?.trim();

/** What the app is told, so that it names the right service. Undefined: all of it is OpenAI's, as ever. */
export function serviceInfo(env: ServiceEnv): { name: string; openAi: boolean; webSearch: boolean; priced: boolean; voice?: string; contextChars?: number } | undefined {
  let voice: string | undefined;
  try { voice = ownVoice(env)?.name; } catch { voice = ""; }
  if (!usesOther(env)) return voice === undefined ? undefined : { name: "OpenAI", openAi: true, webSearch: true, priced: true, voice };
  // How much it keeps of a request, so that the app can send a long text in steps that fit.
  const url = serviceUrl(env.AI_BASE_URL), contextChars = url ? contextCharsOf(env, url) : undefined;
  return { name: serviceName(env), openAi: false, webSearch: false, priced: false, voice: voice ?? "", ...(contextChars ? { contextChars } : {}) };
}
