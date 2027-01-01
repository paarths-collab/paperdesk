import { configuredVoice, recordSpend } from "./aiAccount";
import { AiHttpError, NOT_SET_UP } from "./aiErrors";
import { ownVoice, usesOther, serviceName } from "./aiService";
import { requireUser } from "./auth";
import { takeDatabaseUsage } from "./postgres";
import { takeLocalUsage } from "./localUsage";
import type { Env } from "./index";

// 1 MB is two minutes at the app's 64 kbps recording rate. Uploads are also checked for length in the browser.
export const MAX_AUDIO_BYTES = 1024 * 1024;
export const AUDIO_TYPES: Record<string, string> = {
  "audio/webm": "webm", "audio/mp4": "mp4", "audio/m4a": "m4a", "audio/x-m4a": "m4a",
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/flac": "flac",
};
const localUsage = new Map<string, number>();
export function resetVoiceUsage() { localUsage.clear(); }
/** Voice requests counted today when there is no usage file (tests and dev without storage). */
export function voiceUsedInMemory(now = Date.now()): number { return localUsage.get(new Date(now).toISOString().slice(0, 10)) || 0; }
async function takeVoice(env: Env, limit: number) {
  const full = () => new AiHttpError("limit", `Today's ${limit} voice transcription requests are used. The allowance resets at midnight UTC.`);
  if (!limit) throw new AiHttpError("limit", "Voice transcription is disabled. Increase the daily voice limit in Settings → AI and privacy.");
  if (!env.NEON_DATABASE_URL && !env.READER_USAGE_FILE && (env.REQUIRE_AUTH === "true" || env.LOCAL_ONLY === "true")) throw new AiHttpError("server", "Local voice usage storage is unavailable. Restart Paperdesk with npm start.");
  if (env.NEON_DATABASE_URL || env.READER_USAGE_FILE) {
    const used = env.NEON_DATABASE_URL
      ? await takeDatabaseUsage(env.NEON_DATABASE_URL, "voice", limit)
      : await takeLocalUsage(env.READER_USAGE_FILE!, "voice", limit);
    if (!Number.isSafeInteger(used)) throw new AiHttpError("server", "Voice usage couldn't be checked. Your recording is kept for retry.");
    if (used < 0) throw full();
    return;
  }
  const day = new Date().toISOString().slice(0, 10);
  for (const old of localUsage.keys()) if (old !== day) localUsage.delete(old);
  const used = localUsage.get(day) || 0;
  if (used >= limit) throw full();
  localUsage.set(day, used + 1);
}

/** Raw bounded audio in; multipart only between our server and OpenAI. Never accept a browser model/key. */
export async function handleTranscription(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  // The owner's own voice server comes first. With another service for the answers, nothing goes to OpenAI.
  const own = ownVoice(env);
  if (!own && usesOther(env)) throw new AiHttpError("not-set-up", `${serviceName(env)} can’t turn speech into text, and nothing is sent to OpenAI. Your recording is kept.`);
  const apiKey = own ? own.key : env.OPENAI_API_KEY?.trim();
  if (!own && !apiKey) throw new AiHttpError("not-set-up", NOT_SET_UP);
  const who = own ? own.name : "OpenAI";
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = AUDIO_TYPES[type];
  if (!ext) throw new AiHttpError("bad-request", "Use an audio recording in WebM, MP4, M4A, MP3, Ogg, WAV or FLAC format.");
  const tooLarge = () => new AiHttpError("too-long", "This recording is over 1 MB. Use a recording of two minutes or less.");
  if (Number(request.headers.get("content-length")) > MAX_AUDIO_BYTES) throw tooLarge();
  if (!request.body) throw new AiHttpError("bad-request", "The recording is empty.");
  const reader = request.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_AUDIO_BYTES) { await reader.cancel(); throw tooLarge(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new AiHttpError("bad-request", "The recording is empty.");
  const chosen = await configuredVoice(env), model = own?.model ?? chosen.model, { dailyLimit } = chosen;
  if (!own && !/^[a-zA-Z0-9._-]{1,100}$/.test(model)) throw new AiHttpError("not-set-up", "OPENAI_TRANSCRIPTION_MODEL isn't a valid model name.");
  await takeVoice(env, dailyLimit); // Count attempts before contacting the paid service; retries also count.
  const form = new FormData();
  form.append("file", new Blob(chunks as BlobPart[], { type }), `recording.${ext}`);
  form.append("model", model);
  let response: Response;
  try {
    response = await fetch(own?.url ?? "https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {}, body: form, redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(90_000)]),
    });
  } catch { throw new AiHttpError("network", `Voice transcription couldn't reach ${who}. Your recording is kept for retry.`); }
  // Never expose upstream messages: they may echo request headers or private content.
  if (!response.ok) {
    await response.body?.cancel();
    if (own) throw new AiHttpError("server", `${who} couldn't transcribe this recording. Your recording is kept for retry.`);
    if (response.status === 401) throw new AiHttpError("not-set-up", "OpenAI refused Paperdesk's key. Whoever set Paperdesk up needs to give it a new one. Your recording is kept.");
    if (response.status === 429) throw new AiHttpError("server", "OpenAI is rate limited or out of credit. Check its billing and retry your saved recording later.");
    throw new AiHttpError("server", "OpenAI couldn't transcribe this recording. Check the configured voice model or retry a shorter recording.");
  }
  let data: { text?: unknown };
  // A server of the owner's own costs nothing, so there is nothing to account for.
  const account = (receipt: unknown) => (own ? Promise.resolve() : recordSpend(env, model, receipt));
  try { data = await response.json(); } catch { await account(null); throw new AiHttpError("server", `${who} returned an unreadable transcript. Your recording is kept for retry.`); }
  await account(data);
  if (typeof data?.text !== "string" || data.text.length > 100_000) throw new AiHttpError("server", `${who} returned an invalid transcript. Your recording is kept for retry.`);
  if (!data.text.trim()) throw new AiHttpError("server", "No speech was detected. Your recording is kept; you can listen to it or retry.");
  return Response.json({ text: data.text.trim(), model }, { headers: { "cache-control": "no-store" } });
}
